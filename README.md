# ApplyBond

A job board where every application carries a small refundable stake, held on Fiber Network.

![ApplyBond home page](docs/screenshots/landing.jpg)

Applying for jobs costs nothing today, so people use AI tools to send hundreds of applications at once and recruiters get buried. On ApplyBond each application locks a small CKB stake in a Fiber hold invoice. The applicant gets it all back when the employer accepts, rejects or never replies, when they withdraw, or when the job closes. Only an application the employer marks as spam loses its stake. That goes to a published charity address, never to the employer. On testnet the address is a stand-in the team holds, and a named charity takes it over before mainnet.

A real applicant gets their money back. Someone sending a thousand applications has to lock a thousand stakes at once and loses every one that gets flagged.

Built for the Nervos "Show Me the Use Case" Fiber Network Product Hackathon, December 2026.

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

Some things we learned on real nodes: an expired hold doesn't refund itself, so the watcher cancels it; invoices must ask for SHA-256 and a minimum hold longer than the review window; and a payment hash can never be reused. The details are in [`fiber/README.md`](fiber/README.md).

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
