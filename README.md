# grok-morning-digest

A private morning reader for one person. An assistant posts a short curated digest of X posts each morning, around 8:00 Asia/Manila. You open Today and read why each post matters before the title, the summary, the author, and the link.

This is not a feed, and it does not fetch or embed X. Cloudflare Access sits in front of the workers.dev hostname. The Worker also checks the Access JWT on every page.

## Local dev

```bash
npm install
cp .dev.vars.example .dev.vars
npx wrangler d1 migrations apply morning-digest --local
npm run dev
```

`.dev.vars` sets `DEV_BYPASS_AUTH=1` and a local `INGEST_TOKEN`. That bypass is only for your machine. Do not put it in the deployed Worker.

Seed the sample day:

```bash
curl -sS -D - -o /tmp/digest.json \
  -X POST http://127.0.0.1:8787/api/digests \
  -H "Authorization: Bearer dev-ingest-token" \
  -H "Content-Type: application/json" \
  --data @examples/digest.example.json
```

Then open http://127.0.0.1:8787.

Today, Archive, and Saved are server-rendered HTML with inlined CSS (1 request per load, zero runtime dependencies). Topic filters are links and mark read, save, appearance, e-ink, and images are standard HTML forms that work with JavaScript disabled, enhanced with a tiny inline script for instant zero-reload toggles, hover prefetch, and `j`/`k`/`r`/`s`/`o` keyboard shortcuts.

Dates render in Asia/Manila. E-ink mode is a cookie: black on white, no motion, no thumbnails unless you choose Show images. Dark mode follows the system, and Light / Dark / System override it.

## Tests

```bash
npm test
```

Vitest runs inside the Workers runtime (`@cloudflare/vitest-pool-workers`) against the local D1 migration.

## Deploy

You need a Cloudflare account on the free plan, a workers.dev subdomain, and a Zero Trust team (the free plan, with One-time PIN, is enough). No custom domain.

```bash
export CLOUDFLARE_API_TOKEN=...   # Workers, D1, and Access edit
export CLOUDFLARE_ACCOUNT_ID=...
export ACCESS_EMAIL=you@example.com
bash scripts/deploy.sh
```

The script is idempotent. It will:

1. Stop before deploying if the account has no Zero Trust team or no workers.dev subdomain.
2. Create the D1 database `morning-digest` if it is missing, and write the id into `wrangler.toml`.
3. Apply remote migrations and deploy to workers.dev. UI routes fail closed until Access is configured.
4. Create or update a self-hosted Access application for the workers.dev hostname with an Allow policy for `ACCESS_EMAIL`.
5. Create or update a second application that bypasses Access (decision `bypass`, include everyone) for `/api/digests` and `/api/health`.
6. Write `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` into `wrangler.toml` and redeploy.
7. Print the worker URL.

It never prints the API token, and it does not set `INGEST_TOKEN`. After it finishes:

```bash
npx wrangler secret put INGEST_TOKEN
```

Give that value to the assistant. Re-running the script does not clear the secret.

`scripts/deploy.sh` rewrites `database_id`, `ACCESS_TEAM_DOMAIN`, and `ACCESS_AUD` in `wrangler.toml`. Those are account-specific. Leave `DEV_BYPASS_AUTH` unset in production. If either Access var is empty, every page returns 403.

The token needs permission to read the Zero Trust organization, write Access apps and policies, write Workers scripts, and write D1.

## How Access works

Two layers:

- Cloudflare Access, on the workers.dev hostname, asks for a login. Only `ACCESS_EMAIL` is allowed. `/api/digests` and `/api/health` are a separate Access application with a bypass policy, so the assistant and the health check are not sent through login.
- The Worker checks `Cf-Access-Jwt-Assertion` on every other route. It verifies RS256 against `https://<team>.cloudflareaccess.com/cdn-cgi/access/certs` and requires the audience to match `ACCESS_AUD`. API routes skip that check. Ingest has its own bearer token.

`DEV_BYPASS_AUTH=1` skips the JWT check. Anything else, including an unset variable, does not.

## Ingest API

`GET /api/health` needs no auth.

```json
{ "ok": true }
```

`POST /api/digests` requires `Authorization: Bearer <INGEST_TOKEN>`. The Worker compares the token to the secret in constant time. If `INGEST_TOKEN` is unset, every ingest call is 401.

Posting a new Manila date returns **201**. Posting that date again replaces the day's items and returns **200**. Read and saved state is kept for items whose URL did not change. The body is:

```json
{ "id": 1, "item_count": 3 }
```

A bad body returns **400**:

```json
{ "error": "invalid_digest", "issues": [] }
```

`issues` is the list from zod. A missing or wrong token returns **401**:

```json
{ "error": "unauthorized" }
```

```bash
curl -sS -D - -o /tmp/digest.json \
  -X POST https://<worker>.<account>.workers.dev/api/digests \
  -H "Authorization: Bearer $INGEST_TOKEN" \
  -H "Content-Type: application/json" \
  --data @examples/digest.example.json
```

## Schema

The machine-readable schema is [`schema/digest.schema.json`](schema/digest.schema.json), generated from the zod schema in `src/schema.ts`. `npm test` fails if the two drift. A sample day is [`examples/digest.example.json`](examples/digest.example.json).

Zod also rejects a few things the JSON schema does not express: a `date` that is not a real calendar day, a `summary` that is not 1–3 sentences, and duplicate item URLs in one digest.

### Digest

| Field | Required | Notes |
| --- | --- | --- |
| `date` | yes | `YYYY-MM-DD`. The Manila day this digest belongs to. |
| `generated_at` | no | ISO 8601 datetime with `Z` or a numeric offset. |
| `items` | yes | 1 to 10 posts. |
| `also_notable` | no | A string, or an array of 1–20 strings. Shown under the posts. |
| `short_day` | no | Boolean. The page says "Short day" when true. |
| `note` | no | A note for the whole day. |

Unknown fields are rejected.

### Item

| Field | Required | Notes |
| --- | --- | --- |
| `title` | yes | 1–200 characters. |
| `url` | yes | `https://x.com/<handle>/status/<id>` or the same on `twitter.com`. `www` is allowed. An optional query string is allowed. |
| `author` | yes | Handle, 1–15 characters, no `@`. Letters, digits, underscore. |
| `summary` | yes | 1–3 sentences, up to 1000 characters. |
| `why_it_matters` | yes | One line, up to 280 characters. This is the first thing on the card. |
| `topic` | yes | `ai-coding-agents`, `typescript-fullstack`, `linux-hardware`, `hoyoverse-anime`, or `other`. |
| `caveats` | no | Array of 1–3 of `unconfirmed`, `tiny-post`, `non-english`. Rendered as text badges: Unconfirmed, Tiny post, Non-English. |
| `caveat_note` | no | Free-text caveat, shown next to the badges. |
| `engagement` | no | Object with optional non-negative integers `likes`, `reposts`, `replies`, `views`. |
| `media_thumbnail_url` | no | `https` URL. Hidden unless you turn images on. |

## Rotate the ingest token

```bash
npx wrangler secret put INGEST_TOKEN
```

Wrangler stores it as a secret. The next request must use the new value. The old value stops working immediately. You do not need to redeploy. Do not put the token in `wrangler.toml`, `.dev.vars` that you commit, or the deploy script.
