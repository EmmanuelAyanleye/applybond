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
| `src/fiber.ts` | What the API needs from a Fiber node; the real client comes with the integration work |
| `src/routes/` | One file per area of the API |

Every request to `/api` passes through, in order:
1. security headers, `Cache-Control: no-store`, and CORS headers for our own site
2. rate limits (all requests, then writes), so preflights count too
3. the origin check, which answers preflights and refuses writes from other sites
4. a JSON-only check on writes
5. a 64 kB body limit
6. the route
7. the error handler

## Database

SQLite through `node:sqlite`, in WAL mode with foreign keys on. Migrations live in `src/db/migrations` as `NNN_name.sql`. They run in order at start-up, each in a transaction. A merged migration is never edited: changes go in a new file.

Amounts are stored as whole shannons (1 CKB = 100,000,000) and times as milliseconds since 1970, so sums and comparisons are exact. The API turns them into decimal strings and ISO dates. The schema also refuses impossible data on its own: a stake held without a review deadline, a rejected application whose stake wasn't refunded, a currency other than CKB. Tables are `STRICT`, so a fraction of a shannon or a time stored as text is refused too. The spam log is guarded by triggers: an entry can't be deleted or edited, and its transfer hash is set once and then stays, so a bug in the app can't rewrite the public record.

The schema is built so that no secret is stored as it is. B2 and B4 fill these in:
- passwords are stored as argon2id hashes
- session cookies and tracking tokens as SHA-256 hashes
- hold-invoice secrets encrypted with a server key

## Deploying (notes for S1)

The web app calls `/api` on its own domain, so the host has to forward `/api/*` to this server (a Vercel or Netlify rewrite). That keeps the session cookie first-party. Safari and others block cross-site cookies, so a separate API domain would break logging in.
