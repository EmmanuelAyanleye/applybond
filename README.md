# ApplyBond

A job board where every application carries a small refundable stake, held on Fiber Network.

Applying for jobs costs nothing today, so people use AI tools to send hundreds of applications at once and recruiters get buried. On ApplyBond each application locks a small CKB stake in a Fiber hold invoice. The applicant gets it all back when the employer accepts, rejects or never replies, when they withdraw, or when the job closes. Only an application the employer marks as spam loses its stake, and that money goes to a public charity address. ApplyBond keeps nothing.

A real applicant loses nothing. Someone sending a thousand applications has to lock a thousand stakes at once and loses every one that gets flagged.

Built for the Nervos "Show Me the Use Case" Fiber hackathon.

## Try it

**Live on CKB testnet:** https://applybond.vercel.app

This is the real system: the API, a Fiber node and the charity forwarder run on our server, and every stake is a real hold invoice on testnet. If you don't have a Fiber wallet, press **Pay with our testnet node** on the stake step, and our own testnet node pays it for you (stakes up to 100 CKB; testnet CKB has no real value).

A demo copy that runs entirely in your browser, with a "simulate payment" button, is at https://applybond-review.netlify.app.

A two-minute check:
1. Open **Post a job**, sign up as an employer and post a job with a 5 CKB stake.
2. Open the job from the board and apply with a CV link or a PDF/Word file. You get a real hold invoice; press **Pay with our testnet node**. The stake shows as held within seconds.
3. Keep the tracking link it gives you, or make a 6-character short link from the tracker.
4. Back on the employer dashboard, the bell shows the new application. Open it and reject it with a note. The tracking link now shows the stake refunded and your note.
5. Apply again and mark that one as spam. It shows up on the **Transparency** page as a stake kept for charity.

## What's real and what's demo

| Part | Status |
| --- | --- |
| Website (all screens, employer accounts, apply flow with CV uploads, tracker and short links, review page, notifications, closing and reopening jobs, transparency page) | Real, live at applybond.vercel.app |
| Backend API (accounts, jobs, applications, stats, spam log, notifications) | Real, in `server/`, running on our server |
| Fiber hold invoices: create, check, cancel, settle | Real, on CKB testnet, with official `fnn` v0.10.1 nodes |
| Watchers: paid stakes, review deadlines, lapsed invoices | Real, run every 15 seconds by the server |
| Charity forwarding on chain | Real, on testnet. The charity address is a stand-in the team holds until a real charity is chosen |
| Paying a stake from a phone | Not possible yet: paying a Fiber invoice needs a Fiber node, and no mobile wallet we know of supports Fiber. On the live site, our testnet node can pay small stakes for you |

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

## How it works

We don't change anything in Fiber. The server uses four calls every Fiber node already has.

1. The applicant applies. The server makes a random 32-byte secret, keeps it encrypted, and asks its Fiber node for a hold invoice on the secret's SHA-256 hash.
2. The applicant pays from their own Fiber node. The money leaves their channel, but nobody receives it yet. The server sees the payment and starts the review window (24, 48 or 72 hours, chosen by the employer).
3. Accept, reject, withdraw, job closed or no decision by the deadline: the server cancels the invoice and the stake goes back.
4. Spam: the server settles the invoice with the secret. The stake lands in the board's node, and a separate wallet forwards it on chain to the charity address. The public spam log shows both hashes: the payment and the charity transfer.

Some things we learned on real nodes: an expired hold doesn't refund itself, so the watcher cancels it; invoices must ask for SHA-256 and a minimum hold longer than the review window; and a payment hash can never be reused. The details are in [`fiber/README.md`](fiber/README.md).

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

[`fiber/README.md`](fiber/README.md) shows how to run two official `fnn` v0.10.1 nodes (one plays ApplyBond, one plays an applicant), fund them from the faucet and open a channel. Start from option 2, then set these in `server/.env` and restart the server:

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

The server tests (291) start a real server on a free port with an in-memory database. They cover every way a stake can end, and failures such as a Fiber node that is down or slow, spam and a withdrawal arriving together, 20 withdrawals of the same stake at once, a stake paid just as the job closes, and missing CSRF tokens. The web tests (40) cover the API client and the demo backend.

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

## Team

- Emmanuel Ayanleye: idea and build
- Tobiloba: code review
- Pelumi: testing and review
