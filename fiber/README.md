# Fiber: testnet nodes and the hold-invoice check

ApplyBond keeps each stake in a Fiber **hold invoice**. The server creates the invoice for the SHA-256 of a secret only it knows, the applicant pays it, and the payment stays locked until the server either:

- **cancels** it, and the stake flows back to the applicant (accept, reject, withdraw, closed job, expired window), or
- **settles** it with the secret, and the stake is the board's to forward to charity (spam).

Everything here uses only the official tools from [fiber.world/docs](https://www.fiber.world/docs/build/toolchain): the `fnn` node from [nervosnetwork/fiber](https://github.com/nervosnetwork/fiber/releases) and the [Nervos testnet faucet](https://faucet.nervos.org/).

## Two testnet nodes

1. Download the official release for your machine from [fnn v0.10.1](https://github.com/nervosnetwork/fiber/releases/tag/v0.10.1). On Apple Silicon that's `fnn_v0.10.1-aarch64-darwin-portable.tar.gz`, 23.7 MB, with SHA-256 `8562ae74db9182412f1bc5032f490a061b63aae22d9ce9038d0bfed340f518c8` (it matches the digest GitHub lists). Unpack it into `../fiber-testnet/bin`, next to this repo and outside it: the node folders will hold private keys.
2. Create and start the nodes:

   ```bash
   fiber/testnet-nodes.sh setup
   fiber/testnet-nodes.sh start
   fiber/testnet-nodes.sh status
   ```

   | Node | RPC | Plays |
   | --- | --- | --- |
   | board | `127.0.0.1:8227` | ApplyBond, receiving stakes |
   | applicant | `127.0.0.1:8237` | an applicant paying a stake |

   `setup` copies the official testnet config and keeps both the RPC and the peer port on this machine. Fiber's docs warn never to expose a node's RPC. Each node gets a random key (encrypted by `fnn` on first start) and a random password, both readable by your user only. An existing key is never overwritten.
3. Fund both from the [faucet](https://faucet.nervos.org/) (it has a CAPTCHA, so a person does this). Each node's testnet address comes from its `default_funding_lock_script` in `node_info`. 10,000 CKB is enough for the board; the applicant needs more, since it opens the channel and pays every stake.
4. Connect them and open a channel from the applicant to the board:

   ```bash
   # connect_peer on the applicant: {"address": "/ip4/127.0.0.1/tcp/8228"}
   # open_channel on the applicant:  {"pubkey": "<board pubkey from node_info>", "funding_amount": "0x174876e800", "public": false}
   ```

   It reaches `ChannelReady` after about a minute of testnet blocks. The board auto-accepts channels of 100 CKB or more.

The nodes used for the results below: the board at `ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqvrl24m8mes7drdrh6wy4hg4kns6x8ydnctsvlqt` and the applicant at `ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqft3vr0m42uztqxqqmlavvex5sflwj3lfg5az8q4`, with a 1,000 CKB channel between them.

## The check

```bash
node fiber/check-hold-invoice.ts
```

It runs ApplyBond's lifecycles on the real nodes and checks the money. Results on fnn v0.10.1, CKB testnet, 12 Dec 2026:

| Check | Result |
| --- | --- |
| A held stake leaves the payer's spendable balance | PASS: down by exactly 5 CKB |
| Cancelling returns every shannon | PASS: 900 CKB before, 900 CKB after |
| The stake stays held at least as long as the invoice requires (80 h) | PASS: 232 h |
| Settling with the secret moves exactly the stake to the board | PASS: 5 CKB |
| A settled stake can't be cancelled back | PASS |
| A wrong secret can't settle | PASS |

The channel is direct, so there are no routing fees. Through one routing node, an earlier dev-chain run showed 0.005 CKB of fees on a 5 CKB stake. If a run fails part-way, the script cancels whatever it was holding, so no money stays locked.

## The server on real nodes

```bash
cd server && node ../fiber/check-server.ts
```

This runs the real server code (`FIBER_MODE=rpc`) against the board node and pays from the applicant node. A stake is rejected and refunded, another is marked as spam and settled, and every stored secret is then searched for in all the API answers and server log lines. Results on CKB testnet, 12 Dec 2026:

| Check | Result |
| --- | --- |
| Health shows the board node | PASS |
| Paying locks the stake on the applicant's node | PASS |
| Reject: the invoice is Cancelled and every shannon comes back | PASS |
| Spam: the invoice is Paid and the board gets exactly 5 CKB | PASS |
| The payment hash is in the public spam log | PASS |
| No secret in any API answer or log line | PASS |

The node reports an invoice's new status a moment after the call that changed it, so the check waits up to 30 seconds for it.

## Watchers and the charity forwarder

```bash
cd server && node ../fiber/check-watchers.ts
```

This needs the forwarder wallet too: a key in `../fiber-testnet/forwarder/key`, funded from the faucet. The check marks a 61 CKB stake as spam, so that much goes to the charity stand-in. Results on CKB testnet, 12 Dec 2026:

| Check | Result |
| --- | --- |
| A paid invoice becomes a held stake with only the watcher running | PASS |
| Expiry: a hold past its deadline is cancelled, every shannon back | PASS |
| Abandoned: a lapsed unpaid invoice is cancelled on the node | PASS |
| Charity: the settled stake goes on chain to the charity address, exactly 61 CKB | PASS: [`0xb9bdd723…438a`](https://testnet.explorer.nervos.org/transaction/0xb9bdd723b30d1fbb82fbe6f7f56cde41ac522e3d9d3d96e7abd2c840d206438a) |
| The public spam log shows that transfer hash | PASS |

The testnet charity address is a stand-in the team holds: `ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqgr5e0alqkhpm9duzx6xzdy89a2ezj5l3gdve3yq`. A real charity that accepts CKB has to be chosen before mainnet.

## The bot demo

```bash
node fiber/bot-demo.ts <job link> [how many]
```

For the demo video. It plays a bulk-apply bot: many applications to one job with the same cheerful letter, each stake paid from the bot's own Fiber node (`BOT_RPC`, the applicant node by default). It only uses the public API, so the server's per-IP apply limit applies to it like anyone else. Then it prints how much CKB the flood has locked up.

On CKB testnet, 12 Dec 2026, against the full stack (web app, server with the forwarder on, these nodes):

1. `node fiber/bot-demo.ts http://localhost:5180/jobs/<id> 8` on a job with an 8 CKB stake: 8 of 8 applications were staked, with 64 CKB locked on the bot's node.
2. The employer marked all eight as spam on the review page.
3. Without anyone touching it, the server's forwarder sent the waiting spam stakes to the charity address in one transfer of 69 CKB: the bot's 64 plus 5 from an earlier run. It's [`0x4589bc4c…da41`](https://testnet.explorer.nervos.org/transaction/0x4589bc4c78b3b49a414969db8888f8d15f8103f8c3d40444f4b167b6aeebda41), committed in about a minute.
4. The transparency page showed 69 CKB kept for charity, and all nine entries as "Sent to charity".

## What the server's Fiber client must do

These came out of running the check, and the real client (`server/src/fiberRpc.ts`) follows them:

1. **Ask for SHA-256.** `new_invoice` needs `hash_algorithm: "sha256"`. Without it Fiber uses CKB's blake2b, and settling fails with "Hash mismatch".
2. **Require a long enough hold.** Without a minimum, the paying node decides how long to lock the payment, and it varies a lot. On v0.10.1 testnet we saw 98.7, 274.7 and 298.7 hours. On an earlier 0.9 dev chain one payment was locked for only 6.7 hours, which would hand a stake back long before a 72-hour review ends. `new_invoice` takes `final_expiry_delta` in milliseconds, and ApplyBond sets the job's review window plus 8 hours:

   | `final_expiry_delta` | Held for, on v0.10.1 testnet |
   | --- | --- |
   | none | 98.7 to 298.7 h, unpredictable |
   | 80 h | 112, 188 and 192 h: always at least 80 |
   | 7 days | 284 h |
   | 15 days | refused: the limit is 1,209,600,000 ms (14 days) |

   All three of ApplyBond's windows (24, 48 and 72 hours) fit well inside the limit.
3. **Read balances as Fiber reports them.** `local_balance` still includes money locked in pending payments. What a node can spend is `local_balance − offered_tlc_balance`.
4. **Invoice statuses** are `Open`, `Received` (paid and held), `Paid` (settled), `Cancelled` and `Expired`, the states B4's watchers already use.
5. **Use the network's currency:** `Fibt` on testnet, `Fibb` on mainnet. The node refuses any other.

## Not done here

**SUSD:** the plan kept an SUSD channel ready in case CKB stakes didn't work. They work, so stakes stay in CKB and there's no SUSD channel.
