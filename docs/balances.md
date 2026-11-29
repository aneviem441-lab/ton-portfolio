---
description: "How the TON portfolio tracker loads TON and jetton balances, currency values, and recent events."
---

# View balances

After a wallet is connected, the page loads the account from tonapi.io and fills three areas:

- **Hodnota portfólia** (portfolio value), the total and a TON line under it.
- **Aktíva** (assets), one row per listed token.
- **Posledné transakcie** (recent transactions), up to eight events.

While the portfolio request is in progress, the status line shows **Načítavam zostatok…** (loading the balance…) and **Obnoviť zostatok** is disabled. When it finishes, the line shows **Aktualizované** (updated), the local time, and how many assets are listed. The time and amounts use Slovak (`sk-SK`) formatting.

If the portfolio request fails, the line shows **Zostatok sa nepodarilo načítať:** (the balance could not be loaded) and the error text. Recent events are requested even when the portfolio request fails.

## Currency

The **Mena** (currency) selector offers EUR, USD, CZK, and RUB. EUR is used until you pick another currency. The choice is stored in this browser under the local storage key `tc_currency`. A stored value that is not one of those four is ignored and EUR is used instead.

Changing the currency reloads the portfolio when a wallet is connected. The same currency code is sent to tonapi.io. A jetton with no price in that currency is still listed; its value is an em dash.

The sentence at the top of the page mentions euros only. The selector is what actually chooses the currency used for the requests.

## Where the figures come from

The page calls tonapi.io version 2. The host depends on the wallet chain:

| Wallet chain | API host |
| --- | --- |
| `-3` (shown as testnet) | `https://testnet.tonapi.io/v2` |
| `-239` (shown as mainnet), and any other chain value | `https://tonapi.io/v2` |

Three requests run together. `{address}` is the connected account address, and `{currency}` is `eur`, `usd`, `czk`, or `rub`.

- `GET /accounts/{address}` for the TON balance.
- `GET /accounts/{address}/jettons?currencies={currency}` for jetton balances and jetton prices.
- `GET /rates?tokens=ton&currencies={currency}` for the TON price and the TON 24-hour difference.

The page reads a price by matching the currency code against the keys in the price object without regard to letter case.

### TON row

The TON balance in the account response is in nanotons. The page divides that integer by 1,000,000,000 and labels the row **TON** / **Toncoin**. The image is `https://ton.org/download/ton_symbol.png`.

The TON price is the tonapi rate for the selected currency. If that price is missing, the page uses 0. The row value is the TON amount multiplied by that price.

Under the total, the page shows the TON amount, then **kurz** (rate) and the TON price formatted as money. If tonapi also returns a 24-hour difference (`diff_24h`) for that currency, and the value is non-empty, the page appends it as **za 24 h** (over 24 hours). A difference whose text starts with `-` or the Unicode minus sign is marked as down; any other value is marked as up. This is the TON price change figure from tonapi, not a yield on the portfolio. Jettons do not get a 24-hour line.

### Jetton rows

Each jetton balance is divided by 10 to the power of that jetton’s decimals. If the API omits decimals, the page uses 9. A result of zero is skipped, so a jetton you hold with an empty balance is not listed.

The symbol and name come from the jetton metadata. A missing symbol is shown as `?`. The value is the amount multiplied by the jetton price in the selected currency. If that price is missing, the value cell is **—** and that jetton adds nothing to the total.

### Total and sort order

Rows are sorted by value from highest to lowest. A missing value sorts as 0.

The portfolio total is the sum of the row values. A jetton without a price contributes 0, so the total can be lower than a manual sum that still counts that token.

{% hint style="warning" %}
The note on the page says prices are indicative. It says tonapi.io takes rates from exchange data and that prices for small jettons can be inaccurate. The page displays those API prices; it does not compute a market price of its own.
{% endhint %}

The TON balance is converted with an ordinary JavaScript number. A nanotons balance that does not fit in a safe integer can be displayed imprecisely. Jetton amounts are converted the same way.

## Recent transactions

The page requests `GET /accounts/{address}/events?limit=8` from the same tonapi host.

If the list is empty, it shows **Zatiaľ žiadne transakcie.** (no transactions yet). If the request fails, it shows **História sa nepodarila načítať:** (history could not be loaded) and the error text. A history failure does not clear the balances.

Each event uses only its first action. Later actions on the same event are not shown. The time is the event timestamp, shown in the local Slovak date format.

| Action type | How the row is labeled |
| --- | --- |
| Ton transfer | **Odoslané** (sent) when the sender address equals the connected address, otherwise **Prijaté** (received). The amount is nanotons divided by 1,000,000,000, prefixed with `-` or `+`, and followed by `TON`. |
| Jetton transfer | The same sent or received label. The amount uses the jetton decimals (9 if omitted) and the jetton symbol, or `?` if the symbol is missing. |
| Contract deploy | **Nasadenie kontraktu** (contract deployment). No amount. |
| NFT item transfer | **Prevod NFT** (NFT transfer). No amount. |
| Smart contract call | **Volanie kontraktu** (contract call). No amount. |
| Anything else | The action type string from the API, or **Iná udalosť** (other event) when there is no type. |

**Obnoviť zostatok** loads both the portfolio and this event list again.
