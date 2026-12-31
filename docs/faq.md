---
description: "Fixes for connection, balance, payment, and swap messages on the TON portfolio tracker."
---

# FAQ

Answers below match the checks and messages in the page. The labels you see are Slovak.

## The page never leaves “waiting for connection”

**Čaká sa na pripojenie** stays up until TON Connect reports a wallet. The portfolio, send form, and swap form are hidden in that state.

Open the site over HTTP or HTTPS, not as a local `file://` file. The note on the page says `file://` does not work and that the manifest has to be on a public HTTPS address. The script loads `tonconnect-manifest.json` from the same address as the page.

If you approved a connection in this browser before, the page waits for TON Connect to restore it and then switches to **Pripojené**.

## Balance loading failed

**Zostatok sa nepodarilo načítať:** means the account, jetton, or rates request to tonapi.io did not succeed. The text after the colon is the error. A non-OK HTTP response is reported as `API` plus the status code.

Mainnet and any chain other than `-3` use `https://tonapi.io/v2`. Testnet (`-3`) uses `https://testnet.tonapi.io/v2`. Press **Obnoviť zostatok** to try again. The button is disabled only while a load is already running.

## A token has an em dash instead of a value

The value is **—** when tonapi.io did not return a price for that jetton in the selected currency. The token can still appear in **Aktíva** with an amount. It adds 0 to **Hodnota portfólia**, so the total can leave that token out.

The note on the page says prices are indicative, come from exchange data through tonapi.io, and can be inaccurate for small jettons.

## I hold a token that is not listed

Jetton rows with a computed amount of zero are omitted. The list is not a full history of tokens the account has ever held.

Only eight recent events are requested, and only the first action of each event is shown. See [View balances](balances.md).

## The 24-hour figure is only about TON

The **za 24 h** text is the TON `diff_24h` value from the rates response, for the selected currency. It is omitted when that value is missing or empty. Jetton rows do not show a 24-hour change. The page does not present this number as a yield.

## I changed currency and the amounts changed

**Mena** can be EUR, USD, CZK, or RUB. The portfolio is requested again in that currency. The choice is remembered in this browser only (`tc_currency`). Another browser, or a cleared storage, starts on EUR again.

Numbers are formatted with the Slovak locale even when the currency is USD, CZK, or RUB.

## The balance did not move right after I sent TON

On success the page says the balance updates in a few tens of seconds. It also reloads the portfolio 8 seconds later if the wallet is still connected. Use **Obnoviť zostatok** to load it again before that. A failed send shows **Transakcia sa neuskutočnila:** and does not clear the amount.

## The recipient says the payment had no memo

The send transaction has no comment field. The form tells you to use the wallet app when the destination requires a memo, such as an exchange deposit address, because this page cannot attach one.

## Send rejected the amount

**Zadaj platnú sumu (napr. 1.5).** appears when the amount is empty, zero, negative, not a plain decimal, or has more than 9 digits after the decimal point. Use a dot, not a comma, on the send form. A comma is accepted only in the swap amount.

**Zadaj adresu príjemcu.** appears when the recipient field is empty. The page does not run a further address-format check before asking the wallet.

## Swap says it only works on mainnet

**Výmena funguje len na TON mainnete.** appears when the connected chain is not `-239`. Testnet can still load balances from `testnet.tonapi.io`, but the swap button will not build a transaction there.

## The swap stopped before the wallet opened

**poplatok služby nesedí, transakcia sa neodoslala** means the build response did not have a service fee of 100 basis points (1%) or did not have the referral address expected by the page. Nothing was sent to the wallet.

**STON.fi nevrátil transakciu** means the response did not contain exactly one message.

**Kurz sa nepodarilo načítať:** means the quote request failed. The quote request talks to `https://preauth-terminal.onrender.com/api/swap/quote`.

**Vyber dva rôzne tokeny.** means both sides are the same token. The only tokens in the lists are TON, USDT, NOT, DOGS, and STON.

## I rejected the swap in the wallet

If the error text contains “reject”, “cancel”, or “declin”, the page shows **Výmena bola zrušená v peňaženke.** Other failures show **Výmena sa neuskutočnila:** and the error text.

The success text **Tokeny prídu zvyčajne do minúty** is shown after the wallet accepts the transaction. The page reloads balances 15 seconds later. It does not wait until the tokens arrive.

## History failed but balances are visible

History is a separate request. **História sa nepodarila načítať:** refers to `GET /accounts/{address}/events?limit=8` only. Refresh tries both again.

## Copy address seemed to do nothing

**Kopírovať adresu** writes the connected address with the browser clipboard API and, on success, shows **Adresa skopírovaná.** The click handler does not show a message when the browser blocks clipboard access. The address is also the link in the connection panel.

## The profile panel says the service is unavailable

**Profile service is unavailable. Balances and transfers still work.** means `https://api.tonportfolio.app/app/*` did not answer. You can still refresh the balance, send TON, and swap. Connect the wallet again after the Worker is reachable.

## A site asked me for my seed phrase

This page does not. Connecting, sending, and swapping are confirmed in the wallet through TON Connect. See [Security and privacy](security.md).
