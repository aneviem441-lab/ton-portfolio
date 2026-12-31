# TON Portfolio

Live app: https://tonportfolio.app/

A non-custodial TON Connect web app. Connect a wallet to see TON and jetton balances in EUR, USD, CZK or RUB (with 24h change), recent transactions, send TON, send USDt gasless from a W5 wallet, and swap via STON.fi. After login the page can keep a wallet profile with a display name and avatar.

The app never sees your keys or passwords. It cannot create or return funds. Every send, gasless USDt signature, and swap must be confirmed in your wallet. Swaps include a 1% service fee (STON.fi referral), shown in the quote before you sign. Gasless USDt shows the network fee in USDt and a 0.25 USDt service fee to Wallet Jožo before you sign.

Operator notes for the optional W5 relayer: [GASLESS.sk.md](GASLESS.sk.md).

## Profile Worker

The static site never calls the Users API or Images API write endpoints and never embeds those API keys. The Worker in `worker/` serves `/app/*` on `https://api.tonportfolio.app`. It verifies TON Connect `ton_proof`, then calls `https://users-api.timworks.workers.dev` and `https://images-api.timworks.workers.dev` with Worker secrets.

Required secrets: `USERS_API_KEY`, `IMAGES_API_KEY`, `SESSION_SECRET`.

```bash
cd worker
npm install
npx wrangler secret put USERS_API_KEY
npx wrangler secret put IMAGES_API_KEY
npx wrangler secret put SESSION_SECRET
npx wrangler deploy
```

Deploy from the Cloudflare account that owns `tonportfolio.app`. Details: [docs/profile.md](docs/profile.md).

Docs: https://dh-auto.gitbook.io/dh-auto-docs/
