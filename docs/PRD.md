# SplitChain — MVP Product Requirements Document (PRD)

**Target Timeline:** ~9 Days (Solana & CoinGecko Hackathon MVP)  
**Status:** Draft for Approval  
**Network:** Solana Mainnet-Beta (required for real CoinGecko Solana DEX liquidity data and Jupiter ExactOut swaps; test with small amounts like $0.50–$1.00 USDC)

---

## 1. Project Overview & MVP Goal

**SplitChain** is a lightweight web app for splitting group bills on Solana with a **"Pay in Any Token"** experience.

When friends split a dinner, trip, or shared expense, one person (the **Host**) usually wants to receive a stable value (**USDC**), while friends may hold different Solana tokens (**SOL, JUP, BONK, WIF, PYTH**, etc.). SplitChain removes manual token swapping and exchange-rate math:

1. The **Host** enters the bill in a local fiat currency (**MYR, USD, EUR, or SGD**), splits it among friends, and gets a shareable link and QR code.
2. Each **Friend** opens the link, connects their Solana wallet, and immediately sees which tokens in their wallet have **enough value and enough DEX liquidity** to cover their share.
3. The **Friend** pays in **one wallet transaction**:
   - If they pay with **USDC**, SplitChain executes a **direct SPL USDC transfer** to the Host.
   - If they pay with **any other liquid Solana token**, SplitChain uses **Jupiter Swap (`ExactOut` mode + `destinationTokenAccount`)** to swap their token and deliver the **exact USDC amount** directly into the Host's wallet.
4. No custom Rust/Anchor smart contracts are needed.

### MVP Goal
Deliver a clean, reliable, end-to-end demo where a Host creates a fiat-denominated group bill and Friends settle their exact share in USDC using any liquid Solana token in one transaction, backed by live **CoinGecko Analyst API** pricing and liquidity checks.

---

## 2. Strict Scope (9-Day Hackathon)

To keep the codebase simple, secure, and finishable in 9 days, we will enforce strict MVP boundaries.

### IN Scope (Build This)
- **Host Bill Creation:** Enter bill title, Host Solana wallet address (via connected wallet or pasted valid public key), local fiat currency (`MYR`, `USD`, `EUR`, `SGD`), total amount, and friend list (equal split or simple custom split).
- **Live Fiat-to-USDC Conversion:** Server-side conversion using CoinGecko Analyst API at bill creation time so the exact USDC share is locked per participant.
- **Shareable Bill Link & QR Code:** Unique public page (`/bill/[id]`) with copyable link and QR code (`qrcode.react`).
- **Live Bill Payment Tracker:** Simple status list showing who has paid (`PENDING` vs `PAID`), token used, and a Solscan link to the verified transaction.
- **Friend Wallet Connection:** Standard Solana Wallet Adapter supporting Phantom, Solflare, and Wallet Standard wallets.
- **Wallet Token Scanner & Liquidity Check:** Read Friend's SOL and SPL token balances, fetch live prices and Solana DEX pool liquidity via backend **CoinGecko Analyst API**, and clearly flag which tokens are **Eligible** vs **Low Liquidity / Insufficient Balance**.
- **One-Transaction Payment:**
  - Direct SPL Token transfer when paying in USDC.
  - Jupiter Swap API (`swapMode=ExactOut` + `destinationTokenAccount`) when paying in any other liquid Solana token.
- **Server-Side Payment Verification:** Next.js API verifies the confirmed on-chain Solana transaction before marking a participant as `PAID`.
- **CoinGecko Attribution:** Clear, visible **"Data by CoinGecko"** attribution in the UI.

### OUT of Scope (Do NOT Build for MVP)
- No user accounts, login, passwords, OAuth, or email/SMS auth.
- No custom Rust / Anchor smart contracts or custodial escrow wallets.
- No complex admin dashboard, analytics portal, or user profiles.
- No receipt scanning / OCR or itemized line-by-line tax/tip calculators.
- No partial payments, refunds, recurring bills, or multi-host settlements.
- No off-ramp to bank accounts or fiat payment gateways (Stripe/FPX).
- No native mobile app (mobile browser responsiveness is enough).
- No push notifications, emails, or Telegram/WhatsApp bots.

---

## 3. Simple User Flows

### Flow 1: Host Creates a Bill & Tracks Payments
1. Host opens the SplitChain home page (`/`).
2. Host enters (or connects wallet to auto-fill) their **Solana Wallet Address** to receive USDC.
   - *Backend check:* SplitChain checks whether the Host's **USDC Associated Token Account (ATA)** already exists on-chain. If not, the UI displays a clear notice (since Jupiter `destinationTokenAccount` requires an initialized USDC ATA, or the first direct transfer/setup creates it).
3. Host enters:
   - Bill title (e.g., `"Nasi Lemak Dinner"`)
   - Currency (`MYR`, `USD`, `EUR`, or `SGD`) and Total Amount (e.g., `120.00 MYR`)
   - Participants (names/labels) and split mode (**Equal Split** by default, or **Custom Amounts** that sum to the total).
4. App shows the live equivalent in **USDC** (fetched from backend CoinGecko API) alongside `"Data by CoinGecko"`.
5. Host clicks **Create Split Bill**.
6. Backend saves the `Bill` and `Participant` records in PostgreSQL and redirects Host to `/bill/[id]`.
7. Host shares the **Payment Link** or **QR Code** with friends and refreshes/views the live status table as friends pay (`PENDING` -> `PAID` with Solscan transaction links).

### Flow 2: Friend Opens Link, Connects Wallet, Picks a Liquid Token & Pays
1. Friend opens `/bill/[id]` (via link or QR scan).
2. Friend sees the bill summary (title, Host wallet short address, total, and list of participants with their share in fiat + exact USDC).
3. Friend selects their unpaid name from the participant list and connects their Solana wallet (Phantom, Solflare, etc.).
4. App scans the Friend's wallet balances (native SOL + SPL tokens) and sends the mint addresses + balances to the Next.js backend (`/api/tokens/eligibility`).
5. Backend calls **CoinGecko Analyst API** (onchain Solana token prices + DEX pool liquidity) and returns an eligibility list:
   - **Eligible (Liquid & Enough Balance):** Sufficient USD value (including small slippage buffer) AND meets minimum Solana DEX pool liquidity threshold (e.g., `>= $10,000` pool reserve in USD, or native USDC).
   - **Not Eligible (Disabled with clear reason):** Insufficient balance, low/no DEX liquidity, or unpriced dust token.
6. Friend picks an eligible token:
   - **Path A — Friend selects USDC:** App builds a standard SPL USDC transfer transaction straight to the Host's USDC ATA (creating the Host ATA idempotently if needed).
   - **Path B — Friend selects another liquid token (e.g., SOL, JUP, BONK):**
     1. Backend requests a **Jupiter Swap API v1 `ExactOut`** quote where `outputMint = USDC` and `amount = exact participant USDC share (atomic 6-decimal units)`.
     2. UI displays the exact estimated input token cost, max input with slippage (e.g., `0.5%`–`1%`), and confirms `"Host receives exactly X.XX USDC"`.
     3. Friend clicks **Pay Now**. Backend requests the serialized swap transaction from Jupiter with `destinationTokenAccount = Host's USDC ATA` and `wrapAndUnwrapSol = true`.
     4. Friend signs and sends the single transaction in their wallet.
7. Once confirmed on Solana, the frontend sends the `txSignature` to the backend (`/api/bills/[id]/payments/verify`).
8. Backend verifies the transaction on-chain via Solana RPC (confirmed, no error, unused signature, and Host's USDC ATA balance increased by at least the required USDC share), writes the `Payment` record, marks the participant `PAID`, and updates the UI with a confirmation + Solscan link.

---

## 4. Tech Stack

| Layer | Technology | Notes |
| --- | --- | --- |
| **Frontend & Backend** | Next.js (App Router), TypeScript, Tailwind CSS | Unified full-stack repo (`src/app/`), Server Components + Route Handlers |
| **Validation** | `zod` | Strict runtime validation on all API request bodies & query params |
| **UI & QR** | `lucide-react`, `qrcode.react` | Clean icons and client-side shareable QR codes |
| **Database** | Prisma ORM (`v6`) + PostgreSQL | Compatible with Supabase, Neon, or local PostgreSQL |
| **Solana SDK** | `@solana/web3.js` (`v1.99.x`), `@solana/spl-token` | Compatible with Wallet Adapter & SPL ATA helpers |
| **Wallet Connection** | `@solana/wallet-adapter-base`, `-react`, `-react-ui`, `-wallets` | Phantom, Solflare, and standard browser wallets |
| **Token Swap Engine** | Jupiter Swap API v1 (`ExactOut` + `destinationTokenAccount`) | Swaps friend's token directly into Host's USDC ATA in 1 tx |
| **Market & Liquidity Data** | CoinGecko Analyst API (`pro-api.coingecko.com/api/v3`) | Server-side only: fiat exchange rates, Solana onchain prices, DEX pool liquidity |

---

## 5. Simple Database Schema (PostgreSQL + Prisma)

Only **3 essential tables** are needed (`Bill`, `Participant`, `Payment`) to keep the schema minimal, normalized, and tamper-resistant.

### `Bill`
Stores the bill details, locked fiat-to-USDC rate, and Host receiving address.

| Field | Type | Description |
| --- | --- | --- |
| `id` | `String @id @default(cuid())` | Short unique ID used in `/bill/[id]` |
| `title` | `String` | Bill name (e.g., `"Team Lunch"`) |
| `hostName` | `String?` | Optional display name for the Host |
| `hostWallet` | `String` | Validated Solana base58 public key |
| `hostUsdcAta` | `String` | Derived Host USDC Associated Token Account address |
| `fiatCurrency` | `Enum (MYR, USD, EUR, SGD)` | Local currency entered by Host |
| `totalFiatAmount` | `Decimal(12, 2)` | Total bill amount in local fiat |
| `fiatPerUsdcRate` | `Decimal(18, 8)` | Locked CoinGecko fiat-per-1-USDC rate at bill creation |
| `totalUsdcAtomic` | `BigInt` | Total bill in exact USDC atomic units (`1 USDC = 1_000_000`) |
| `status` | `Enum (OPEN, SETTLED)` | Automatically becomes `SETTLED` once all participants pay |
| `createdAt` | `DateTime @default(now())` | Creation timestamp |
| `updatedAt` | `DateTime @updatedAt` | Last update timestamp |

### `Participant`
Stores each friend's split share within a bill.

| Field | Type | Description |
| --- | --- | --- |
| `id` | `String @id @default(cuid())` | Unique participant row ID |
| `billId` | `String` (FK -> `Bill.id`) | Parent bill (indexed, cascade delete) |
| `name` | `String` | Friend's display name (e.g., `"Aina"`) |
| `shareFiatAmount` | `Decimal(12, 2)` | Friend's share in bill fiat currency |
| `shareUsdcAtomic` | `BigInt` | Exact USDC atomic units required from this friend |
| `status` | `Enum (PENDING, PAID)` | Payment state |
| `createdAt` | `DateTime @default(now())` | Creation timestamp |
| `updatedAt` | `DateTime @updatedAt` | Last update timestamp |

### `Payment`
Stores the verified on-chain settlement receipt (1-to-1 with a paid `Participant`).

| Field | Type | Description |
| --- | --- | --- |
| `id` | `String @id @default(cuid())` | Unique payment ID |
| `billId` | `String` (FK -> `Bill.id`) | Parent bill (indexed) |
| `participantId` | `String @unique` (FK -> `Participant.id`) | Ensures one participant cannot be marked paid twice |
| `payerWallet` | `String` | Friend's Solana wallet address that signed the tx |
| `paidTokenMint` | `String` | Mint address of token spent (SOL wrapped mint or SPL mint) |
| `paidTokenSymbol` | `String` | Token ticker (e.g., `USDC`, `SOL`, `JUP`, `BONK`) |
| `paidTokenAmount` | `String` | Formatted/raw token amount spent by friend |
| `receivedUsdcAtomic` | `BigInt` | Verified on-chain USDC atomic units received by Host ATA |
| `paymentMethod` | `Enum (DIRECT_USDC, JUPITER_EXACT_OUT)` | Direct SPL transfer vs Jupiter swap |
| `txSignature` | `String @unique` | On-chain Solana signature (unique prevents replay attacks) |
| `verifiedAt` | `DateTime @default(now())` | Timestamp when backend RPC verification succeeded |

---

## 6. API Routes Plan (Next.js App Router)

> **Critical Security Rule:** ALL CoinGecko Analyst API requests MUST execute strictly inside Next.js backend Route Handlers (`src/app/api/**`) using `process.env.COINGECKO_API_KEY`. The browser must **never** call CoinGecko directly or receive the API key.

| Route | Method | Purpose | External Services |
| --- | --- | --- | --- |
| `/api/rates` | `GET` | Returns latest USDC exchange rates for `MYR`, `USD`, `EUR`, `SGD` (short server-side cache ~60s to avoid rate limits). | CoinGecko Analyst API (`/simple/price`) |
| `/api/bills` | `POST` | Validates payload with Zod, fetches/locks USDC rate server-side, derives Host USDC ATA, checks Host ATA existence, and inserts `Bill` + `Participant` rows in a transaction. | CoinGecko Analyst API, Solana RPC, PostgreSQL |
| `/api/bills/[id]` | `GET` | Fetches bill details, participant list, Host ATA status, and verified payment receipts for `/bill/[id]`. | PostgreSQL |
| `/api/tokens/eligibility` | `POST` | Accepts friend's wallet token list (`mint`, `uiAmount`, `decimals`) and target `shareUsdcAtomic`. Fetches Solana onchain token prices & DEX pool reserves from CoinGecko Analyst API, computes USD value & liquidity check, and returns sorted eligible/ineligible tokens. | CoinGecko Analyst API (`/onchain/networks/solana/tokens/multi/{addresses}` + top pools) |
| `/api/jupiter/quote` | `POST` | Validates `billId`, `participantId`, `inputMint`, and `slippageBps`. Fetches a Jupiter v1 `ExactOut` quote for the participant's exact `shareUsdcAtomic` (never trusts client-supplied USDC amount). | Jupiter Swap API v1 (`/quote`), PostgreSQL |
| `/api/jupiter/swap` | `POST` | Validates quote + `payerWallet`, confirms Host USDC ATA exists on-chain, and requests a serialized transaction from Jupiter v1 (`/swap`) targeting `destinationTokenAccount = bill.hostUsdcAta`. | Jupiter Swap API v1 (`/swap`), Solana RPC, PostgreSQL |
| `/api/bills/[id]/payments/verify` | `POST` | Verifies a submitted `txSignature` directly against Solana RPC (`confirmed`/`finalized`, `meta.err === null`, unused `txSignature`, Host USDC ATA delta `>= participant.shareUsdcAtomic`), then creates `Payment` and marks `Participant` as `PAID` (and `Bill` as `SETTLED` if all paid) atomically. | Solana RPC, PostgreSQL |

---

## 7. Security & Engineering Guardrails

1. **No Exposed Secrets:** `COINGECKO_API_KEY` and `DATABASE_URL` are server-only environment variables (never prefixed with `NEXT_PUBLIC_`).
2. **Never Trust Client Payment Claims:** Marking a participant as `PAID` requires server-side Solana RPC verification of the Host's USDC ATA token balance delta.
3. **Replay & Double-Pay Protection:** `Payment.txSignature` and `Payment.participantId` both have `@unique` database constraints, preventing one transaction from paying two participants or overwriting an already-paid slot.
4. **Server-Computed Exact Amounts:** Jupiter `ExactOut` target `amount` is always read from the database (`Participant.shareUsdcAtomic`), never trusted from browser requests.
5. **Host USDC ATA Safety:** Jupiter `destinationTokenAccount` requires the Host's USDC ATA to already exist on-chain. SplitChain will check this via RPC and clearly guide the Host (or handle ATA creation cleanly for direct USDC transfers).
6. **Input Validation & Safe Errors:** All API routes validate inputs with `zod` (including strict Solana `PublicKey` checks and positive finite numbers) and return clean JSON errors without exposing stack traces, SQL details, or upstream API keys.
7. **ExactOut Routing Limits:** Because Jupiter `ExactOut` supports specific DEX pools (e.g., Orca Whirlpool, Raydium CLMM/CPMM), if a liquid token has no valid `ExactOut` route, the API returns a clear, user-friendly fallback message asking the friend to pick another eligible token.

---

## 8. Suggested 9-Day MVP Plan

- **Day 1 (Done after approval):** PRD finalized, Next.js + Tailwind + Solana + Prisma base environment ready.
- **Day 2:** Prisma schema (`Bill`, `Participant`, `Payment`), PostgreSQL migration, `src/lib/prisma.ts`, and `src/lib/coingecko.ts` + `/api/rates`.
- **Day 3:** Host Bill Creation API (`POST /api/bills`, `GET /api/bills/[id]`) + Host Create Bill UI (`/`).
- **Day 4:** Shareable Bill Page (`/bill/[id]`) with QR code, copy link, participant list, and Solana Wallet Adapter provider.
- **Day 5:** Friend wallet token scanner + CoinGecko onchain price & DEX pool liquidity check (`/api/tokens/eligibility`) + Token Picker UI.
- **Day 6:** Direct USDC transfer flow + Jupiter Swap API v1 (`ExactOut` + `destinationTokenAccount`) routes (`/api/jupiter/quote`, `/api/jupiter/swap`).
- **Day 7:** Server-side Solana RPC payment verification (`/api/bills/[id]/payments/verify`) + live status updates & Solscan links.
- **Day 8:** End-to-end Mainnet-Beta testing with small amounts (USDC + SOL/SPL swap), edge-case handling, and UI polish + CoinGecko attribution check.
- **Day 9:** Final security check, clean `README.md` with setup steps, deployment (Vercel + Neon/Supabase), and hackathon demo recording.

---

## 9. Hackathon Compliance Checklist

- [ ] **No Real Secrets Committed:** Real `COINGECKO_API_KEY`, `DATABASE_URL`, and private RPC URLs live only in `.env.local` (ignored by Git). Only empty/placeholder keys exist in `.env.example`.
- [ ] **Server-Side CoinGecko Calls Only:** Every CoinGecko Analyst API call runs on Next.js backend routes using `x-cg-pro-api-key` (never exposed to browser network requests).
- [ ] **Visible CoinGecko Attribution:** Display `"Data by CoinGecko"` (with a link to `https://www.coingecko.com`) clearly in the app footer and near live fiat rates / token liquidity badges.
- [ ] **Clear README Setup Steps:** Before submission, update `README.md` with step-by-step local setup (`npm install`, copying `.env.example` to `.env.local`, Prisma DB push/migrate, `npm run dev`), architecture overview, and demo instructions.
- [ ] **Clean Build & Type Safety:** `npm run lint`, `npx tsc --noEmit`, and `npm run build` pass with zero errors.
