---
description: "Prepare a TON transfer in the TON portfolio tracker and confirm it in your wallet."
---

# Send TON

The **Odoslať TON** (send TON) form is shown only while a wallet is connected. It asks for a recipient address and an amount in TON. The page builds one TON Connect transaction and your wallet confirms or rejects it.

The hint under the form says you always confirm the transaction in your wallet, and that this app only proposes it.

{% hint style="warning" %}
The transaction does not include a comment or memo. The hint says that if the destination requires one, for example an exchange deposit address, you should send from the wallet app instead. Otherwise the payment may not be attributed correctly.
{% endhint %}

## Prepare the payment

{% stepper %}
{% step %}
## Enter the recipient

**Adresa príjemcu** (recipient address) is a text field. The placeholder is `EQ... alebo UQ...` (EQ... or UQ...).

The page checks only that the field is not empty. It does not show a separate address-format check. An empty field shows **Zadaj adresu príjemcu.** (enter the recipient address).
{% endstep %}

{% step %}
## Enter the amount in TON

**Suma (TON)** (amount in TON) must be digits with an optional decimal point, such as `1.5`. The page trims spaces.

The amount is converted to nanotons as an integer string: the whole part times 1,000,000,000, plus the fractional part padded to 9 digits. At most 9 digits are accepted after the decimal point. The nanotons value must be greater than zero.

A comma is not accepted as the decimal separator on this form. A negative amount, empty amount, extra decimal places, or a zero amount all show **Zadaj platnú sumu (napr. 1.5).** (enter a valid amount, for example 1.5).
{% endstep %}

{% step %}
## Confirm in the wallet

**Odoslať** (send) is disabled while the page waits. The status line shows **Čaká sa na potvrdenie v peňaženke…** (waiting for confirmation in the wallet).

The transaction sent to the wallet has:

- a deadline of 300 seconds from the moment the page builds it
- one message
- that message’s address set to the recipient you typed
- that message’s amount set to the nanotons string
- no comment, payload, or other field set by the page

Approve or reject it in the wallet. The page has no key and does not sign the transfer itself.
{% endstep %}
{% endstepper %}

## After you answer in the wallet

If the wallet accepts the transaction, the page shows **Transakcia odoslaná. Zostatok sa aktualizuje o pár desiatok sekúnd.** (transaction sent; the balance updates in a few tens of seconds). The amount field is cleared. The page requests the portfolio and recent events again after 8 seconds, if the wallet is still connected.

If the call fails, the page shows **Transakcia sa neuskutočnila:** (the transaction did not go through) and the error text. The amount you typed is left in the field.

```mermaid
sequenceDiagram
  participant Page
  participant Wallet
  Page->>Wallet: sendTransaction with recipient and nanotons
  Note over Page,Wallet: No memo. Deadline is 300 seconds.
  Wallet-->>Page: Accepted or error
```
