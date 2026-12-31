---
description: "Quote a STON.fi swap from the TON portfolio tracker, or use the TON swap API, and confirm it in your wallet."
---

# Swap tokens

The **Swap tokens** form sits near the top of the page, including before a wallet is connected. A **Swap** control in the header, and a sticky **Swap** button on small screens, scrolls to that form in one tap. The page asks a swap service for a quote, then asks your wallet to confirm a single transaction. The hint on the form says the swap goes through a STON.fi smart contract directly from your wallet and that the tokens come back to that wallet.

The form lists TON, USDT, NOT, DOGS, STON, and TONP. When the page loads, **You pay** is TON and **You receive** is USDT. One-tap chips fill the popular pairs TON→USDT, USDT→TON, STON→TON, and NOT→TON.

When the landing URL has `click_id`, `utm_source=ime`, or `ref=ad`, the page shows a focused hero: **Swap TON tokens in seconds**, a **Connect wallet & swap** button, and the line **Non-custodial • powered by STON.fi • you approve every transaction**. That button opens TON Connect if needed, then fills TON→USDT with amount 10 and scrolls to the swap form. `click_id` is kept in the URL and in local storage under `ime_click_id`.

After a successful swap, the page shows **Share TON Portfolio**, which opens a Telegram share link to `https://tonportfolio.app`.

{% hint style="warning" %}
Swap is sent only when the wallet chain is `-239` (mainnet). On any other chain, including testnet (`-3`), the page shows **Výmena funguje len na TON mainnete.** (swap works only on TON mainnet) and does not call the swap service.
{% endhint %}

## What the page tells you about fees

The hint under the button states two things, as text on the page rather than as a number the page calculates:

- a service fee of 1% (STON.fi referral)
- a network fee of about 0.3 TON, most of which is returned

The live quote line is separate. It shows the fields returned by the swap service: the amount you receive, a minimum, a rate label, a price-impact label, a service-fee label, and a network fee in TON. Those displayed labels are whatever the service sends back.

Before the page will open the wallet, it also checks the quote numbers. The service fee must be 100 basis points (1%), and the referral address must be `UQA_TtrfVDBciAkZFFEeflzRKDnKJIWpWV6Xwf_MoizIhcfq`. If either check fails, the page shows **poplatok služby nesedí, transakcia sa neodoslala** (the service fee does not match, the transaction was not sent) and does not call the wallet.

## Quote

The quote updates after you change either token or the amount, with a short pause of 350 milliseconds. The amount’s comma, if you typed one, is treated as a decimal point.

| What you entered | What the quote line shows |
| --- | --- |
| The same token on both sides | **Vyber dva rôzne tokeny.** (choose two different tokens). |
| An empty amount, or an amount that is not greater than zero | **Zadaj sumu a ukáže sa živý kurz zo STON.fi.** (enter an amount and a live rate from STON.fi will be shown). |
| A pair and a positive amount | **Načítavam kurz…** (loading the rate…), then the quote or an error. |

The request is:

`GET https://preauth-terminal.onrender.com/api/swap/quote`

with the from-token, to-token, and amount. This request does not include the wallet address.

A successful quote is shown as: you receive about `{receiveAmount} {to}` (minimum `{minReceiveAmount}`), then the rate label, the price-impact label, the service-fee label, and the network fee in TON from that response.

If the quote request fails, the line shows **Kurz sa nepodarilo načítať:** (the rate could not be loaded) and the error text. An error body from the service is shown when it includes one.

## Submit

**Vymeniť** (swap) does nothing if no wallet is connected. If the two tokens are the same, or the amount is not greater than zero, the status line shows **Vyber dva rôzne tokeny a zadaj sumu.** (choose two different tokens and enter an amount).

Otherwise the page shows **Pripravujem výmenu…** (preparing the swap…) and sends:

`POST https://preauth-terminal.onrender.com/api/swap/build`

The JSON body contains the from-token, the to-token, the amount, and `userAddress` set to the connected account address.

The page then requires all of the following before it contacts the wallet:

- the response includes a quote
- `serviceFeeBps` is 100
- `referralAddress` is `UQA_TtrfVDBciAkZFFEeflzRKDnKJIWpWV6Xwf_MoizIhcfq`
- `messages` is a list of exactly one message

If the service returns no transaction message, the page shows **STON.fi nevrátil transakciu** (STON.fi did not return a transaction). If the HTTP request fails, it shows the error from the service or the status code.

When the checks pass, the quote line is updated from the build response and the status line shows **Čaká sa na potvrdenie v peňaženke…** (waiting for confirmation in the wallet). The wallet receives the deadline and the single message from that response. You confirm or reject it in the wallet.

## After you answer in the wallet

If the wallet accepts it, the page shows **Swap sent. Tokens usually arrive within a minute.** That sentence is the message on the page, not a deadline the page enforces. The amount field is cleared, and **Share TON Portfolio** appears. If the wallet is still connected, the page reloads the portfolio and recent events after 15 seconds.

If the error text from the wallet contains “reject”, “cancel”, or “declin”, the page shows **Výmena bola zrušená v peňaženke.** (the swap was cancelled in the wallet). Any other failure shows **Výmena sa neuskutočnila:** (the swap did not go through) and the error text.

The swap button stays disabled until that attempt finishes, so a second click is not sent while the first one is still running.
