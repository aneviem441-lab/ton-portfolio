# Gasless USDt (W5) — návod pre prevádzkovateľa

TON Portfolio vie navrhnúť prevod USDt aj vtedy, keď má používateľ na W5 peňaženke (`wallet_v5r1`, napr. Tonkeeper W5) nulu TON. Používateľ vždy podpisuje vo svojej peňaženke. Táto stránka ani relayer nevidia seed ani súkromný kľúč používateľa.

Živá aplikácia: https://tonportfolio.app/

## Čo uvidí používateľ

1. Pripojí peňaženku cez TON Connect.
2. Otvorí **Gasless USDt**.
3. Stránka cez TonAPI (iba čítanie) overí, či je účet `wallet_v5r1`. Pri v4r2 alebo inom type ukáže vysvetlenie.
4. Načíta živý zostatok USDt a odhad sieťového poplatku v USDt.
5. Pred podpisom ukáže príjemcu, sumu, sieťový gasless poplatok a poplatok služby **0.25 USDt** na peňaženku Jožo `UQA_TtrfVDBciAkZFFEeflzRKDnKJIWpWV6Xwf_MoizIhcfq`.
6. Podpíše v Tonkeeperi cez TON Connect `signMessage` (W5). Podpis sa odošle do TonAPI Gasless, nie ako bežná transakcia platená TON.

Predvolený tok cez verejné TonAPI Gasless v2 zvláda jeden prevod USDt plus províziu relayera. Preto ide prevod príjemcovi a poplatok služby ako dva podpisy za sebou. Oba sú gasless.

## Konštanty v aplikácii

V `index.html`:

- `GASLESS_FEE_WALLET` — peňaženka pre poplatok služby
- `GASLESS_SERVICE_FEE_USDT` — výška poplatku, predvolene `0.25`
- `GASLESS_RELAYER_URL` — prázdne = frontend volá `https://tonapi.io` priamo
- `USDT_MASTER` — `EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs`

Tieto hodnoty môžeš zmeniť bez zásahu do peňaženky používateľa.

## Predvolený režim bez vlastného relayera

Nič nenasadzuj. GitHub Pages publikuje `index.html` a `js/gasless.js`. Prehliadač volá:

- `GET /v2/gasless/config`
- `POST /v2/gasless/estimate/{master_id}`
- `POST /v2/gasless/send`

TonAPI vyžaduje hex BOC pri estimate a pri send zabalenú externú správu. Frontend to skladá v `js/gasless.js`.

Na odoslanie treba peňaženku, ktorá podporuje TON Connect `signMessage` (Wallet V5). Ak `signMessage` chýba, stránka to napíše a transakciu neodošle.

## Voliteľný vlastný relayer

Šablóna je v `relayer/`. Predvolene iba preposiela TonAPI a v suchom behu nič nevysiela.

```bash
cd relayer
cp .env.example .env
# uprav CORS_ORIGIN a prípadne TONAPI_KEY
npm install
npm run build
npm start
```

Relayer počúva na `0.0.0.0:$PORT`. Endpointy:

| Metóda | Cesta | Účel |
| --- | --- | --- |
| GET | `/health` | kontrola behu |
| GET | `/v1/config` | TonAPI config + poplatok služby |
| POST | `/v1/estimate` | odhad prevodu a poplatku služby |
| POST | `/v1/send` | odoslanie podpísaného BOC |

Do `index.html` nastav napríklad:

```js
const GASLESS_RELAYER_URL = 'https://tvoj-relayer.example';
```

`RELAYER_DRY_RUN=1` nechaj zapnuté, kým relayer neskúšaš. Až potom nastav `RELAYER_DRY_RUN=0`.

### Relayer s vlastným TON na plyn

Ak neskôr vyplníš `RELAYER_MNEMONIC`, relayer môže prijať interný W5 podpis a doručiť ho používateľovej peňaženke so priloženým TON. Mnemonic patrí len do prostredia servera, nikdy do gitu. Relayerová peňaženka musí mať TON na plyn. Poplatok služby stále ide na `GASLESS_FEE_WALLET`.

Bez mnemonic ostáva režim TonAPI a žiadna horúca peňaženka netreba.

## Čo sa nikdy necommituje

- seed / mnemonic
- súkromné kľúče
- `TONAPI_KEY`, `TONCENTER_API_KEY`
- súbor `.env`

`.env.example` obsahuje iba prázdne alebo verejné hodnoty.

## Overenie bez mainnet odoslania

```bash
npm install
npm test
npm run typecheck
```

Testy kontrolujú skladanie jetton payloadu, výpočet poplatkov, validáciu adresy a spracovanie estimate. Nevolajú `gasless/send` a neposielajú mainnet transakcie.
