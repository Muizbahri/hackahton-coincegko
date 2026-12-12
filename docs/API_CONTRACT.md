# SplitChain — Backend API Contract

This document is the integration reference for all implemented SplitChain MVP backend routes (`src/app/api/**`).

- **Shared types (Backend & Frontend):** `src/types/bill.ts` (`@/types/bill`)
- **Frontend API adapter:** `src/lib/api.ts` (wired directly to all live backend routes below; set `NEXT_PUBLIC_USE_MOCK=true` only for offline frontend-only mock mode)
- **Base URL:** Relative `/api/...` inside Next.js (e.g., `fetch("/api/prices")`).
- **CoinGecko attribution:** All market rates and token liquidity come from the server-side CoinGecko Analyst API. Display a visible **"Data by CoinGecko"** label (linking to `https://www.coingecko.com`) in the UI footer and near price/token liquidity displays.
- **No API keys in frontend:** Never call CoinGecko from browser code or read `COINGECKO_API_KEY` in client components.

---

## Implemented Routes Overview

| Route | Method | Used By |
| --- | --- | --- |
| `/api/prices` | `GET` | `BillForm.tsx` live fiat-to-USDC estimate |
| `/api/bills` | `POST` | `BillForm.tsx` bill creation (stores `Bill` + `Participant[]` in PostgreSQL) |
| `/api/bills/[id]` | `GET` | `BillView.tsx` (`/bill/[id]`) & `PayView.tsx` (`/pay/[billId]`) via `useBill.ts` |
| `/api/wallet-tokens` | `POST` | `PayView.tsx` via `useWalletTokens.ts` (server-side RPC scan + CoinGecko DEX liquidity) |
| `/api/pay/quote` | `POST` | `PayView.tsx` live pre-pay Jupiter `ExactOut` quote preview |
| `/api/pay/transaction` | `POST` | `PayView.tsx` fresh unsigned `VersionedTransaction` (`DIRECT_USDC` or `JUPITER_SWAP`) |
| `/api/pay/verify` | `POST` | `PayView.tsx` on-chain Solana RPC verification + PostgreSQL `PAID` settlement |

---

## Standard Error Format

All endpoints return clean JSON errors with standard HTTP status codes (`400`, `404`, `409`, `429`, `502`, `503`, `504`, `500`):

```json
{
  "error": "Validation failed",
  "code": "VALIDATION_ERROR",
  "details": {
    "hostWallet": ["Must be a valid Solana wallet address"]
  }
}
```

---

## 1. Live Fiat-to-USDC Prices

### `GET /api/prices`

Returns live USDC exchange rates (`fiat units per 1 USDC`) for `MYR`, `USD`, `EUR`, and `SGD` from CoinGecko Analyst API (cached server-side for 45 seconds).

#### Optional Query Parameters
- `currency`: `MYR` | `USD` | `EUR` | `SGD` (case-insensitive)
- `amount`: positive fiat amount to convert into USDC (requires `currency`)

#### Example Request
```http
GET /api/prices?currency=MYR&amount=120
```

#### Success Response (`200 OK`)
```json
{
  "baseToken": "USDC",
  "rates": {
    "MYR": 4.45,
    "USD": 1,
    "EUR": 0.92,
    "SGD": 1.34
  },
  "currency": "MYR",
  "rate": 4.45,
  "fiatAmount": 120,
  "usdcAmount": 26.966292,
  "usdcAtomic": "26966292",
  "timestamp": "2026-12-06T04:30:00.000Z",
  "source": "coingecko"
}
```

---

## 2. Create a Split Bill

### `POST /api/bills`

Creates a new bill and participant shares using live CoinGecko USDC exchange rates, checks if the Host's USDC Associated Token Account (ATA) exists on Solana, and returns the shareable URL.

#### Request JSON (`EQUAL` Split)
```json
{
  "title": "Nasi Lemak Dinner",
  "hostName": "Azrul",
  "hostWallet": "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg",
  "fiatCurrency": "MYR",
  "totalFiatAmount": 100,
  "splitMode": "EQUAL",
  "participants": [
    { "name": "Ali" },
    { "name": "Aina" },
    { "name": "Wei" }
  ]
}
```
*(Optional `hostName`: trimmed string up to 60 characters; persisted on `Bill.hostName` as `null` when omitted.)*

#### Request JSON (`CUSTOM` Split)
When `splitMode` is `"CUSTOM"`, every participant must include `shareFiatAmount` and all shares must sum exactly to `totalFiatAmount`.

```json
{
  "title": "Team Lunch",
  "hostWallet": "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg",
  "fiatCurrency": "USD",
  "totalFiatAmount": 50,
  "splitMode": "CUSTOM",
  "participants": [
    { "name": "Ali", "shareFiatAmount": 20 },
    { "name": "Aina", "shareFiatAmount": 30 }
  ]
}
```

#### Success Response (`201 Created`)
```json
{
  "bill": {
    "id": "cm4abc123def456",
    "title": "Nasi Lemak Dinner",
    "hostName": "Azrul",
    "hostWallet": "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg",
    "hostUsdcAta": "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
    "hostUsdcAtaExists": true,
    "fiatCurrency": "MYR",
    "totalFiatAmount": 100,
    "totalUsdcAmount": 22.47191,
    "totalUsdcAtomic": "22471910",
    "exchangeRate": 4.45,
    "createdAt": "2026-12-06T04:32:00.000Z",
    "shareUrl": "http://localhost:3000/pay/cm4abc123def456",
    "paidCount": 0,
    "totalParticipants": 3,
    "isFullyPaid": false,
    "participants": [
      {
        "id": "cm4part001",
        "billId": "cm4abc123def456",
        "name": "Ali",
        "shareFiatAmount": 33.34,
        "shareUsdcAmount": 7.490637,
        "shareUsdcAtomic": "7490637",
        "status": "UNPAID",
        "payerWallet": null,
        "paidTokenMint": null,
        "paidTokenSymbol": null,
        "txSignature": null,
        "solscanUrl": null,
        "paidAt": null
      }
    ]
  },
  "shareUrl": "http://localhost:3000/pay/cm4abc123def456",
  "hostUsdcAta": "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
  "hostUsdcAtaExists": true,
  "warning": null
}
```

> **UI Tip:** If `warning` is non-null (for example, `hostUsdcAtaExists: false`), display it as an amber info banner so the Host knows friends paying with non-USDC tokens need the Host's USDC ATA to exist first.

---

## 3. Get Bill Details & Payment Statuses

### `GET /api/bills/[id]`

Fetches the bill, all participants, live Host USDC ATA status, and `solscanUrl` for every paid participant. Responses include `Cache-Control: no-store`.

#### Example Request
```http
GET /api/bills/cm4abc123def456
```

#### Success Response (`200 OK`)
```json
{
  "bill": {
    "id": "cm4abc123def456",
    "title": "Nasi Lemak Dinner",
    "hostName": "Azrul",
    "hostWallet": "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg",
    "hostUsdcAta": "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
    "hostUsdcAtaExists": true,
    "fiatCurrency": "MYR",
    "totalFiatAmount": 100,
    "totalUsdcAmount": 22.47191,
    "totalUsdcAtomic": "22471910",
    "exchangeRate": 4.45,
    "createdAt": "2026-12-06T04:32:00.000Z",
    "shareUrl": "http://localhost:3000/pay/cm4abc123def456",
    "paidCount": 1,
    "totalParticipants": 3,
    "isFullyPaid": false,
    "participants": [
      {
        "id": "cm4part001",
        "billId": "cm4abc123def456",
        "name": "Ali",
        "shareFiatAmount": 33.34,
        "shareUsdcAmount": 7.490637,
        "shareUsdcAtomic": "7490637",
        "status": "PAID",
        "payerWallet": "8x9AbCdEfGhIjKlMnOpQrStUvWxYz1234567890abcd",
        "paidTokenMint": "So11111111111111111111111111111111111111112",
        "paidTokenSymbol": "SOL",
        "txSignature": "5x7Kp...",
        "solscanUrl": "https://solscan.io/tx/5x7Kp...",
        "paidAt": "2026-12-06T04:40:12.000Z"
      }
    ]
  }
}
```

---

## 4. Scan Friend's Wallet Tokens & Liquidity

### `POST /api/wallet-tokens`

Scans a connected Solana wallet's native SOL and SPL token balances, fetches live CoinGecko onchain USD prices and DEX pool liquidity (`totalReserveUsd`), checks whether the balance covers `requiredUsdcAmount` (including a `1.5%` swap slippage buffer for non-USDC tokens and `0.003 SOL` gas reserve for native SOL), and sorts eligible tokens to the top.

#### Request JSON
```json
{
  "walletAddress": "8x9AbCdEfGhIjKlMnOpQrStUvWxYz1234567890abcd",
  "requiredUsdcAmount": 7.490637
}
```

#### Success Response (`200 OK`)
```json
{
  "walletAddress": "8x9AbCdEfGhIjKlMnOpQrStUvWxYz1234567890abcd",
  "requiredUsdcAmount": 7.490637,
  "minLiquidityUsd": 10000,
  "slippageBufferPercent": 1.5,
  "tokens": [
    {
      "mint": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      "symbol": "USDC",
      "name": "USD Coin",
      "logoUri": "https://coin-images.coingecko.com/coins/images/6319/large/usdc.png",
      "decimals": 6,
      "balance": 25.5,
      "rawBalance": "25500000",
      "priceUsd": 1,
      "balanceUsd": 25.5,
      "totalReserveUsd": 450000000,
      "estimatedInputAmount": 7.490637,
      "isUsdc": true,
      "isNativeSol": false,
      "hasEnoughBalance": true,
      "isLiquid": true,
      "isEligible": true,
      "ineligibleReason": null
    },
    {
      "mint": "So11111111111111111111111111111111111111112",
      "symbol": "SOL",
      "name": "Solana",
      "logoUri": "https://coin-images.coingecko.com/coins/images/4128/large/solana.png",
      "decimals": 9,
      "balance": 0.42,
      "rawBalance": "420000000",
      "priceUsd": 195.2,
      "balanceUsd": 81.984,
      "totalReserveUsd": 920000000,
      "estimatedInputAmount": 0.03895,
      "isUsdc": false,
      "isNativeSol": true,
      "hasEnoughBalance": true,
      "isLiquid": true,
      "isEligible": true,
      "ineligibleReason": null
    }
  ],
  "timestamp": "2026-12-06T04:35:00.000Z",
  "source": "coingecko"
}
```

> **UI Tip:** Enable selection for tokens where `token.isEligible === true` and show `token.ineligibleReason` as a muted badge/tooltip for disabled tokens.

---

## 5. Preview Live Payment Quote

### `POST /api/pay/quote`

Read-only quote preview for an unpaid participant share (`DIRECT_USDC` or Jupiter `ExactOut` swap). Call this when a friend selects a token so the UI shows live input cost & validates route/Host ATA availability without minting a soon-to-expire Solana transaction blockhash.

#### Request JSON
```json
{
  "billId": "cm4abc123def456",
  "participantId": "cm4part001",
  "inputTokenMint": "So11111111111111111111111111111111111111112",
  "slippageBps": 50
}
```

#### Success Response (`200 OK`)
```json
{
  "mode": "JUPITER_SWAP",
  "inputTokenMint": "So11111111111111111111111111111111111111112",
  "expectedUsdcAmount": 7.490637,
  "expectedUsdcAtomic": "7490637",
  "estimatedInputAmount": "0.038412",
  "estimatedInputRaw": "38412000",
  "maxInputAmount": "0.038604",
  "maxInputRaw": "38604000",
  "slippageBps": 50,
  "priceImpactPct": "0.001",
  "hostUsdcAta": "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
  "hostUsdcAtaExists": true
}
```

---

## 6. Build Unsigned Payment Transaction

### `POST /api/pay/transaction`

Builds an unsigned Solana **`VersionedTransaction` (v0)** serialized as `transactionBase64`:
- **`DIRECT_USDC`:** Direct SPL USDC transfer to the Host's USDC ATA (automatically adds ATA creation instruction if the Host does not have a USDC ATA yet).
- **`JUPITER_SWAP`:** Jupiter Swap API v1 `ExactOut` swap sending exact USDC directly into the Host's USDC ATA (`destinationTokenAccount`).

#### Request JSON
```json
{
  "billId": "cm4abc123def456",
  "participantId": "cm4part001",
  "payerWallet": "8x9AbCdEfGhIjKlMnOpQrStUvWxYz1234567890abcd",
  "inputTokenMint": "So11111111111111111111111111111111111111112",
  "slippageBps": 50
}
```
*(Optional `slippageBps`: integer `10`–`500`, defaults to `50` = `0.5%`.)*

#### Success Response (`200 OK`)
```json
{
  "transactionBase64": "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA...",
  "mode": "JUPITER_SWAP",
  "expectedUsdcAmount": 7.490637,
  "expectedUsdcAtomic": "7490637",
  "estimatedInputAmount": "0.038412",
  "estimatedInputRaw": "38412000",
  "maxInputAmount": "0.038604",
  "inputTokenMint": "So11111111111111111111111111111111111111112",
  "hostUsdcAta": "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
  "hostAtaCreatedInTx": false,
  "lastValidBlockHeight": 312456789
}
```

#### Common Error Codes
- `409 ALREADY_PAID`: Participant already settled their share.
- `400 HOST_USDC_ATA_MISSING`: Host has no USDC ATA yet (only affects `JUPITER_SWAP`; paying with `DIRECT_USDC` initializes it automatically).
- `400 JUPITER_NO_ROUTE`: Token has no compatible ExactOut pool; prompt friend to select another eligible token.
- `400 INSUFFICIENT_USDC_BALANCE`: Payer does not have enough USDC for `DIRECT_USDC`.
- `400 SELF_PAYMENT_NOT_ALLOWED`: Connected payer wallet matches `hostWallet`.

---

## 7. Verify Confirmed Transaction & Mark Paid

### `POST /api/pay/verify`

Verifies the submitted `txSignature` directly on Solana RPC (`meta.err === null`, signed by `payerWallet`, and Host's USDC ATA received `>= participant.shareUsdcAmount`), then marks the participant `PAID` in PostgreSQL.

#### Request JSON
```json
{
  "billId": "cm4abc123def456",
  "participantId": "cm4part001",
  "txSignature": "5x7Kp2nR9...",
  "payerWallet": "8x9AbCdEfGhIjKlMnOpQrStUvWxYz1234567890abcd",
  "paidTokenMint": "So11111111111111111111111111111111111111112",
  "paidTokenSymbol": "SOL"
}
```

#### Success Response (`200 OK`)
```json
{
  "verified": true,
  "participant": {
    "id": "cm4part001",
    "billId": "cm4abc123def456",
    "name": "Ali",
    "shareFiatAmount": 33.34,
    "shareUsdcAmount": 7.490637,
    "shareUsdcAtomic": "7490637",
    "status": "PAID",
    "payerWallet": "8x9AbCdEfGhIjKlMnOpQrStUvWxYz1234567890abcd",
    "paidTokenMint": "So11111111111111111111111111111111111111112",
    "paidTokenSymbol": "SOL",
    "txSignature": "5x7Kp2nR9...",
    "solscanUrl": "https://solscan.io/tx/5x7Kp2nR9...",
    "paidAt": "2026-12-06T04:40:12.000Z"
  },
  "billFullyPaid": false,
  "solscanUrl": "https://solscan.io/tx/5x7Kp2nR9..."
}
```

#### Common Error Codes
- `404 TX_NOT_FOUND`: Transaction is not indexed on RPC yet (safe to retry after 2 seconds).
- `400 TX_FAILED_ON_CHAIN`: Transaction reverted on Solana.
- `400 PAYER_SIGNATURE_MISMATCH`: `payerWallet` did not sign the transaction.
- `400 INSUFFICIENT_USDC_RECEIVED`: Host's USDC ATA received less than the participant's required USDC share.
- `409 TX_SIGNATURE_REPLAY`: Transaction signature was already used for another payment.

---

## Frontend Signing & Verification Guide (Solana Wallet Adapter)

Both `DIRECT_USDC` and `JUPITER_SWAP` return a **`VersionedTransaction` (v0)** in `transactionBase64`, so the frontend only needs **one** signing flow:

```ts
import { VersionedTransaction } from "@solana/web3.js";
import type { Connection } from "@solana/web3.js";
import type { WalletContextState } from "@solana/wallet-adapter-react";
import type {
  PayTransactionResponse,
  PayVerifyResponse,
  WalletToken,
} from "@/types/bill";

export async function payParticipantShare(params: {
  billId: string;
  participantId: string;
  token: WalletToken;
  wallet: WalletContextState;
  connection: Connection;
}): Promise<PayVerifyResponse> {
  const { billId, participantId, token, wallet, connection } = params;

  if (!wallet.publicKey || !wallet.sendTransaction) {
    throw new Error("Please connect your Solana wallet first.");
  }

  const payerWallet = wallet.publicKey.toBase58();

  // 1. Request unsigned VersionedTransaction from backend
  const txRes = await fetch("/api/pay/transaction", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      billId,
      participantId,
      payerWallet,
      inputTokenMint: token.mint,
    }),
  });

  const txData = (await txRes.json()) as PayTransactionResponse & {
    error?: string;
  };
  if (!txRes.ok) {
    throw new Error(txData.error || "Failed to prepare payment transaction.");
  }

  // 2. Deserialize base64 -> VersionedTransaction (browser-safe, no Node Buffer needed)
  const rawBytes = Uint8Array.from(atob(txData.transactionBase64), (ch) =>
    ch.charCodeAt(0),
  );
  const transaction = VersionedTransaction.deserialize(rawBytes);

  // 3. Prompt user's wallet (Phantom, Solflare, etc.) to sign & send
  const txSignature = await wallet.sendTransaction(transaction, connection);

  // 4. Wait for confirmation on Solana using the transaction's actual blockhash & expiry height
  const txBlockhash = transaction.message.recentBlockhash;
  const confirmationStrategy =
    txBlockhash && typeof txData.lastValidBlockHeight === "number"
      ? {
          signature: txSignature,
          blockhash: txBlockhash,
          lastValidBlockHeight: txData.lastValidBlockHeight,
        }
      : {
          signature: txSignature,
          ...(await connection.getLatestBlockhash("confirmed")),
        };

  const confirmation = await connection.confirmTransaction(
    confirmationStrategy,
    "confirmed",
  );
  if (confirmation.value.err) {
    throw new Error("Transaction failed on Solana.");
  }

  // 5. Ask backend to verify on-chain USDC arrival and mark participant PAID
  const verifyRes = await fetch("/api/pay/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      billId,
      participantId,
      txSignature,
      payerWallet,
      paidTokenMint: token.mint,
      paidTokenSymbol: token.symbol,
    }),
  });

  const verifyData = (await verifyRes.json()) as PayVerifyResponse & {
    error?: string;
  };
  if (!verifyRes.ok) {
    throw new Error(verifyData.error || "Payment verification failed.");
  }

  return verifyData;
}
```
