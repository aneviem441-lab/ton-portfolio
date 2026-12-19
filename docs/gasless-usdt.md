---
description: "Send USDt from a W5 wallet without holding TON, with the network fee and service fee shown before you sign."
---

# Gasless USDt

The **Gasless USDt** form is on the page under **Send, gasless USDt and swap**. It is meant for a W5 wallet (`wallet_v5r1`), for example Tonkeeper W5, that holds USDt and may hold 0 TON.

The page never asks for a seed phrase. You sign in your wallet through TON Connect `signMessage`. The signed message is submitted to TonAPI Gasless, or to an optional custom relayer if `GASLESS_RELAYER_URL` is set.

## Before you sign

After a mainnet wallet is connected, the page:

- reads the account interfaces from tonapi.io and warns you if the wallet is not W5 (for example `wallet_v4r2`)
- loads the live USDt balance
- estimates the live gasless network fee in USDt

The quote shows the recipient, the USDt amount, the network gasless fee, and the service fee of **0.25 USDt** to Wallet Jožo `UQCELV4NjXEKds3t_JO0axEwfi58nq0GpVtfuXKj84qyIx0f`.

## Two signatures on the public TonAPI relay

Public TonAPI Gasless accepts one USDt transfer plus the relay commission. The page therefore asks for two signatures:

1. the transfer to the recipient
2. the 0.25 USDt service fee

Both steps are gasless. If you cancel the second signature, the page says the recipient transfer was sent and the service fee was not confirmed.

A custom relayer in `relayer/` can later batch those transfers. See `GASLESS.sk.md`.
