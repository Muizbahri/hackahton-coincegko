# SplitChain

> **Split group bills in local fiat. Friends pay with any liquid Solana token — Host receives exact USDC in one transaction.**

Built for the **Solana & CoinGecko Hackathon**, SplitChain removes manual token swapping and FX math from group expenses without requiring custom smart contracts, custodial escrow, or user accounts.

Market rates and Solana DEX pool liquidity are powered by the server-side **CoinGecko Analyst API** ([Data by CoinGecko](https://www.coingecko.com)).

---

## How It Works

### 1. Host Creates a Bill (`/`) & Tracks Payments (`/bill/[id]`)
- Enter a bill title, optional host name, and Host Solana wallet address (connect a wallet or paste a valid Base58 public key).
- Choose local fiat currency (`MYR`, `USD`, `EUR`, or `SGD`), total amount, and friends (**Equal Split** or **Custom Amounts**).
- SplitChain fetches live USDC rates from the backend **CoinGecko Analyst API**, locks each participant's exact USDC share in PostgreSQL, checks whether the Host's USDC Associated Token Account (ATA) exists on-chain, and generates a shareable payment link (`/pay/[billId]`) and QR code.
- Track live payment progress (`UNPAID` -> `PAID`), token spent, and verified Solscan transaction links.

### 2. Friend Connects Wallet, Picks Any Liquid Token & Pays (`/pay/[billId]`)
- Open the shared link or scan the QR code, pick your name, and connect a Solana wallet (Phantom, Solflare, Backpack, or any Wallet Standard wallet).
- SplitChain scans your native **SOL** and **SPL token** balances on Solana RPC and queries **CoinGecko Onchain Solana DEX pool liquidity** server-side:
  - **Eligible:** Sufficient USD balance (accounting for a `1.5%` swap slippage buffer and `0.003 SOL` fee reserve for native SOL) **and** at least `$10,000` in Solana DEX pool liquidity (or native USDC).
  - **Disabled with reason:** Insufficient balance, low/no DEX liquidity, or unpriced dust tokens.
- Pay in **one wallet signature**:
  - **USDC:** Direct SPL USDC `VersionedTransaction` transfer straight to the Host's USDC ATA (automatically initializes the Host ATA if missing).
  - **Any other liquid token (SOL, JUP, BONK, WIF, etc.):** Live **Jupiter Swap API v1 (`swapMode=ExactOut` + `destinationTokenAccount`)** swaps the friend's token and delivers the **exact USDC amount** straight into the Host's USDC ATA.
- Once confirmed on Solana, the backend independently verifies the transaction on-chain via Solana RPC before marking the participant `PAID`.

---

## Architecture & Tech Stack

| Layer | Technology | Role |
| --- | --- | --- |
| **Full-Stack Framework** | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4 | Unified web UI and server-only API Route Handlers |
| **Database** | Prisma ORM (`v6`) + PostgreSQL | 2-table schema (`Bill`, `Participant`) with `Decimal` precision and `@unique txSignature` |
| **Market & DEX Liquidity** | CoinGecko Analyst API (`pro-api.coingecko.com/api/v3`) | Server-side fiat-to-USDC rates (`/simple/price`) & Solana onchain token prices + DEX pool reserves (`/onchain/networks/solana/tokens/multi`) |
| **Solana & Wallets** | `@solana/web3.js` (`v1.99.x`), `@solana/spl-token`, Solana Wallet Adapter | Wallet Standard + Solflare support, SPL USDC ATA derivation/transfers, on-chain payment verification |
| **Swap Engine** | Jupiter Swap API v1 (`ExactOut`) | One-transaction token-to-USDC settlement directly to Host's USDC ATA |
| **Validation & UI** | `zod`, `lucide-react`, `qrcode.react` | Strict API input validation, icons, shareable QR codes |

### Key Pages
- `/` — Host bill creation form with live CoinGecko fiat-to-USDC conversion
- `/bill/[id]` — Host share card (link + QR code), Host USDC ATA warning banner, and live payment tracker
- `/pay/[billId]` — Friend participant selector, wallet token liquidity scanner, live Jupiter `ExactOut` quote preview, and 1-click settlement receipt

### Backend API Routes (`src/app/api/**`)

| Route | Method | Purpose |
| --- | --- | --- |
| `/api/prices` | `GET` | Live USDC exchange rates (`MYR`, `USD`, `EUR`, `SGD`) from CoinGecko Analyst API (45s server cache) |
| `/api/bills` | `POST` | Validates split inputs, locks CoinGecko USDC rate, checks Host USDC ATA, and persists `Bill` + `Participant[]` |
| `/api/bills/[id]` | `GET` | Returns bill details, live Host USDC ATA status, participant statuses, and Solscan receipt URLs (`Cache-Control: no-store`) |
| `/api/wallet-tokens` | `POST` | Scans wallet native SOL + SPL balances, batches CoinGecko onchain prices & DEX pool reserves, and flags eligible tokens |
| `/api/pay/quote` | `POST` | Read-only live Jupiter `ExactOut` / direct USDC quote preview without generating a soon-to-expire blockhash |
| `/api/pay/transaction` | `POST` | Builds a fresh unsigned Solana `VersionedTransaction` (v0) for `DIRECT_USDC` or `JUPITER_SWAP` with `lastValidBlockHeight` |
| `/api/pay/verify` | `POST` | Verifies `txSignature` directly on Solana RPC (confirmed, no error, payer signed, Host USDC ATA delta `>=` share) and marks `PAID` |

For full request/response schemas and error codes, see [`docs/API_CONTRACT.md`](./docs/API_CONTRACT.md) and [`docs/PRD.md`](./docs/PRD.md).

---

## Security & Engineering Guardrails

- **No Exposed Server Secrets:** `COINGECKO_API_KEY`, `DATABASE_URL`, and optional `JUPITER_API_KEY` are strictly server-only environment variables. The browser never calls CoinGecko directly.
- **Zero Client-Trusted Payments:** Marking a participant `PAID` requires server-side Solana RPC verification of the confirmed transaction signature, signer match, and actual Host USDC ATA balance delta.
- **Replay & Double-Pay Protection:** `Participant.txSignature` is `@unique` in PostgreSQL and payment settlement runs inside an atomic Prisma update, preventing signature reuse or double-marking.
- **Server-Computed Exact Amounts:** Direct transfer and Jupiter `ExactOut` output amounts are always derived server-side from the stored `Participant.shareUsdcAmount` atomic units.
- **Strict Validation:** Every API route validates payloads with `zod`, canonical Base58 Solana public keys, and exact 64-byte Base58 Ed25519 transaction signatures.

---

## Local Setup

### Prerequisites
- **Node.js 20+** and **npm**
- **PostgreSQL** (local instance, [Neon](https://neon.tech), or [Supabase](https://supabase.com))
- **CoinGecko Analyst API key** (`pro-api.coingecko.com`)
- **Solana Mainnet-Beta RPC URL** (e.g., Helius, QuickNode, or Alchemy — Mainnet-Beta is required for live CoinGecko Solana DEX liquidity data and Jupiter `ExactOut` routes)

### Step-by-Step Setup

1. **Install dependencies** (also generates Prisma Client via `postinstall`):
   ```bash
   npm install
   ```

2. **Create your environment file:**
   ```bash
   cp .env.example .env.local
   ```
   *(On Windows PowerShell: `Copy-Item .env.example .env.local` — or use `.env` for local Prisma CLI commands.)*

3. **Fill in required environment variables:**
   ```env
   # Server-only
   COINGECKO_API_KEY=your_coingecko_analyst_api_key
   DATABASE_URL="postgresql://user:password@localhost:5432/splitchain?schema=public"
   JUPITER_API_URL=https://lite-api.jup.ag/swap/v1
   JUPITER_API_KEY=

   # Public client config
   NEXT_PUBLIC_SOLANA_RPC_URL=https://your-mainnet-rpc-endpoint
   NEXT_PUBLIC_APP_URL=http://localhost:3000
   NEXT_PUBLIC_USE_MOCK=false
   ```
   > **Note for Prisma CLI:** Prisma reads `.env` by default. If you put `DATABASE_URL` in `.env.local`, either mirror `DATABASE_URL` in `.env` or export it before running `npx prisma db push`. Never commit `.env` or `.env.local`.

4. **Push the Prisma schema to PostgreSQL:**
   ```bash
   npx prisma db push
   ```

5. **Run the development server:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) in your browser.

### Optional: Offline UI Mock Mode
To preview the UI without live PostgreSQL, CoinGecko, or Solana RPC credentials, set `NEXT_PUBLIC_USE_MOCK=true` and provide any placeholder `NEXT_PUBLIC_SOLANA_RPC_URL` in `.env.local`.

---

## Verification & Quality Checks

```bash
npx prisma validate
npx tsc --noEmit
npm run lint
npm run build
```

---

## Deployment (Vercel + Hosted PostgreSQL)

1. Provision a PostgreSQL database on **Neon** or **Supabase** and push the schema:
   ```bash
   DATABASE_URL="postgresql://..." npx prisma db push
   ```
2. Import this repository into **Vercel** (Next.js is auto-detected; `postinstall` automatically runs `prisma generate`).
3. Add the production environment variables in Vercel Project Settings:
   - `COINGECKO_API_KEY` *(Server-only)*
   - `DATABASE_URL` *(Server-only)*
   - `JUPITER_API_URL` (`https://lite-api.jup.ag/swap/v1` or `https://api.jup.ag/swap/v1`)
   - `JUPITER_API_KEY` *(Optional, Server-only)*
   - `NEXT_PUBLIC_SOLANA_RPC_URL` *(Required at build & runtime; restrict allowed browser origins in your RPC provider dashboard if using a keyed endpoint)*
   - `NEXT_PUBLIC_APP_URL` *(Your deployed HTTPS URL, e.g., `https://splitchain.vercel.app`, so share links and QR codes resolve to production)*
   - `NEXT_PUBLIC_USE_MOCK=false`
4. Deploy and verify `/` loads live CoinGecko rates and `/api/bills` persists to your hosted PostgreSQL instance.

---

## Mainnet-Beta Demo Walkthrough

Because real CoinGecko Solana DEX pools and Jupiter `ExactOut` swaps operate on **Solana Mainnet-Beta**, test live demos with small amounts (e.g., **$0.50–$1.00 USD / 2–4 MYR**):

1. **Host:** Visit `/`, paste or connect the Host Solana wallet (preferably one with an existing USDC ATA so friends can swap any token), create a `$1.00 USD` bill split between 2 friends, and open the generated `/bill/[id]` page.
2. **Friend (Direct USDC):** Open `/pay/[billId]` with a second wallet holding USDC, pick a name, select **USDC**, approve the 1-tx direct transfer, and verify the status flips to `PAID` with a Solscan link.
3. **Friend (Any Liquid Token -> USDC):** Pick the second friend, select **SOL** (or another liquid SPL token like `JUP`/`BONK`), inspect the live Jupiter `ExactOut` quote confirming `"Host receives exactly X.XX USDC"`, approve the single swap transaction, and verify the Host receives exact USDC and the bill reaches **100% paid**.

---

## Attribution

Fiat exchange rates, Solana token prices, and DEX pool liquidity metrics are powered by **[CoinGecko](https://www.coingecko.com)**.
