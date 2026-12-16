# ApplyBond

A job board where every application carries a small refundable stake, held on Fiber Network.

![ApplyBond home page](docs/screenshots/landing.jpg)

Applying for jobs costs nothing today, so people use AI tools to send hundreds of applications at once and recruiters get buried. On ApplyBond each application locks a small CKB stake in a Fiber hold invoice. The applicant gets it all back when the employer accepts, rejects or never replies, when they withdraw, or when the job closes. Only an application the employer marks as spam loses its stake. That goes to a published charity address, never to the employer. On testnet the address is a stand-in the team holds, and a named charity takes it over before mainnet.

A real applicant gets their money back. Someone sending a thousand applications has to lock a thousand stakes at once and loses every one that gets flagged.

Built for the Nervos "Show Me the Use Case" Fiber Network Product Hackathon, December 2026.

## Contents

- [Links](#links) and [Try it on the live site](#try-it-on-the-live-site)
- [Screenshots](#screenshots)
- [What's real and what's simulated](#whats-real-and-whats-simulated)
- [Proof on CKB testnet](#proof-on-ckb-testnet)
- [How it uses Fiber](#how-it-uses-fiber)
- [Run it locally](#run-it-locally), [Tests](#tests) and [If something goes wrong](#if-something-goes-wrong)
- [Known limitations](#known-limitations)
- [Fiber testnet nodes and checks](#fiber-testnet-nodes-and-checks)
- [Server reference](#server-reference)
- [What comes next](#what-comes-next)

## Links

| What | Where |
| --- | --- |
| Live site on CKB testnet | https://applybond.vercel.app |
| Same live site, served from our own server | https://applybond.138-68-144-16.sslip.io |
| Browser-only demo (simulated payments, no server) | https://applybond-review.netlify.app |
| Testnet proof: payment hashes and charity transfers | [`docs/TESTNET.md`](docs/TESTNET.md) and [below](#proof-on-ckb-testnet) |
| API reference | [`docs/API.md`](docs/API.md) |

The first two addresses are the same system with the same data. The second skips Vercel, which some networks reach slowly. In Nigeria, for example, Vercel's addresses sometimes take a long time to answer or don't answer at all.

## Try it on the live site

This is the real system: the API, two Fiber nodes and the charity forwarder run on our server, and every stake is a real hold invoice on testnet. If you don't have a Fiber node, press **Pay with our testnet node** on the stake step, and our second testnet node pays it for you (stakes up to 100 CKB; testnet CKB has no real value).

A two-minute check:
1. Open **Post a job**, sign up as an employer and post a job with a 5 CKB stake.
2. Open the job from the board and apply with a CV link or a PDF/Word file. You get a real hold invoice; press **Pay with our testnet node**. The stake shows as held within seconds.
3. Keep the tracking link it gives you, or make a 6-character short link from the tracker.
4. Back on the employer dashboard, the bell shows the new application. Open it and reject it with a note. The tracking link now shows the stake refunded and your note.
5. Apply again and mark that one as spam, saying why. The applicant sees the reason on their tracker, and the stake shows up on the **Transparency** page as kept for charity.

## Screenshots

| | |
| --- | --- |
| ![Job board](docs/screenshots/job-board.jpg) **Job board.** Every role shows its stake, review window and the employer's response rate. | ![Hold invoice](docs/screenshots/hold-invoice.jpg) **Lock the stake.** A real Fiber hold invoice, as a QR code and text. |
| ![Stake held](docs/screenshots/stake-held.jpg) **Stake held.** The money has left the applicant's channel, but nobody has received it. | ![Review page](docs/screenshots/review.jpg) **Review.** The employer accepts, rejects or marks spam. The card on the right is a spam application. |
| ![Tracker after a decision](docs/screenshots/tracker-refunded.jpg) **Tracker.** The decision, the employer's note and the refunded stake. No account needed. | ![Public spam log](docs/screenshots/spam-log.jpg) **Transparency.** Every kept stake, with its Fiber payment hash and the on-chain transfer to charity. |

## What's real and what's simulated

| Part | Status |
| --- | --- |
| Website: every screen, employer accounts, applying with a CV upload, tracker and short links, review page, notifications, closing and reopening jobs, transparency page | Real, live at both addresses above |
| Backend API: accounts, jobs, applications, stats, spam log, notifications | Real, in `server/`, running on our server |
| Fiber hold invoices: create, check, cancel, settle | Real, on CKB testnet, with two official `fnn` v0.10.1 nodes |
| Watchers: paid stakes, review deadlines, lapsed invoices | Real, run every 15 seconds by the server |
| Charity forwarding on chain | Real, on testnet. The charity address is a stand-in the team holds until a real charity is chosen |
| "Pay with our testnet node" on the live site | Real testnet payments, but from our own second node, not the applicant's. It's there so anyone can try the flow without a Fiber node |
| The browser-only demo on Netlify | Simulated. Everything runs in your browser and the "Simulate payment" button plays the Fiber payment |
| Running locally with the stand-in node (option 2 below) | Simulated payments. The server, database and every screen are real |
| Paying from a phone | Not possible yet. Paying a Fiber invoice needs a Fiber node, and no mobile wallet we know of supports Fiber |

## Proof on CKB testnet

Every way a stake can end was run through the web app against the real server and Fiber nodes on 12 December 2026, with 5 CKB stakes:

| Path | Payment hash | Result on the board's node |
| --- | --- | --- |
| Accept | `0xaca4c6b8…ef35def` | Cancelled, stake returned |
| Reject | `0xaf8317d3…9fae2604` | Cancelled, stake returned |
| Withdraw | `0x8b1caf4c…b348044` | Cancelled, stake returned |
| Expiry | `0xd21fd2b0…ceaf0c5e` | Cancelled by the watcher at the deadline |
| Job closed | `0x07d0c514…ddbbc1` | Cancelled, stake returned |
| Spam | `0x55c55ec0…12d0904f` | Paid, stake kept for charity |

Across the six paths, exactly one stake moved: the spam one. The other five came back to the shannon. The full hashes and details are in [`docs/TESTNET.md`](docs/TESTNET.md).

Charity transfers on testnet (a CKB transfer can't be smaller than 61 CKB, so spam stakes are batched until there's at least that much):
- [`0x70910d28…e448`](https://testnet.explorer.nervos.org/transaction/0x70910d286c7cad096e5c7375e8e801374e81ca37b2853154ef00770e6a54e448)
- [`0x53c4f4b6…bf3c35`](https://testnet.explorer.nervos.org/transaction/0x53c4f4b61ab96145934beaeed43a0691ca8d80f22ceadc04a1971b722cbf3c35)
- [`0xc8ce2239…fd93e44`](https://testnet.explorer.nervos.org/transaction/0xc8ce2239e52b641ce0f82d36495b8202ddb18ab0ef04c82ca8e38fad7fd93e44), 80 CKB from three spam stakes on the live site

## How it uses Fiber

Every stake is a Fiber **hold invoice**: a payment that leaves the applicant's channel and stays locked until whoever holds the secret either settles it or cancels it. Fiber brings this Lightning idea to CKB, which makes small refundable stakes cheap enough to use for every application. We don't change anything in Fiber. The server uses four RPC calls every `fnn` node has:

| Call | When |
| --- | --- |
| `new_invoice` with only a `payment_hash`, `hash_algorithm: "sha256"` and `final_expiry_delta` | Someone applies. The server keeps the secret, encrypted, so the node can't settle on its own |
| `get_invoice` | The watcher checks for payment (`Received`) and the state of every hold |
| `cancel_invoice` | Accept, reject, withdraw, job closed, or no decision by the deadline. The stake goes back to the applicant |
| `settle_invoice` with the secret | Marked as spam. The stake lands on the board's node and is then sent to the charity address |

```mermaid
sequenceDiagram
    participant A as Applicant's Fiber node
    participant W as ApplyBond website
    participant S as ApplyBond server
    participant N as Board's Fiber node
    participant C as CKB testnet
    A->>W: Apply (details and CV)
    W->>S: POST /jobs/:id/applications
    S->>S: Make a 32-byte secret, store it encrypted
    S->>N: new_invoice(payment_hash = sha256(secret))
    S-->>W: Hold invoice, shown as a QR code
    A->>N: Pay. The stake is locked, nobody receives it
    S->>N: get_invoice says Received. The review window starts
    alt Accept, reject, withdraw, job closed or deadline passed
        S->>N: cancel_invoice. The stake returns to the applicant
    else Marked as spam, with a reason the applicant sees
        S->>N: settle_invoice(secret). The stake lands on the board's node
        S->>C: The forwarder sends spam stakes to the charity address, at least 61 CKB at a time
    end
```

1. The applicant applies. The server makes a random 32-byte secret, keeps it encrypted, and asks its Fiber node for a hold invoice on the secret's SHA-256 hash.
2. The applicant pays from their own Fiber node. The money leaves their channel, but nobody receives it yet. The server sees the payment and starts the review window (24, 48 or 72 hours, chosen by the employer).
3. Accept, reject, withdraw, job closed or no decision by the deadline: the server cancels the invoice and the stake goes back.
4. Spam: the employer gives a reason, which only the applicant sees. The server settles the invoice with the secret. The stake lands in the board's node, and a separate wallet forwards it on chain to the charity address. The public spam log shows both hashes: the payment and the charity transfer.

Some things we learned on real nodes: an expired hold doesn't refund itself, so the watcher cancels it; invoices must ask for SHA-256 and a minimum hold longer than the review window; and a payment hash can never be reused. The details are in [Fiber testnet nodes and checks](#fiber-testnet-nodes-and-checks).

### How the parts fit together

```mermaid
flowchart LR
    B[Browser] -->|website and /api| V[Vercel]
    B -->|website and /api| K[Caddy on our server]
    V -->|/api| K
    K --> API[ApplyBond API<br/>Node 24, Express, SQLite]
    API -->|RPC, this machine only| BN[Board fnn node]
    API -->|RPC, testnet button only| PN[Payer fnn node]
    API -->|charity transfers| CKB[CKB testnet RPC]
    PN <-->|payment channel| BN
```

Both Fiber nodes and the API run on one small DigitalOcean server. The node RPC ports only listen on that machine. Fiber's docs warn never to expose them, since anyone who can call a node can move its money.

## Run it locally

You need Node.js 24 or newer (the server uses Node's built-in SQLite and runs TypeScript directly) and npm. There are three ways to run it. The first is quickest, and the third uses real Fiber nodes.

### 1. The website on its own

Everything runs in your browser, with a "Simulate payment" button instead of Fiber. Data is kept in the browser's local storage.

```bash
cd web
npm install
npm run dev
```

Open http://localhost:5173.

### 2. Website and server, with a stand-in Fiber node

The real server and database, with an in-memory stand-in for the Fiber node. No wallet or testnet CKB needed. Run the server in one terminal:

```bash
cd server
npm ci
cp .env.example .env
npm run dev
```

The API answers at http://127.0.0.1:4000/api/health. In a second terminal:

```bash
cd web
npm install
VITE_API_MODE=http npm run dev
```

Open http://localhost:5173 and try the whole flow:

1. Sign up as an employer and post a job.
2. Open the job from the board and apply. On the stake step, press **Simulate payment** (it shows as "Local server"). The stake turns held.
3. Apply a second time the same way.
4. On your dashboard, open **Review**. Reject the first application with a note, and mark the second as spam.
5. The first tracking link now shows the stake refunded with your note. The **Transparency** page shows the spam stake waiting for the next charity batch.

What's simulated here: the payments, which the stand-in node forgets when the server restarts. Spam stakes stay waiting, because no charity wallet is set up.

### 3. Website and server on real Fiber testnet nodes

[Fiber testnet nodes and checks](#fiber-testnet-nodes-and-checks) shows how to run two official `fnn` v0.10.1 nodes (one plays ApplyBond, one plays an applicant), fund them from the faucet and open a channel. Start from option 2, then set these in `server/.env` and restart the server:

```bash
FIBER_MODE=rpc
FIBER_RPC_URL=http://127.0.0.1:8227
# Optional: lets the site's "Pay with our testnet node" button pay stakes from the second node
TESTNET_PAYER_RPC_URL=http://127.0.0.1:8237

# Optional: forward spam stakes on chain. The key's wallet needs testnet CKB of its own. Never commit it.
# CHARITY_ADDRESS=ckt1...
# FORWARDER_KEY=<64 hex characters>
```

Now each stake is a real hold invoice. Paying, refunding and settling happen on the nodes, and you can check them with `get_invoice` and `list_channels`. The scripts in `fiber/` repeat the checks in the Proof section above.

### Tests

```bash
cd server
npm test && npm run check && npm run lint
cd ../web
npm test && npm run lint && npm run build
```

The server tests (about 290) start a real server on a free port with an in-memory database. They cover every way a stake can end, and failures such as a Fiber node that is down or slow, spam and a withdrawal arriving together, 20 withdrawals of the same stake at once, a stake paid just as the job closes, and missing CSRF tokens. The web tests (about 40) cover the API client and the demo backend.

### If something goes wrong

| What you see | Why | Fix |
| --- | --- | --- |
| Vite says "Port 5173 is already in use" | Another program is using 5173 | Stop it, or run `npm run dev -- --port 5174` and set `WEB_ORIGIN=http://localhost:5174` in `server/.env` |
| "This site is not allowed to call the ApplyBond API" | The site's address doesn't match `WEB_ORIGIN` | Set `WEB_ORIGIN` in `server/.env` to the address Vite prints, and restart the server |
| The server stops at start-up with a list of settings | A value in `.env` is wrong. The list says which | Fix that setting. `.env.example` explains each one |
| npm warns about the engine, or the server won't start | Node is older than 24 | Install Node 24 |
| Fiber shows as "not connected" in option 3 | The node isn't running, or `FIBER_RPC_URL` points elsewhere | `fiber/testnet-nodes.sh status` |

## Known limitations

- It runs on testnet only. Nothing here has run on mainnet.
- Paying a stake needs a Fiber node. No mobile wallet we know of supports Fiber yet. The live site's "Pay with our testnet node" button is our own node paying, so it's for trying ApplyBond, not real use.
- The server holds every invoice secret. That's how it can refund or settle on its own, and it means applicants trust the operator not to settle without a spam flag. Every settled stake is on the public spam log with its payment hash.
- The charity address is a stand-in the team holds. A real charity has to be chosen before mainnet.
- Spam stakes are sent on in batches. A CKB transfer can't be smaller than 61 CKB, so they wait in the board's node until there's at least that much.
- There's no appeal yet. An applicant can't challenge a spam flag, and nobody reviews employers who flag too often.
- Notifications are only in the app. There are no emails.
- The API runs as one process. Each application is locked in memory while it changes, so the API can't be spread over several machines as it is.
- A stake can stay locked for the review window plus 8 hours (up to 80 hours). On routed payments that ties up liquidity on every hop. Our test channel is direct.

The live site depends on outside services: Vercel hosts the website and passes `/api` through to our server, a DigitalOcean server runs the API and both Fiber nodes, and the charity forwarder uses the public CKB testnet RPC (`testnet.ckb.dev`). Setting up testnet nodes yourself also needs the Nervos faucet, which has a CAPTCHA.

## What's in the repo

| Folder | What it is |
| --- | --- |
| `web/` | The website: Vite, React, TypeScript and Tailwind |
| `server/` | The API: Node 24, Express 5, SQLite, the Fiber client, watchers and the charity forwarder |
| `fiber/` | Testnet node setup and the scripts that check everything against real nodes |
| `docs/` | The API reference and the testnet proof |

Security, briefly: nothing secret reaches the browser. Passwords are hashed with argon2id, sessions sit in httpOnly cookies with CSRF protection, invoice secrets are encrypted at rest, and the Fiber node only takes calls from the server.

## Fiber testnet nodes and checks

ApplyBond keeps each stake in a Fiber **hold invoice**. The server creates the invoice for the SHA-256 of a secret only it knows, the applicant pays it, and the payment stays locked until the server either:

- **cancels** it, and the stake flows back to the applicant (accept, reject, withdraw, closed job, expired window), or
- **settles** it with the secret, and the stake is the board's to forward to charity (spam).

Everything here uses only the official tools from [fiber.world/docs](https://www.fiber.world/docs/build/toolchain): the `fnn` node from [nervosnetwork/fiber](https://github.com/nervosnetwork/fiber/releases) and the [Nervos testnet faucet](https://faucet.nervos.org/).

### Two testnet nodes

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

### The check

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

### The server on real nodes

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

### Watchers and the charity forwarder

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

### The bot demo

```bash
node fiber/bot-demo.ts <job link> [how many]
```

For the demo video. It plays a bulk-apply bot: many applications to one job with the same cheerful letter, each stake paid from the bot's own Fiber node (`BOT_RPC`, the applicant node by default). It only uses the public API, so the server's per-IP apply limit applies to it like anyone else. Then it prints how much CKB the flood has locked up.

On CKB testnet, 12 Dec 2026, against the full stack (web app, server with the forwarder on, these nodes):

1. `node fiber/bot-demo.ts http://localhost:5180/jobs/<id> 8` on a job with an 8 CKB stake: 8 of 8 applications were staked, with 64 CKB locked on the bot's node.
2. The employer marked all eight as spam on the review page.
3. Without anyone touching it, the server's forwarder sent the waiting spam stakes to the charity address in one transfer of 69 CKB: the bot's 64 plus 5 from an earlier run. It's [`0x4589bc4c…da41`](https://testnet.explorer.nervos.org/transaction/0x4589bc4c78b3b49a414969db8888f8d15f8103f8c3d40444f4b167b6aeebda41), committed in about a minute.
4. The transparency page showed 69 CKB kept for charity, and all nine entries as "Sent to charity".

### What the server's Fiber client must do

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
4. **Invoice statuses** are `Open`, `Received` (paid and held), `Paid` (settled), `Cancelled` and `Expired`, the states the server's watchers use.
5. **Use the network's currency:** `Fibt` on testnet, `Fibb` on mainnet. The node refuses any other.

### Not done here

**SUSD:** the plan kept an SUSD channel ready in case CKB stakes didn't work. They work, so stakes stay in CKB and there's no SUSD channel.

## Server reference

The full endpoint contract is in [`docs/API.md`](docs/API.md). This section explains how the server behaves.

Node 24 runs the TypeScript directly, so there's no build step. `npm run check` type-checks it.

### Commands

Run these in `server/`.

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the server and restarts it when a file changes |
| `npm start` | Runs the server |
| `npm test` | Runs the tests (Vitest, a real server on a free port, an in-memory database) |
| `npm run check` | Type-checks |
| `npm run lint` | Lints |

### Settings

Every setting is checked at start-up. Anything wrong stops the server with a list of the problems. `.env.example` explains each one. The ones that matter in production:

- `NODE_ENV=production`
- `WEB_ORIGIN`: the site's https origin. Only that site can call the API with cookies.
- `TRUST_PROXY`: the number of proxies in front of the server. Otherwise every visitor shares one rate limit.
- `DATABASE_PATH`: on a disk that survives restarts. The folder is created readable by the server's user only.
- `SECRET_KEY`: 32 random bytes. Back it up next to the database: without it, held spam stakes can't be settled.
- `CHARITY_ADDRESS` and `FORWARDER_KEY`: where spam stakes go, and the private key of the wallet that sends them. The wallet needs CKB for the transfers. Keep its key out of the repo, like `SECRET_KEY`.
- `FIBER_MODE=rpc` and `FIBER_RPC_URL`: the board's own `fnn` node, for example `http://127.0.0.1:8227`. Keep that port reachable from this server only, because anyone who can call the node can move its money.

### How it's put together

| Path | What's there |
| --- | --- |
| `src/index.ts` | Start-up: settings, database, migrations, listen, clean shutdown |
| `src/app.ts` | The Express app and the order requests pass through |
| `src/config.ts` | The settings and their checks |
| `src/errors.ts` | The documented error shape and the error handler |
| `src/validate.ts` | `parse(schema, input)`: every route checks its input with this |
| `src/security.ts` | Security headers, origin check, rate limits, JSON-only writes |
| `src/db/` | Opening SQLite (Node's built-in driver), and migrations |
| `src/auth/` | Password hashing, sessions, CSRF tokens, cookies |
| `src/employers.ts` | What the API shows about an employer |
| `src/jobs.ts` | Job rules, the public job shape, response rates |
| `src/money.ts` | CKB ↔ shannons without floating point |
| `src/applications.ts` | Application rules, the per-application lock, the watchers |
| `src/secrets.ts` | Encrypting hold-invoice secrets |
| `src/fiber.ts` | What the API needs from a Fiber node, and the in-memory stand-in |
| `src/fiberRpc.ts` | The real Fiber client, JSON-RPC to an `fnn` node |
| `src/charity.ts` | The charity forwarder: on-chain transfers of spam stakes to `CHARITY_ADDRESS` |
| `src/routes/` | One file per area of the API |

Every request to `/api` passes through, in order:
1. security headers, `Cache-Control: no-store`, and CORS headers for our own site
2. rate limits (all requests, then writes), so preflights count too
3. the origin check, which answers preflights and refuses writes from other sites
4. a JSON-only check on writes
5. the CSRF check on writes
6. the logo upload, which has its own 220 kB body limit
7. a 64 kB body limit for everything else
8. the route
9. the error handler

### Employer accounts

| Endpoint | What it does |
| --- | --- |
| `GET /auth/csrf` | Gives the page its CSRF token |
| `POST /auth/signup` | Creates the account and signs in (201) |
| `POST /auth/login` | Signs in |
| `POST /auth/logout` | Signs out (204) |
| `GET /auth/me` | The signed-in employer, or 401 |
| `POST /auth/password` | Changes the password and signs out every other device (204) |
| `PATCH /employer/me` | Changes name and company |
| `POST /employer/logo` | Saves or removes the logo |
| `GET /employers/:id/logo` | Serves a logo, cached for a year per version |

- **Passwords:** argon2id from Node's own `crypto` (19 MiB, 2 passes), stored in the standard PHC format. A wrong email takes as long as a wrong password.
- **Sessions:** a random 32-byte token in an httpOnly, SameSite=Lax cookie that lasts 7 days. The database keeps only its SHA-256. Logging in ends the browser's previous session. In production the cookie is Secure and named `__Host-ab_session`.
- **CSRF:** double-submit. The token sits in an httpOnly, SameSite=Strict cookie; the page reads it from `GET /auth/csrf` and echoes it in `X-CSRF-Token`. It's replaced at log-in and log-out, and the web client then refreshes it once automatically.
- **Limits:**
  - failed log-ins: 5 per email and 20 per IP, per 15 minutes
  - new accounts: `SIGNUP_LIMIT_PER_HOUR` per IP
- **Logos:** a PNG, JPEG or WebP data URL up to 150 kB. The bytes must really be that type, and SVG is refused. Each change bumps a version in the URL.

### Jobs

| Endpoint | Who | What it does |
| --- | --- | --- |
| `GET /jobs` | anyone | Open jobs, newest first (up to 500) |
| `GET /jobs/:jobId` | anyone | One job, open or closed |
| `GET /employer/jobs` | employer | Their own jobs, open and closed |
| `POST /jobs` | employer | Posts a job (201) |
| `PATCH /jobs/:jobId` | owner | Edits an open job |
| `POST /jobs/:jobId/close` | owner | Closes, then refunds every held stake and cancels open invoices: `{ job, refunded, pending }` |

- Another employer's job answers `403`, and an unknown one `404`.
- Once anyone has paid to apply, or holds an unexpired invoice, the stake, review window and contact rule are locked (`409`). Text, field, type and workplace can always change. Each application also keeps the stake and window it was made under, so its deadline never follows a later edit.
- `applications` counts paid applications only. `responseRate` is answered ÷ finished: finished means accepted, rejected, spam or timed out, and answered leaves out the timeouts.
- Closing marks the job closed first, so no new application or payment can land on it, then returns every held stake and cancels every open invoice through the same lock and rules as the watchers. If the node is down, the job still closes, `pending` counts the stakes not yet returned, and the watchers return them as soon as the node is back. A held stake on a closed job always goes back, however it got there.
- Stakes are decimal strings in the API (`"0.00000001"`) and whole shannons in the database, converted without floating point (`src/money.ts`).

### Applications and stakes

| Endpoint | Who | What it does |
| --- | --- | --- |
| `POST /jobs/:jobId/applications` | anyone | Applies: creates a hold invoice and returns the tracking token, once (201) |
| `GET /applications/:id` | `X-Tracking-Token` | The applicant's own application |
| `POST /applications/:id/withdraw` | `X-Tracking-Token` | Withdraws while held; the stake comes back |
| `GET /jobs/:jobId/applications?status=` | owner | Paid applications, newest first, with contact details |
| `POST /applications/:id/decision` | owner | `accept`, `reject` (both refund, with an optional note) or `spam` (settles) |

- **The secret.** Each application gets a random 32-byte secret. The hold invoice is for its SHA-256, and the secret is kept encrypted with `SECRET_KEY` (AES-256-GCM). It's only ever used to settle spam. Every other outcome cancels the invoice, which sends the stake back through the same channels with no address needed.
- **Tracking tokens** are 32 random bytes, stored as SHA-256 and compared in constant time. A wrong token answers exactly like an unknown id, so applicants can only ever see their own.
- **One change at a time.** Each application has a lock, so a decision, a withdrawal, closing the job and the watchers can never send Fiber conflicting instructions for the same stake. Fiber is always called first; if it refuses, nothing in the database changes. Every update is also guarded on the status it expects.
- **The watchers** run every 15 seconds, and also whenever an application is read:
  - a paid invoice becomes a held stake, and the review clock starts
  - an invoice that lapses unpaid becomes `abandoned`
  - a held stake past its deadline is refunded as `expired`
  - a stake paid after its job closed, or still held on a closed job, is refunded straight away
  - an invoice Fiber reports as settled is recorded as spam: only this server can settle, so it was a spam decision whose reply was lost
  - while Fiber is down they wait, then catch up; a full sweep never overlaps the last one, and held stakes that must go back come first
  - an unpaid invoice the node no longer knows is let go an hour after it lapsed
- **Applying** is limited per IP per hour (`APPLY_LIMIT_PER_HOUR`), since an application is free until its stake is paid. The job is read again just before the application is saved: if it closed, or its stake, window or contact rule changed while the invoice was being made, the invoice is cancelled and the answer is `409 job_closed`.
- **CV uploads** are read only a few at a time across every visitor (`UPLOADS_AT_ONCE`), one per visitor, and each must arrive within `UPLOAD_READ_SECONDS` (60) or its connection is closed, since each one sits in memory a few times over while it's checked. Past that, and once unpaid applications' files reach `UNPAID_CV_LIMIT_MB`, new uploads get `429 rate_limited` with `Retry-After`. Applications with only a link aren't affected.
- **What applicants send** is cleaned like all text (see `src/validate.ts`). Emails follow one strict rule, and the CV link must be a public `http(s)` page with a real domain name: no IP address, `localhost`, one-word host or `user:password@`. It's stored the way browsers read it, so a look-alike Unicode domain shows as `xn--…`.
- **Fiber** sits behind `src/fiber.ts`:
  - `FIBER_MODE=fake` is an in-memory stand-in that keeps a real node's rules (a settled stake can't be cancelled, and settling needs the right secret). It's only allowed on a server listening on this machine alone (`HOST` 127.0.0.1, localhost or ::1), and so is running without `SECRET_KEY`. With it, outside production, `POST /dev/fiber/pay { applicationId }` plays the applicant paying.
  - `rpc` (`src/fiberRpc.ts`) is the real client: JSON-RPC to an `fnn` node. Every invoice asks for SHA-256 and a minimum hold of the review window plus 8 hours (see [What the server's Fiber client must do](#what-the-servers-fiber-client-must-do)). Node errors are logged with the method name only, never the call's parameters, and users see a plain message. An unreachable node, or one silent for 10 seconds, is `503 fiber_unavailable`.
  - `off` refuses anything that moves a stake.

### Notifications

| Endpoint | Who | What it does |
| --- | --- | --- |
| `GET /employer/notifications` | employer | `{ unread, notifications }`: the 20 newest paid applications on their jobs |
| `POST /employer/notifications/read` | employer | `{ upTo? }`: marks as seen up to that `paidAt`, the newest the list showed, or everything so far (`204`) |
| `POST /jobs/:jobId/reviewed` | owner | Opening a job's review page counts as seeing its applications (`204`) |

- A notification is an application whose stake is held: someone applied and paid. Unpaid invoices never notify anyone. Each one carries the application id, job, applicant's name, current status, stake and `paidAt`.
- It's new if it was paid after the employer last opened the list or that job's review page, whichever was later. `GET /employer/jobs` gives each job a `newApplications` count with the same rule, for the dashboard.
- The time a stake was paid is recorded when the watcher sees it held, after Fiber answers, so a read during that call can't hide it (migration `006_notifications.sql`). The migration gives older paid applications a paid time and starts every employer's bell at zero.

### Transparency

| Endpoint | What it does |
| --- | --- |
| `GET /stats` | Stakes held, refunded and sent to charity, the typical refund time, and the charity address |
| `GET /spam-log?page&limit&jobId&since&status&hash` | The public spam log, 20 a page by default, newest first |

- Every amount is summed from the database in shannons, so the page always matches the tables to the shannon.
- **Typical refund time** is the median of the last 200 refunds, timed from the decision to Fiber confirming the hold was cancelled. Each refund path records its own time.
- **The spam log** carries the job, amount, payment hash, flag time and forwarding hash, and nothing that leads back to an applicant.
  - filters: `jobId` (closed jobs too), `since` = `7d` / `30d` / `all`, `status` = `waiting` / `sent` / `all`, and `hash` (part of a payment or forwarding hash, any letter case)
  - a page past the end gives the last page
  - the `jobs` field lists every job in the log, for the filter
- `CHARITY_ADDRESS` is checked as a CKB address for the right network. It's `null` until it's set.
- **The charity forwarder** (`src/charity.ts`) runs every minute when `FORWARDER_KEY` and `CHARITY_ADDRESS` are set. It sends every spam stake still waiting to the charity address in one on-chain CKB transfer, paid from its own wallet. ApplyBond keeps none of it.
  - A CKB transfer can't be smaller than the cell that holds it, 61 CKB for a plain address. So stakes wait until at least `FORWARD_MIN_CKB` (default and minimum 61) is due, and then go together.
  - Each transfer is signed and saved before it's sent. After a restart, the same transfer is resent, never a second one, so the charity can't be paid twice. Only one transfer is out at a time.
  - An entry's `forward_tx_hash` is set only once its transfer is committed on chain, so `sent` in the spam log always means on chain. If the node loses a transfer, the same one is resent, never a new one. Only a transfer the node reports as rejected is given up, and its stakes go into the next one. A resend that fails because its inputs are spent keeps waiting, since that's usually the transfer already on chain; the log asks a person to check the wallet if it never commits.
  - Spam stakes settle into the board's Fiber channel, and the forwarder pays the same amount from its own on-chain wallet. Keep that wallet funded; the channel balance it mirrors can be moved on chain whenever the channel is closed.
  - Uses CCC (`@ckb-ccc/core`, the CKB DevRel SDK) and `CKB_RPC_URL`, which defaults to the public node for `FIBER_NETWORK`.

`GET /auth/me` answers `{ "employer": null }` when no one is signed in, not 401: every page asks it on load, and an error there would show up in every visitor's console.

### Database

SQLite through `node:sqlite`, in WAL mode with foreign keys on. Migrations live in `src/db/migrations` as `NNN_name.sql`. They run in order at start-up, each in a transaction. A merged migration is never edited: changes go in a new file.

Amounts are stored as whole shannons (1 CKB = 100,000,000) and times as milliseconds since 1970, so sums and comparisons are exact. The API turns them into decimal strings and ISO dates. The schema also refuses impossible data on its own: a stake held without a review deadline, a rejected application whose stake wasn't refunded, a currency other than CKB. Tables are `STRICT`, so a fraction of a shannon or a time stored as text is refused too. The spam log is guarded by triggers: an entry can't be deleted or edited, and its transfer hash is set once and then stays, so a bug in the app can't rewrite the public record.

No secret is stored as it is: passwords are argon2id hashes, session and tracking tokens are SHA-256 hashes, and hold-invoice secrets are encrypted with `SECRET_KEY`.

### Hosting

The website calls `/api` on its own address, so whatever serves the site must also pass `/api/*` to this server. On applybond.vercel.app a Vercel rewrite does it and adds a shared secret so the server can trust the visitor's IP for rate limits. On our own server, Caddy serves the site and `/api` on one address. Keeping the API on the site's own address keeps the session cookie first-party. Safari and others block cross-site cookies, so a separate API domain would break logging in.

## What comes next

| When | What |
| --- | --- |
| January 2027 | Mainnet, with a named charity receiving spam stakes. Pro and Team plans for employers |
| February 2027 | Paying a stake from the browser through a hosted Fiber node (an LSP), so applicants don't need their own node. Verified employer badges and response records |
| March 2027 | An opt-in pool of applicants with a record of real applications, for paying recruiters. An "Apply with ApplyBond" widget and API for job boards, hackathons and grant programmes |

Also planned, without a date yet: an appeal for applicants who think a spam flag was unfair, and a review of employers who flag unusually often.

ApplyBond never earns from stakes. Employers pay for plans and the widget; spam stakes always go to charity, so nobody has a reason to flag honest applicants.

## Team

- Emmanuel Ayanleye: idea, design and build
- Kilani Ridwan Tobiloba (Mahrez): code review, testing on Fiber testnet, and the server
- Daniel "Wiz" (Pelumi): product direction, testing and outreach
