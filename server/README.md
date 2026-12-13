# ApplyBond API server

The backend behind the web app. It follows the contract in `docs/API.md`, which arrives on `main` with the frontend PRs.

Node 24 runs the TypeScript directly, so there's no build step. `npm run check` type-checks it.

## Run it

```bash
cd server
npm ci
cp .env.example .env
npm run dev
```

The API listens on `http://127.0.0.1:4000/api`. The web app's dev server already passes `/api` through to it, so with both running, start the web app with `VITE_API_MODE=http npm run dev` to use the real API instead of the demo.

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the server and restarts it when a file changes |
| `npm start` | Runs the server |
| `npm test` | Runs the tests (Vitest, a real server on a free port, an in-memory database) |
| `npm run check` | Type-checks |
| `npm run lint` | Lints |

## Settings

Every setting is checked at start-up. Anything wrong stops the server with a list of the problems. `.env.example` explains each one. The ones that matter in production:

- `NODE_ENV=production`
- `WEB_ORIGIN`: the site's https origin. Only that site can call the API with cookies.
- `TRUST_PROXY`: the number of proxies in front of the server. Otherwise every visitor shares one rate limit.
- `DATABASE_PATH`: on a disk that survives restarts. The folder is created readable by the server's user only.
- `SECRET_KEY`: 32 random bytes. Back it up next to the database: without it, held spam stakes can't be settled.
- `CHARITY_ADDRESS` and `FORWARDER_KEY`: where spam stakes go, and the private key of the wallet that sends them. The wallet needs CKB for the transfers. Keep its key out of the repo, like `SECRET_KEY`.
- `FIBER_MODE=rpc` and `FIBER_RPC_URL`: the board's own `fnn` node, for example `http://127.0.0.1:8227`. Keep that port reachable from this server only, because anyone who can call the node can move its money.

## How it's put together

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

## Employer accounts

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

## Jobs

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

## Applications and stakes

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
  - `rpc` (`src/fiberRpc.ts`) is the real client: JSON-RPC to an `fnn` node. Every invoice asks for SHA-256 and a minimum hold of the review window plus 8 hours (see `fiber/README.md` for why). Node errors are logged with the method name only, never the call's parameters, and users see a plain message. An unreachable node, or one silent for 10 seconds, is `503 fiber_unavailable`.
  - `off` refuses anything that moves a stake.

## Notifications

| Endpoint | Who | What it does |
| --- | --- | --- |
| `GET /employer/notifications` | employer | `{ unread, notifications }`: the 20 newest paid applications on their jobs |
| `POST /employer/notifications/read` | employer | `{ upTo? }`: marks as seen up to that `paidAt`, the newest the list showed, or everything so far (`204`) |
| `POST /jobs/:jobId/reviewed` | owner | Opening a job's review page counts as seeing its applications (`204`) |

- A notification is an application whose stake is held: someone applied and paid. Unpaid invoices never notify anyone. Each one carries the application id, job, applicant's name, current status, stake and `paidAt`.
- It's new if it was paid after the employer last opened the list or that job's review page, whichever was later. `GET /employer/jobs` gives each job a `newApplications` count with the same rule, for the dashboard.
- The time a stake was paid is recorded when the watcher sees it held, after Fiber answers, so a read during that call can't hide it (migration `006_notifications.sql`). The migration gives older paid applications a paid time and starts every employer's bell at zero.

## Transparency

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

## Database

SQLite through `node:sqlite`, in WAL mode with foreign keys on. Migrations live in `src/db/migrations` as `NNN_name.sql`. They run in order at start-up, each in a transaction. A merged migration is never edited: changes go in a new file.

Amounts are stored as whole shannons (1 CKB = 100,000,000) and times as milliseconds since 1970, so sums and comparisons are exact. The API turns them into decimal strings and ISO dates. The schema also refuses impossible data on its own: a stake held without a review deadline, a rejected application whose stake wasn't refunded, a currency other than CKB. Tables are `STRICT`, so a fraction of a shannon or a time stored as text is refused too. The spam log is guarded by triggers: an entry can't be deleted or edited, and its transfer hash is set once and then stays, so a bug in the app can't rewrite the public record.

No secret is stored as it is: passwords are argon2id hashes, session and tracking tokens are SHA-256 hashes, and hold-invoice secrets are encrypted with `SECRET_KEY`.

## Deploying (notes for S1)

The web app calls `/api` on its own domain, so the host has to forward `/api/*` to this server (a Vercel or Netlify rewrite). That keeps the session cookie first-party. Safari and others block cross-site cookies, so a separate API domain would break logging in.
