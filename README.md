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

**The website in demo mode** (no server needed):

```bash
cd web
npm install
npm run dev
```

Open http://localhost:5173.

**The whole thing:** the server in [`server/`](server/README.md) runs with a built-in fake Fiber node by default, and with `FIBER_MODE=rpc` against real testnet nodes. [`fiber/README.md`](fiber/README.md) shows how to start two official `fnn` nodes on testnet, fund them from the faucet and run the checks above. Start the web app with `VITE_API_MODE=http npm run dev` to use the server.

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
