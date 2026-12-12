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

`employer` = `{ id, name, email, company }`. Emails are compared in lower case. Passwords are 10 to 200 characters.

- `/auth/me` answers signed-out visitors with `{ employer: null }`, not an error: every page asks it on load. Routes that need a session answer `401`.
- A wrong password and an unknown email give the same `401`, and take the same time.
- Logging in ends any session the browser already had. Sessions last 7 days.
- Failed log-ins are limited to 5 per email and 20 per IP, per 15 minutes, and sign-ups to 10 per IP per hour. Both answer `429 rate_limited`.

### Jobs

| Method and path | Who | Body | Returns |
| --- | --- | --- | --- |
| `GET /jobs` | anyone | | `{ jobs }`, open jobs only, newest first |
| `GET /jobs/:jobId` | anyone | | `{ job }`, open or closed |
| `GET /employer/jobs` | employer | | `{ jobs }`, their own, open and closed |
| `POST /jobs` | employer | `{ title, company, description, location, field, type, workplace, stake, reviewWindowHours, contactRequired }` | `{ job }` |
| `POST /jobs/:jobId/close` | owner | | `{ job, refunded }`, where `refunded` = stakes returned |

`job` = `{ id, title, company, description, location, field, type, workplace, stake, reviewWindowHours, contactRequired, status, responseRate, applications, createdAt }`.

- `field` is one of `engineering`, `design`, `product`, `community`, `marketing`, `writing`, `operations`.
- `type` is `full_time`, `part_time`, `contract` or `internship`. `workplace` is `remote`, `hybrid` or `onsite`.
- `contactRequired` is `email`, `telegram` or `both`: which contact detail the employer needs. The other one is optional for the applicant.
- `stake` = `{ amount, currency }`.
- `status` is `open` or `closed`.
- `applications` counts only applications whose stake was paid.
- `responseRate` is the share of finished applications the employer answered before the window ran out, from 0 to 1, or `null` before any finished.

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

### Transparency

| Method and path | Returns |
| --- | --- |
| `GET /stats` | `{ stakesHeld: { count, amount, currency }, refunded: { count, amount }, settledToCharity: { count, amount }, medianRefundSeconds, updatedAt }` |
| `GET /spam-log` | `{ entries }`, newest first |

A spam-log entry = `{ id, jobId, applicationId, amount, currency, paymentHash, flaggedAt, forwardedToCharity }`.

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
| `spam` | `settled` | `settle_invoice` | Employer marks it as spam; the amount goes to charity |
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
