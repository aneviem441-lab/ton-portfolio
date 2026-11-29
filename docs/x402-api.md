---
description: "TON swap API and x402 API reference: pay-per-call TON jetton risk check. Market data only, not financial advice."
---

# x402 / TON Swap API

The TON Swap Agent API is a pay-per-call x402 API for a TON jetton risk check. It is published at [https://preauth-terminal.onrender.com](https://preauth-terminal.onrender.com). The OpenAPI document is [https://preauth-terminal.onrender.com/openapi.json](https://preauth-terminal.onrender.com/openapi.json). The same service also quotes and builds the STON.fi swaps used by the [TON Portfolio](https://aneviem441-lab.github.io/ton-portfolio/) page, which is documented on [Swap tokens](swap-tokens.md).

The OpenAPI description states: “Pay-per-call TON jetton risk check. Market data only, not financial advice.” This page does not give investment advice.

This GitBook space uses the OpenAPI specification `dh-auto-api`, imported from that URL.

## Catalogue (free)

`GET /api/x402/v1` is the free catalogue of the API.

{% openapi spec="dh-auto-api" path="/api/x402/v1" method="get" %}
dh-auto-api
{% endopenapi %}

## Risk check (paid)

`GET /api/x402/v1/risk` is the paid risk check. The `token` query parameter is required (a TON jetton address). The OpenAPI `x-payment-info` lists a price of $0.020000 USDC on Base.

A request without a payment returns HTTP 402 and a `PAYMENT-REQUIRED` header. After payment, the described response is market data such as STON.fi flags, pool liquidity, and a TonAPI holder count. It is market data only, not financial advice.

{% openapi spec="dh-auto-api" path="/api/x402/v1/risk" method="get" %}
dh-auto-api
{% endopenapi %}
