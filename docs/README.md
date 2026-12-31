---
description: "TON portfolio tracker: connect a TON wallet, view balances, send TON, and quote STON.fi swaps."
---

# Introduction

TON Portfolio is a TON portfolio tracker: one web page for a TON wallet. You connect the wallet with TON Connect. The page then reads that account’s public data, and it can ask the wallet to confirm a TON transfer or a token swap.

[**Launch app**](https://aneviem441-lab.github.io/ton-portfolio/)

The published page is [https://aneviem441-lab.github.io/ton-portfolio/](https://aneviem441-lab.github.io/ton-portfolio/).

The TON Connect manifest served with the page sets:

| Field | Value |
| --- | --- |
| Name | TON Portfolio |
| URL | `https://aneviem441-lab.github.io/ton-portfolio/` |
| Icon | `https://aneviem441-lab.github.io/ton-portfolio/icon-180.png` |

The page loads that manifest from `tonconnect-manifest.json` next to itself. The browser document language is Slovak (`sk`), and the visible labels are Slovak. These pages are English and quote the Slovak labels so you can match them on screen. The TON Connect button is configured in English.

## What the page can do

After a wallet is connected, the page can:

- Show the wallet app name and version, the account address, the network, and the device platform.
- Load the TON balance and non-zero jetton balances, and show a total in EUR, USD, CZK, or RUB. EUR is the default.
- List up to eight recent account events.
- Prepare a TON payment for you to confirm in the wallet. The payment has no comment or memo.
- Prepare a swap between TON, USDT, NOT, DOGS, and STON for you to confirm in the wallet. The page submits that swap only when the quoted service fee is 1% and the referral address matches the one in the page.
- Keep a wallet profile with a display name, preferred currency, language, and avatar. See [Profile and avatar](profile.md).

The opening paragraph on the site says the page loads the TON balance, all jettons, and their current value in euros from public tonapi.io. The currency control can switch the figures to USD, CZK, or RUB, and jettons with a zero amount are left off the list. How those numbers are loaded is on [View balances](balances.md).

## What the page does not do

There is no field for a seed phrase or a private key. The page does not hold a balance of its own. A TON payment or a swap is sent only through TON Connect, and the wallet is what confirms it.

The note at the bottom of the page says prices are indicative: tonapi.io takes rates from exchange data, and prices for small jettons can be inaccurate.

{% hint style="warning" %}
Open the page over HTTP or HTTPS. The note on the page says opening the file through `file://` does not work, because the TON Connect manifest has to be on a public HTTPS address.
{% endhint %}

<table data-view="cards">
  <thead>
    <tr>
      <th></th>
      <th></th>
      <th data-hidden data-card-target data-type="content-ref"></th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><strong>Connect a wallet</strong></td>
      <td>Connect with TON Connect and read the connection details.</td>
      <td><a href="getting-started.md">Connect a wallet</a></td>
    </tr>
    <tr>
      <td><strong>Profile and avatar</strong></td>
      <td>Wallet profile, display name, currency, language, and avatar.</td>
      <td><a href="profile.md">Profile and avatar</a></td>
    </tr>
    <tr>
      <td><strong>View balances</strong></td>
      <td>TON and jetton balances, currency values, and recent events.</td>
      <td><a href="balances.md">View balances</a></td>
    </tr>
    <tr>
      <td><strong>Send TON</strong></td>
      <td>Prepare a TON payment and confirm it in your wallet.</td>
      <td><a href="send-ton.md">Send TON</a></td>
    </tr>
    <tr>
      <td><strong>Swap tokens</strong></td>
      <td>Quote and submit a STON.fi swap from the connected wallet.</td>
      <td><a href="swap-tokens.md">Swap tokens</a></td>
    </tr>
    <tr>
      <td><strong>x402 / TON Swap API</strong></td>
      <td>Pay-per-call TON jetton risk check. Market data only, not financial advice.</td>
      <td><a href="x402-api.md">x402 / TON Swap API</a></td>
    </tr>
  </tbody>
</table>
