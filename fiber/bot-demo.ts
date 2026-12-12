// Plays a bulk-apply bot for the demo video: it sends many applications to one job, the way AI tools spray CVs,
// and pays every stake from its own Fiber node. On ApplyBond each one locks real CKB, so the flood costs the bot
// money while it waits, and every application the employer marks as spam loses its stake to charity.
//
//   node fiber/bot-demo.ts <job link or id> [how many]
//
//   API_URL    the ApplyBond site or API (default http://localhost:5173; a job link sets it too)
//   BOT_RPC    the bot's Fiber node (default http://127.0.0.1:8237, the applicant node from fiber/README.md)
//   PARALLEL   payments in flight at once (default 3)
//
// It only uses the public API, like any applicant, so the server's apply limit applies to it too.

const arg = process.argv[2]
if (!arg) {
  console.error('Usage: node fiber/bot-demo.ts <job link or id> [how many]')
  process.exit(1)
}
const link = /^https?:\/\//.test(arg) ? new URL(arg) : null
const API = (link ? link.origin : (process.env.API_URL ?? 'http://localhost:5173')).replace(/\/$/, '')
const JOB = link ? link.pathname.split('/').filter(Boolean).find((p) => p.startsWith('job_')) : arg
const COUNT = Math.min(Math.max(Number(process.argv[3] ?? '10'), 1), 100)
const BOT = process.env.BOT_RPC ?? 'http://127.0.0.1:8237'
const PARALLEL = Math.min(Math.max(Number(process.env.PARALLEL ?? '3'), 1), 10)
if (!JOB) {
  console.error(`No job id in ${arg}`)
  process.exit(1)
}

let id = 0
async function rpc<T>(method: string, params: unknown = {}): Promise<T> {
  const res = await fetch(BOT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params: [params] }),
  })
  const body = (await res.json()) as { result?: T; error?: { message: string } }
  if (body.error) throw new Error(`${method}: ${body.error.message}`)
  return body.result as T
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const ckb = (shannons: bigint) => `${Number(shannons) / 1e8} CKB`
async function spendable() {
  const { channels } = await rpc<{ channels: { local_balance: string; offered_tlc_balance: string }[] }>('list_channels', {})
  return channels.reduce((sum, c) => sum + BigInt(c.local_balance) - BigInt(c.offered_tlc_balance), 0n)
}

// The API's double-submit CSRF: one token and cookie, sent with every write.
const csrf = await fetch(`${API}/api/auth/csrf`)
if (!csrf.ok) {
  console.error(`Can't reach ApplyBond at ${API} (${csrf.status})`)
  process.exit(1)
}
const cookie = csrf.headers
  .getSetCookie()
  .map((c) => c.split(';')[0])
  .join('; ')
const { csrfToken } = (await csrf.json()) as { csrfToken: string }

const { job } = (await (await fetch(`${API}/api/jobs/${encodeURIComponent(JOB)}`)).json()) as {
  job?: { title: string; company: string; stake: { amount: string }; contactRequired: string; status: string }
}
if (!job || job.status !== 'open') {
  console.error(`Job ${JOB} isn't open for applications`)
  process.exit(1)
}

// What these tools send: the same cheerful letter to every job, with a number on the name.
const NOTES = [
  'I am thrilled to apply for this exciting opportunity and believe my skills make me the perfect fit for your dynamic team.',
  'As a highly motivated professional with a passion for excellence, I would love to bring my synergy to this role.',
  'Dear Hiring Manager, I am writing to express my strong interest in this position at your esteemed organisation.',
]
const before = await spendable()
console.log(`Bot flooding "${job.title}" at ${job.company}: ${COUNT} applications, ${job.stake.amount} CKB stake each`)
console.log(`Bot node ${BOT} can spend ${ckb(before)}\n`)

type Result = { n: number; hash?: string; ok: boolean; why?: string }
const results: Result[] = []
let stopped = ''

async function one(n: number): Promise<Result> {
  const name = `Applicant ${String(n).padStart(3, '0')}`
  const handle = `bulk${String(n).padStart(3, '0')}`
  const res = await fetch(`${API}/api/jobs/${encodeURIComponent(JOB!)}/applications`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken, Cookie: cookie },
    body: JSON.stringify({
      name,
      email: job!.contactRequired === 'telegram' ? null : `${handle}@mailbox.example`,
      telegram: job!.contactRequired === 'email' ? null : `@${handle}_apply`,
      cvUrl: `https://cv.example/${handle}.pdf`,
      note: NOTES[n % NOTES.length],
    }),
  })
  if (res.status === 429) {
    stopped = 'the server rate-limited the bot'
    return { n, ok: false, why: 'rate limited' }
  }
  const body = (await res.json()) as { invoice?: { invoice: string; paymentHash: string }; error?: { message: string } }
  if (!body.invoice) return { n, ok: false, why: body.error?.message ?? `HTTP ${res.status}` }
  try {
    await rpc('send_payment', { invoice: body.invoice.invoice })
  } catch (err) {
    stopped = `the bot's node couldn't pay (${(err as Error).message})`
    return { n, hash: body.invoice.paymentHash, ok: false, why: 'payment failed' }
  }
  return { n, hash: body.invoice.paymentHash, ok: true }
}

let next = 1
await Promise.all(
  Array.from({ length: PARALLEL }, async () => {
    while (next <= COUNT && !stopped) {
      const r = await one(next++)
      results.push(r)
      console.log(`${String(r.n).padStart(3)}  ${r.ok ? 'staked' : 'failed'}  ${r.hash ?? ''}${r.why ? `  ${r.why}` : ''}`)
    }
  }),
)

// Give the payments a moment to settle into held stakes, then show what the flood has locked up.
await sleep(3000)
const after = await spendable()
const staked = results.filter((r) => r.ok).length
console.log(`\n${staked} of ${COUNT} applications staked. The bot has ${ckb(before - after)} locked while they wait for review.`)
if (stopped) console.log(`Stopped early: ${stopped}.`)
console.log('Every one the employer marks as spam loses its stake to charity. The rest come back.')
