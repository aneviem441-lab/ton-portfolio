---
description: "Wallet profile and avatar on TON Portfolio: TON Connect ton_proof, display name, currency, language, and image upload."
---

# Profile and avatar

After a wallet is connected, the page can keep a profile for that wallet: a display name, the preferred currency, the language, and an avatar. The profile is optional. If the profile service is down, balances, send, gasless USDt, and swap still work.

The page never holds the Users API key or the Images API key. The browser talks only to `https://api.tonportfolio.app/app/*`. That Worker checks a TON Connect `ton_proof`, then calls the Users API and the Images API on the server.

## Sign in

1. Before the TON Connect modal opens, the page asks `GET /app/payload` for a short-lived payload.
2. The wallet signs `ton_proof` for that payload.
3. The page sends the proof to `POST /app/session`.
4. The Worker checks the signature, the domain, and the timestamp, then returns a short-lived session token.

The accepted proof domains are `tonportfolio.app` and the GitHub Pages backup host `aneviem441-lab.github.io`. A restored TON Connect session does not include a fresh proof. The page reuses a session token stored in this browser tab when it is still valid. Otherwise the profile panel asks you to connect again.

## What you can edit

The **Profile** panel is shown while a wallet is connected.

| Control | What it does |
| --- | --- |
| Display name | Saved on the Users API for this wallet. |
| Currency | EUR, USD, CZK, or RUB. The same value as **Currency** at the top of the page. |
| Language | English, Slovak, or Russian, matching the language switcher. |
| Upload avatar | JPEG, PNG, WebP, GIF, or AVIF, at most 10 MB. |
| Remove avatar | Deletes the stored image. |

The avatar is shown from `https://images.tonportfolio.app/images/<key>?w=128&h=128&fit=cover&format=webp`.

## App endpoints

| Method | Path | Auth |
| --- | --- | --- |
| GET | `/app/health` | none |
| GET | `/app/payload` | none |
| POST | `/app/session` | `ton_proof` body |
| GET | `/app/profile` | session Bearer token |
| PATCH | `/app/profile` | session Bearer token |
| POST | `/app/avatar` | session Bearer token |
| DELETE | `/app/avatar` | session Bearer token |

CORS allows `https://tonportfolio.app` and `https://aneviem441-lab.github.io`.

## Operator setup

The Worker lives in `worker/`. Do not put API keys in `index.html` or in git.

Required Worker secrets:

- `USERS_API_KEY` — key for `https://users-api.timworks.workers.dev`
- `IMAGES_API_KEY` — key for `https://images-api.timworks.workers.dev`
- `SESSION_SECRET` — random string used to sign payloads and session tokens

```bash
cd worker
npm install
npx wrangler secret put USERS_API_KEY
npx wrangler secret put IMAGES_API_KEY
npx wrangler secret put SESSION_SECRET
npx wrangler deploy
```

Deploy from the Cloudflare account that owns the `tonportfolio.app` zone, so the route `api.tonportfolio.app/app/*` can be attached. The Worker calls the `workers.dev` origins directly, so zone mTLS on the public hostnames does not apply to those server-side calls.

The Users API stores `email` and `name`. The Worker maps a wallet to a stable email and keeps the profile fields in `name`.
