# SplitChain — API JSON Contract (Frontend ⇄ Backend)

Source of truth for shapes: `src/lib/types.ts`. Frontend talks to the backend ONLY through `src/lib/api.ts`.
Set `NEXT_PUBLIC_USE_MOCK=true` to run frontend on in-browser mock data (no backend needed).

Route paths follow PRD section 6. Muiz's task-list names map as:

| Task list | PRD route (used) |
| --- | --- |
| `GET /api/prices` | `GET /api/rates` |
| `POST /api/wallet-tokens` | `POST /api/tokens/eligibility` |
| `POST /api/pay/transaction` | `POST /api/jupiter/quote` + `POST /api/jupiter/swap` (+ direct USDC built client-side) |
| `POST /api/pay/verify` | `POST /api/bills/[id]/payments/verify` |

Amounts: USDC atomic values are **strings** in JSON (BigInt is not JSON-safe). 1 USDC = `"1000000"`.
Errors: `{ "error": "human readable message" }` with a non-2xx status.

## GET /api/rates
```json
{ "usdcPer": { "MYR": 4.45, "USD": 1.0, "EUR": 0.92, "SGD": 1.34 }, "fetchedAt": "2026-12-06T04:00:00Z" }
```
`usdcPer[X]` = how many units of fiat X equal 1 USDC.

## POST /api/bills
Request:
```json
{ "title": "Nasi Lemak Dinner", "hostName": "Azrul", "hostWallet": "<base58>", "fiatCurrency": "MYR",
  "totalFiatAmount": 120, "participants": [ { "name": "Aina", "shareFiatAmount": 40 } ] }
```
Response `201`: `{ "id": "<billId>" }`

## GET /api/bills/[id]
```json
{ "id": "...", "title": "...", "hostName": "Azrul|null", "hostWallet": "...", "hostUsdcAta": "...", "hostAtaExists": true,
  "fiatCurrency": "MYR", "totalFiatAmount": "120.00", "fiatPerUsdcRate": "4.45", "totalUsdcAtomic": "26966292",
  "status": "OPEN|SETTLED", "createdAt": "ISO",
  "participants": [ { "id": "...", "name": "Aina", "shareFiatAmount": "40.00", "shareUsdcAtomic": "8988764",
    "status": "PENDING|PAID",
    "payment": { "txSignature": "...", "paidTokenSymbol": "SOL", "paidTokenAmount": "0.05", "payerWallet": "...", "verifiedAt": "ISO" } | null } ] }
```

## POST /api/tokens/eligibility
Request: `{ "billId", "participantId", "tokens": [ { "mint", "symbol?", "uiAmount", "decimals" } ] }`
Response:
```json
{ "tokens": [ { "mint": "...", "symbol": "SOL", "name": "Solana", "logoUrl": null, "uiAmount": 1.2, "decimals": 9,
  "priceUsd": 150.2, "valueUsd": 180.2, "liquidityUsd": 2500000,
  "eligible": true, "reason": null } ] }
```
`reason` (when `eligible=false`): `"LOW_LIQUIDITY" | "INSUFFICIENT_BALANCE" | "NO_PRICE"`.

## POST /api/jupiter/quote
Request: `{ "billId", "participantId", "inputMint", "slippageBps": 100 }`
Response: `{ "inputMint", "inAmount": "<atomic str>", "inAmountUi": 0.05, "maxInAmount": "<atomic str>", "outUsdcAtomic": "8988764", "slippageBps": 100 }`
Never sends the USDC amount from the browser; backend reads it from DB.

## POST /api/jupiter/swap
Request: `{ "billId", "participantId", "inputMint", "payerWallet", "slippageBps": 100 }`
Response: `{ "swapTransaction": "<base64 VersionedTransaction>" }`

## Direct USDC (payer holds USDC)
Frontend builds the SPL transfer (idempotent create host ATA + transferChecked) itself using `@solana/spl-token`; amount comes from `participant.shareUsdcAtomic`.

## POST /api/bills/[id]/payments/verify
Request: `{ "participantId", "txSignature", "payerWallet", "paidTokenMint", "paidTokenSymbol", "paidTokenAmount", "paymentMethod": "DIRECT_USDC|JUPITER_EXACT_OUT" }`
Response: `{ "participant": { ...Participant with payment } , "billStatus": "OPEN|SETTLED" }`
