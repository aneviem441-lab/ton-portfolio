---
description: "Connect a TON wallet to the TON portfolio tracker with TON Connect."
---

# Connect a wallet

The page connects a wallet with TON Connect UI version 2, using the script `@tonconnect/ui` 5.0.4 loaded from unpkg. The button uses the dark theme and English. No custom wallet list is configured, so the button uses the wallet list built into that library.

The manifest URL is `tonconnect-manifest.json` resolved against the page address. On the published site that is `https://aneviem441-lab.github.io/ton-portfolio/tonconnect-manifest.json`.

## Connect

{% stepper %}
{% step %}
## Open the page over HTTP or HTTPS

Open [https://aneviem441-lab.github.io/ton-portfolio/](https://aneviem441-lab.github.io/ton-portfolio/).

Until a wallet is connected, the status line reads **Čaká sa na pripojenie** (waiting for connection). The portfolio, assets, transactions, send form, and swap form stay hidden.
{% endstep %}

{% step %}
## Use the TON Connect button

The button is drawn in the **TON Connect** area under the status line. Choose a wallet from the list the button shows and approve the connection in that wallet.

The page does not ask you to type a seed phrase or a private key. Approval happens in the wallet.
{% endstep %}

{% step %}
## Read the connection panel

When the wallet connects, the status line changes to **Pripojené** (connected). The **Pripojenie** (connection) panel shows:

| Label on the page | What it shows |
| --- | --- |
| Peňaženka (wallet) | The wallet app name and app version reported by the wallet. |
| Adresa (address) | The connected account address. The address is a link to `https://tonviewer.com/` followed by that address, and it opens in a new tab. |
| Sieť (network) | `mainnet` when the wallet chain is `-239`, `testnet` when it is `-3`, otherwise the chain value as reported. |
| Platforma (platform) | The platform string reported by the wallet. |

The send form (**Odoslať TON**) and the swap form (**Vymeniť tokeny**) are shown at the same time. Balance loading starts immediately. See [View balances](balances.md). After a successful `ton_proof`, the **Profile** panel can load. See [Profile and avatar](profile.md).
{% endstep %}
{% endstepper %}

If you connected this page in the same browser before, the page waits for TON Connect to restore that session and then shows the same connected state. The page does not show a separate control for restoring a session.

## Actions while connected

| Button | Slovak label | What it does |
| --- | --- | --- |
| Refresh balance | Obnoviť zostatok | Loads the portfolio and recent events again. |
| Copy address | Kopírovať adresu | Writes the connected account address to the clipboard, then shows **Adresa skopírovaná.** (address copied). |
| Disconnect | Odpojiť | Disconnects TON Connect. The status returns to **Čaká sa na pripojenie**, and the portfolio, assets, transactions, send form, swap form, and action buttons are hidden. |

{% hint style="info" %}
Copy uses the browser clipboard API and does not show its own error if the browser refuses clipboard access. The address written is the account address the wallet reported to the page.
{% endhint %}
