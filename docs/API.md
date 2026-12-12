# ApplyBond API

The web app talks to this API through `web/src/api/http.ts`. The demo backend in `web/src/api/fake.ts` follows the same contract in the browser, and `web/src/api/types.ts` holds the TypeScript shapes used by both. When this file and `types.ts` disagree, that's a bug in one of them.

All paths sit under `/api`. Bodies are JSON. Amounts travel as decimal strings, never numbers, so nothing gets rounded on the way.

## Who can call what

There are two kinds of caller, and only one of them has an account.

- **Employers** sign up with email and password. The server keeps the session in an httpOnly, Secure, SameSite=Lax cookie that the page can't read. Passwords are hashed with argon2id.
- **Applicants** have no account. Applying returns a tracking token, shown once. They send it in the `X-Tracking-Token` header to read or withdraw their own application. The app keeps it after the `#` in the tracking link, so browsers never send it to a server or leak it in a referrer.
- **Everyone** can read open jobs, health, stats and the spam log.

## CSRF

Every request that isn't a GET carries `X-CSRF-Token`. The client gets one from `GET /auth/csrf` → `{ "csrfToken": "…" }` and reuses it. If the server answers `403` with code `csrf_invalid`, the client fetches a fresh token and retries once.

The token also sits in an httpOnly, SameSite=Strict cookie (double submit): another site can make the browser send the cookie but can't read it to fill the header. The server replaces it at log-in and log-out, which is when the client's one retry kicks in.

## Errors

Every error has the same body:

```json
{ "error": { "code": "not_found", "message": "That job does not exist." } }
```

`message` is written for the person using the app and is shown as is.

| Code | Status | When |
| --- | --- | --- |
| `bad_request` | 400 | Missing, wrong-typed or out-of-range input |
| `unauthorized` | 401 | No employer session, or a wrong password at log in |
| `forbidden` | 403 | The job or application belongs to another employer |
| `csrf_invalid` | 403 | Missing or stale CSRF token |
| `not_found` | 404 | No such job or application, or a wrong tracking token |
| `job_closed` | 409 | Applying to a closed job |
| `invalid_state` | 409 | The action doesn't fit the current status, for example deciding twice |
| `rate_limited` | 429 | Too many requests |
| `fiber_unavailable` | 503 | The Fiber node is down, so no stake can move |
| `fiber_error` | 502 | The Fiber node refused or failed a call |

A wrong tracking token answers `404`, the same as a missing application, so nobody can probe which ids exist.

## Endpoints

### Health

`GET /health` → `{ ok, fiber: { connected, nodeId, network: "testnet" | "mainnet" }, version }`

### Employer accounts

| Method and path | Body | Returns |
| --- | --- | --- |
| `GET /auth/csrf` | | `{ csrfToken }` |
| `POST /auth/signup` | `{ name, email, password, company }` | `201` `{ employer }` and starts a session |
| `POST /auth/login` | `{ email, password }` | `{ employer }` and starts a session |
| `POST /auth/logout` | | `204`, ends the session |
| `GET /auth/me` | | `{ employer }`, or `{ employer: null }` when signed out |
| `PATCH /employer/me` | `{ name, company }` | `{ employer }` |
| `POST /auth/password` | `{ currentPassword, newPassword }` | `204`; this session stays signed in, every other one is ended. A wrong current password is `400 validation_failed`, never `401`, so the employer isn't signed out |
| `POST /employer/logo` | `{ logo }`, a data URL or `null` to remove it | `{ employer }` |
| `GET /employers/:id/logo` | | the image, public and cached for a year |

`employer` = `{ id, name, email, company, logoUrl }`. Emails are compared in lower case. Passwords are 10 to 200 characters, and a new password must differ from the current one. The email can't be changed yet.

- `/auth/me` answers signed-out visitors with `{ employer: null }`, not an error: every page asks it on load. Routes that need a session answer `401`.
- A wrong password and an unknown email give the same `401`, and take the same time.
- Logging in ends any session the browser already had. Sessions last 7 days.
- Failed log-ins are limited to 5 per email and 20 per IP, per 15 minutes, and sign-ups to 10 per IP per hour. Both answer `429 rate_limited`.

Logos: the app crops the image to 256 × 256 and sends it as a `data:image/png`, `jpeg` or `webp` base64 URL. The server accepts up to 150 kB of image and checks that the bytes really are the type the URL claims (PNG, JPEG or WebP signature), so a script dressed up as an image is refused, and SVG is never accepted. It's served with its own content type, `nosniff` and a no-scripts policy. `logoUrl` is `/api/employers/:id/logo?v=N`: each change bumps `N`, so browsers cache every version for good, and the job list never carries the image itself.

Any `401` other than a wrong password at log in means the session is gone, and the app treats the employer as signed out.

### Jobs

| Method and path | Who | Body | Returns |
| --- | --- | --- | --- |
| `GET /jobs` | anyone | | `{ jobs }`, open jobs only, newest first |
| `GET /jobs/:jobId` | anyone | | `{ job }`, open or closed |
| `GET /employer/jobs` | employer | | `{ jobs }`, their own, open and closed |
| `POST /jobs` | employer | `{ title, company, description, location, field, type, workplace, stake, reviewWindowHours, contactRequired }` | `{ job }` |
| `PATCH /jobs/:jobId` | owner | the same body as `POST /jobs` | `{ job }` |
| `POST /jobs/:jobId/close` | owner | | `{ job, refunded }`, where `refunded` = held stakes returned. Open invoices are cancelled too |

`job` = `{ id, title, company, description, location, field, type, workplace, stake, reviewWindowHours, contactRequired, status, responseRate, applications, termsLocked, createdAt, logoUrl }`, where `logoUrl` is the posting employer's logo or `null`.

- `field` is one of `engineering`, `design`, `product`, `community`, `marketing`, `writing`, `operations`.
- `type` is `full_time`, `part_time`, `contract` or `internship`. `workplace` is `remote`, `hybrid` or `onsite`.
- `contactRequired` is `email`, `telegram` or `both`: which contact detail the employer needs. The other one is optional for the applicant.
- `stake` = `{ amount, currency }`.
- `status` is `open` or `closed`.
- `applications` counts only applications whose stake was paid.
- `termsLocked` is `true` while the stake, review window and contact rule can't change (see below).
- `responseRate` is the share of finished applications the employer answered before the window ran out, from 0 to 1, or `null` before any finished.

Editing (`PATCH`) is for open jobs only. Once anyone has paid to apply, or holds an unexpired invoice, the stake, review window and contact rule are locked, because applicants agreed to them; changing them answers `409 invalid_state`. Text, field, type and workplace can always change.

Every applicant gets the terms they saw when they applied:

- The application stores the job's stake and review window when it's created. When its payment lands, the deadline is that stored window from the moment of payment, whatever the job says by then.
- Closing a job refunds held stakes and cancels open invoices, which become `abandoned`.
- A payment that still lands for a closed job, or for an invoice already marked `abandoned`, is cancelled at once and the stake goes back. It never becomes `held`.

Closing a job cancels every held stake on it, which refunds them, and stops new applications.

### Applications (applicant side)

| Method and path | Auth | Body | Returns |
| --- | --- | --- | --- |
| `POST /jobs/:jobId/applications` | none | `{ name, email, telegram, cvUrl, note }` | `{ application, invoice, trackingToken }` |
| `GET /applications/:id` | `X-Tracking-Token` | | `{ application }` |
| `POST /applications/:id/withdraw` | `X-Tracking-Token` | | `{ application }` |

Applying creates the application as `awaiting_stake` and a Fiber hold invoice for the job's stake: `invoice` = `{ invoice, paymentHash, expiresAt }`. Invoices last 30 minutes. An unpaid one then becomes `abandoned`, and the server is the only one to decide that: clients must not conclude it from their own clock. The application only reaches the employer once the invoice is paid and the stake is `held`. Withdrawing is allowed only while it's `held`, and cancels the invoice.

`email` and `telegram` follow the job's `contactRequired`: the required one must be there, the other may be empty. Telegram handles are 5 to 32 letters, numbers or `_`, start with a letter, and are stored with a leading `@`.

`application` = `{ id, jobId, jobTitle, company, name, email, telegram, cvUrl, note, status, stake: { amount, currency, state, paymentHash }, reviewDeadline, decisionReason, createdAt, updatedAt }`.

### Applications (employer side)

| Method and path | Who | Body | Returns |
| --- | --- | --- | --- |
| `GET /jobs/:jobId/applications?status=` | owner | | `{ applications }`, paid ones only, newest first |
| `POST /applications/:id/decision` | owner | `{ decision, reason? }` | `{ application }` |

`decision` is `accept`, `reject` or `spam`. Anything else is `400`. `reason` is optional, up to 500 characters, and shown to the applicant. Deciding is allowed only while the stake is `held`.

### Notifications

| Method and path | Who | Body | Answer |
| --- | --- | --- | --- |
| `GET /employer/notifications` | employer | | `{ unread, notifications }`, the 20 newest first |
| `POST /employer/notifications/read` | employer | | `204`; everything so far counts as seen |
| `POST /jobs/:jobId/reviewed` | owner | | `204`; opening a job's review page counts as seeing its applications |

A notification = `{ applicationId, jobId, jobTitle, name, status, stake, paidAt, unread }`.
- There's one for each application whose stake is held: someone applied and paid. An unpaid invoice never notifies anyone.
- `status` is the application's current status, so the list can say what became of it.
- It's `unread` if it was paid after the employer last opened the list or that job's review page, whichever was later.
- `GET /employer/jobs` gives each job `newApplications`, counted by the same rule. The public job list doesn't have it.

### Transparency

Public, no login. Nothing here identifies an applicant.

`GET /stats` → `{ stakesHeld: { count, amount, currency }, refunded: { count, amount }, settledToCharity: { count, amount }, medianRefundSeconds, charityAddress, updatedAt }`. `charityAddress` is where spam stakes are forwarded, or `null` until it's published. `medianRefundSeconds` is the median of the last 200 refunds, timed from the decision to Fiber confirming the hold was cancelled (each refund records its own time), or `null` before the first. Every amount is summed from the database in shannons, so the figures match it exactly.

`GET /spam-log?page&limit&jobId&since&status&hash` → `{ entries, page, pages, total, jobs }`

| Parameter | Values | Default |
| --- | --- | --- |
| `page` | a whole number from 1; past the end gives the last page | `1` |
| `limit` | 1 to 50 | `20` |
| `jobId` | any job id in the log, open or closed | all jobs |
| `since` | `7d`, `30d` or `all` | `all` |
| `status` | `waiting` (not forwarded yet), `sent` or `all` | `all` |
| `hash` | part of a payment or forwarding hash, any letter case, `0x` optional | none |

- `total` counts every entry that matches the filters, across all pages.
- `jobs` lists every job that appears in the log, for the job filter.
- Entries are newest first.

An entry = `{ id, jobId, jobTitle, company, amount, currency, paymentHash, flaggedAt, forwardTxHash }`. `paymentHash` proves the hold invoice was settled; `forwardTxHash` proves the amount reached the charity address, and is `null` until it's forwarded. Entries carry no application id, name or contact detail.

Spam stakes go to charity in full; ApplyBond keeps none. The server forwards settled amounts to the charity address in on-chain CKB transfers and records the transfer on each entry. A CKB transfer can't be smaller than 61 CKB, so stakes wait until at least that much is due and then go together. `forwardTxHash` is set only once the transfer is committed on chain. The log needs an index on the flagged time, since it only grows.

## Statuses and what happens to the stake

| Application status | Stake state | Fiber call | Happens when |
| --- | --- | --- | --- |
| `awaiting_stake` | `unpaid` | `new_invoice` | Applied, invoice not paid yet |
| `held` | `held` | payment accepted, not settled | Invoice paid; the employer can now see it |
| `accepted` | `refunded` | `cancel_invoice` | Employer accepts |
| `rejected` | `refunded` | `cancel_invoice` | Employer rejects |
| `withdrawn` | `refunded` | `cancel_invoice` | Applicant withdraws |
| `closed` | `refunded` | `cancel_invoice` | Employer closes the job |
| `expired` | `refunded` | `cancel_invoice` | The review window ends with no decision |
| `spam` | `settled` | `settle_invoice`, then a transfer to the charity address | Employer marks it as spam; the amount goes to charity |
| `abandoned` | `unpaid` | invoice expires | The invoice was never paid |

## Validation the server must do

The demo backend is lenient in places. The real server rejects these with `400`:

- **Stake amount:** a decimal string with at most 8 decimal places (1 shannon), above 0 and at most 1,000. No exponents, hex or signs: `0.000000001`, `1e-9` and `0x10` are all refused.
- **Currency:** only currencies the app supports (`CKB` for now).
- **Review window:** 24, 48 or 72 hours.
- **Decision:** exactly `accept`, `reject` or `spam`.
- **Types:** every field has the documented type. A missing or wrong-typed field is a `400` with a message, never a crash.
- **Text limits:** name 80, email 120, CV link 500 (http or https only), note 2,000, job title 120, company and location 80, description 5,000.

The server also limits how often one person can apply. Applying is free until the stake is paid, so without a limit someone could create unpaid invoices endlessly.
