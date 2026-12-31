---
description: "What the TON portfolio tracker asks you for, what it stores, and which services it calls."
---

# Security and privacy

The page is a non-custodial front end in the sense the screen itself describes: a transfer or a swap is confirmed in your wallet, and the send form says the app only proposes the transaction. This page does not ask for, and does not store, a seed phrase or a private key.

{% hint style="danger" %}
The page has no seed-phrase field and no private-key field. Do not type a seed phrase into this page or into any page that asks for one. A request for your seed phrase is not part of connecting, sending, or swapping here.
{% endhint %}

## What stays in the wallet

Connecting uses the TON Connect button. Sending and swapping call TON Connect `sendTransaction` and wait for the wallet. The page never puts a secret key into the transaction. The send message contains only the recipient address and the amount in nanotons. The swap message is the single message returned by the swap service after the fee checks on [Swap tokens](swap-tokens.md).

Disconnect (**Odpojiť**) clears the connected view on the page. It does not broadcast a transaction.

The page writes the selected currency into browser local storage under the key `tc_currency`, and the language under `tc_lang`. When the landing URL includes `click_id`, the page also stores that value under `ime_click_id` and keeps it on the URL. After the first successful TON Connect connection for a wallet, it also writes `ime_new_user_sent_<address>` so the iMe Ads `new_user` conversion is not sent again for that address. A profile session token, when sign-in succeeds, is kept in session storage under `tc_profile_session`. It does not write a seed phrase or a private key. Restoring a previous connection is done by the TON Connect library when the page loads (`connectionRestored`). The page does not document or copy that library’s own storage.

The Users API key and Images API key stay on the profile Worker. The browser never receives them.

## Where the address is sent

The introduction on the site says data comes from public tonapi.io and that the address does not go anywhere else. The requests in the script are wider than that sentence once you use swap.

| Action | Request | Is the account address included? |
| --- | --- | --- |
| Portfolio and TON price | `https://tonapi.io/v2` or, on testnet, `https://testnet.tonapi.io/v2` | Yes. The address is part of the account, jetton, and events URLs. |
| Swap quote | `GET https://preauth-terminal.onrender.com/api/swap/quote` | No. The query sends the two tokens and the amount. |
| Swap build | `POST https://preauth-terminal.onrender.com/api/swap/build` | Yes. The JSON body includes `userAddress`. |
| Profile sign-in | `POST https://api.tonportfolio.app/app/session` | Yes. The body includes the wallet address and `ton_proof`. |
| Profile read and update | `GET` / `PATCH https://api.tonportfolio.app/app/profile` | The session token identifies the wallet. |
| Avatar upload | `POST https://api.tonportfolio.app/app/avatar` | The session token identifies the wallet. The image bytes are sent to the Worker. |
| Address link | `https://tonviewer.com/{address}` | Only if you open the address link. It opens in a new tab. |
| Copy address | Browser clipboard | Only if you press **Kopírovať adresu**. |

tonapi.io is a public API. The page can only display account data that those endpoints return for the connected address. The on-page introduction says that what can be read is what is already public on the blockchain.

The swap build call sends the connected address to `preauth-terminal.onrender.com`. That host is not tonapi.io.

## Other resources the page loads

These load when you open the page, before a wallet is connected:

- `@tonconnect/ui` 5.0.4 from `https://unpkg.com/@tonconnect/ui@5.0.4/dist/tonconnect-ui.min.js`
- Fonts from `https://fonts.googleapis.com` and `https://fonts.gstatic.com` (Space Grotesk and IBM Plex Mono)
- The iMe Ads pixel from `https://ad.api.imem.me/static/pixel-v2.min.js`. It reads `click_id` from the landing URL and keeps it in a first-party cookie for 30 days. The conversion call `imeads('new_user')` sends no wallet address or other personal data.
- The manifest, `tonconnect-manifest.json`, from the same site as the page

The manifest contains the app name, the site URL, and the icon URL. It contains no keys.

Jetton images and the TON logo are loaded from the image addresses in the API response and from `https://ton.org/download/ton_symbol.png`. If an image fails to load, the page hides that image.

## What this page cannot tell you

The page does not show an independent check that the wallet app, tonapi.io, unpkg, or the swap host handled data only as described above. The fee check before a swap is the check in [Swap tokens](swap-tokens.md): 100 basis points and the referral address built into the page. The page does not offer insurance, a guaranteed rate, or a guaranteed arrival time. The “usually within a minute” line is the success text after a swap is accepted by the wallet.
