import { ccc } from '@ckb-ccc/core'
import type { Db } from './db/index.ts'

export type ChainTxStatus = 'pending' | 'committed' | 'rejected' | 'unknown'

// What the forwarder needs from CKB: a signed transfer it can save before sending, and its status after.
export type CharityChain = {
  prepare(to: string, shannons: bigint): Promise<{ hash: string; raw: string }>
  send(raw: string): Promise<void>
  status(hash: string): Promise<ChainTxStatus>
}

// Pays from the forwarder wallet, whose key lives only in the server's environment.
export function ckbChain({ url, network, key }: { url: string; network: 'testnet' | 'mainnet'; key: string }): CharityChain {
  const config = { url, fallbacks: [url] }
  const client = network === 'testnet' ? new ccc.ClientPublicTestnet(config) : new ccc.ClientPublicMainnet(config)
  const signer = new ccc.SignerCkbPrivateKey(client, key)
  return {
    async prepare(to, shannons) {
      const { script: lock } = await ccc.Address.fromString(to, client)
      const tx = ccc.Transaction.from({ outputs: [{ lock, capacity: shannons }] })
      const needed = ccc.fixedPointFrom(tx.outputs[0]!.occupiedSize)
      if (shannons < needed) throw new Error(`A transfer to that address needs at least ${ccc.fixedPointToString(needed)} CKB`)
      await tx.completeInputsByCapacity(signer)
      await tx.completeFeeBy(signer)
      const signed = await signer.signTransaction(tx)
      return { hash: signed.hash(), raw: ccc.stringify(signed) }
    },
    async send(raw) {
      await client.sendTransaction(ccc.Transaction.from(JSON.parse(raw)))
    },
    async status(hash) {
      const res = await client.getTransaction(hash)
      if (!res || res.status === 'unknown') return 'unknown'
      if (res.status === 'committed' || res.status === 'rejected') return res.status
      return 'pending'
    },
  }
}

type Forward = { id: number; tx_hash: string; raw_tx: string; created_at: number }

// A transfer whose inputs were spent by something else can never land, so its stakes can safely go into a new one.
const deadInputs = (err: Error) => /resolve|dead|unknown ?out ?point/i.test(err.message)
let running = false

function inTransaction(db: Db, fn: () => void) {
  db.exec('BEGIN')
  try {
    fn()
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}

// Moves spam stakes on to the charity address, one transfer at a time. Each entry gets the transfer's hash only
// once it's on chain. Returns what it did, for the log and the tests.
export async function forwardToCharity({ db, chain, to, minShannons }: { db: Db; chain: CharityChain; to: string; minShannons: bigint }) {
  if (running) return 'busy'
  running = true
  try {
    const pending = db.prepare("SELECT id, tx_hash, raw_tx, created_at FROM charity_forwards WHERE status = 'pending' LIMIT 1").get() as
      | Forward
      | undefined
    if (pending) return await follow(db, chain, pending)

    const waiting = db
      .prepare('SELECT id, amount_shannons FROM spam_log WHERE forward_tx_hash IS NULL AND forward_id IS NULL ORDER BY flagged_at')
      .all() as { id: string; amount_shannons: number }[]
    const total = waiting.reduce((sum, e) => sum + BigInt(e.amount_shannons), 0n)
    // A CKB transfer can't be smaller than the cell that holds it, so small stakes wait for the next ones.
    if (!waiting.length || total < minShannons) return 'waiting'

    const { hash, raw } = await chain.prepare(to, total)
    inTransaction(db, () => {
      const { lastInsertRowid } = db
        .prepare("INSERT INTO charity_forwards (tx_hash, raw_tx, to_address, amount_shannons, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)")
        .run(hash, raw, to, total, Date.now())
      const mark = db.prepare('UPDATE spam_log SET forward_id = ? WHERE id = ? AND forward_id IS NULL')
      for (const e of waiting) mark.run(lastInsertRowid, e.id)
    })
    await chain.send(raw).catch((err: Error) => console.error(`Charity transfer ${hash} not sent yet: ${err.message}`))
    return 'sent'
  } finally {
    running = false
  }
}

async function follow(db: Db, chain: CharityChain, f: Forward) {
  const status = await chain.status(f.tx_hash)
  const now = Date.now()
  if (status === 'committed') {
    inTransaction(db, () => {
      db.prepare("UPDATE charity_forwards SET status = 'sent', sent_at = ? WHERE id = ?").run(now, f.id)
      db.prepare('UPDATE spam_log SET forward_tx_hash = ?, forwarded_at = ? WHERE forward_id = ?').run(f.tx_hash, now, f.id)
    })
    return 'confirmed'
  }
  const fail = (why: string) => {
    inTransaction(db, () => {
      db.prepare("UPDATE charity_forwards SET status = 'failed' WHERE id = ?").run(f.id)
      db.prepare('UPDATE spam_log SET forward_id = NULL WHERE forward_id = ?').run(f.id)
    })
    console.error(`Charity transfer ${f.tx_hash} failed (${why}); its stakes go into the next one`)
    return 'failed'
  }
  if (status === 'rejected') return fail('rejected')
  if (status === 'unknown') {
    // The node lost it: send the very same transfer again. Only if it can never land does a new one replace it.
    try {
      await chain.send(f.raw_tx)
    } catch (err) {
      if (deadInputs(err as Error)) return fail('its inputs were spent elsewhere')
      console.error(`Charity transfer ${f.tx_hash} not sent yet: ${(err as Error).message}`)
    }
    return 'resent'
  }
  return 'pending'
}
