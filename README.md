# HopDesk — MultiHopper Treasury, Private Payroll & Custom Route Console

**HopDesk** is a production-grade, non-custodial Solana routing console built end-to-end on the **MultiHopper v1 & v2 REST APIs**. Designed specifically for high-volume institutional and DAO workflows — private contributor payroll, OTC settlement, treasury dispersion, and launch unbundling — HopDesk turns MultiHopper's vault-backed Token-2022 routing and on-chain TRM Labs compliance gate into a single operational desk.

## Core Capabilities

1. **Dual-Engine MultiHopper Integration (Solana v1 + v2)**
   - **Solana v2 One-Payment (`/api/v2/solana/transfers`)**: Supports single-recipient or **up to 255 destinations** in one route, optional **Revolver fragmented random-gap delivery** (2–32 fragments), and atomic 1-click Solana wallet funding (combining SPL/Token-2022 transfer + SOL operational/TRM screening fees in a single transaction) or manual funding from any custody platform/exchange.
   - **Solana v1 Programmable & Custom Routes (`/api/v1/transfers/*`)**: Live on-chain fee quotes (`POST /api/v1/transfers/estimate`), ordered resumable bundle execution (`keeperFundingTx → confirm → routeInitTxs → orchestratorInitTx → sessionInitTxs → dispersionInitTxs → final confirm`), up to 20 multi-destination payouts, **Hop Library browser** (`GET /api/v1/hop-library`), and **Saved Route Templates** (`/api/v1/route-templates`).
2. **Pre-Flight Protocol Guards (Zero Wasted Fees)**
   - Client-side `MH_018` / `MH_019` custom route validator (hop bounds, wait limits, sender/recipient/duplicate/reserved program rejection, multi-destination on-curve final hop & `contracts` restriction).
   - Batch CSV Multi-Send parser with Base58 validation, deduplication, exact `BigInt` share summation, and SOL rent-exempt minimum checks (`MH_017` guard).
   - **Rewards Wallet Rent-Exempt Pre-Flight Check** (`GET /api/solana/wallet-check`) verifying live on-chain balance against `getMinimumBalanceForRentExemption(0)` to prevent `MH_091` on atomic 0.25% revenue splits.
3. **Interactive 2D SVG Route Topology & Fee Comparator**
   - Pure-code 2D SVG pipeline showing `Origin → Program Vault / TRM Gate → Sequenced Hops (with timing Gantt bar) → Recipient / Dispersion / Revolver`.
   - Side-by-side comparison of **v2 One-Payment** vs **v1 Programmable Route** fees, refundable rent, TRM screening cost, net recipient payout, and your **0.25% atomic integrator revenue share**.
4. **Compliance Audit Receipts & HMAC-SHA256 Webhooks**
   - Exportable JSON compliance & settlement receipts for treasury reconciliation.
   - Production webhook endpoint (`POST /api/webhooks/multihopper`) verifying `x-multihopper-signature` with `crypto.timingSafeEqual` across all v1 (`transfer.*`) and v2 (`solana_transfer.*`) lifecycle events.
5. **Integrator Revenue & Build & Route Challenge Dashboard**
   - Live `/api/v1/usage` integration telemetry + interactive Build & Route qualification ($100k mainnet production threshold) and prize-pool modeler.

## Architecture & Security

- **Server-Side Key Isolation**: `MULTIHOPPER_MAINNET_API_KEY` and `MULTIHOPPER_DEVNET_API_KEY` remain strictly on the server (never sent to browsers). Optional temporary session keys are held in memory only and forwarded strictly to allowlisted official origins (`https://multihopper.com` and `https://devnet.multihopper.com`) to prevent SSRF.
- **Automatic Idempotency**: Every `POST`, `PATCH`, and `DELETE` call attaches a UUID `Idempotency-Key` header.
- **Non-Custodial**: Private keys never touch the server. End users sign transactions directly via Solana Wallet Standard (Phantom, Solflare, Backpack) or send plain v2 payments from their own custody wallets.

## Quick Start ($0 Local & Vercel Deployment)

### 1. Install & Run Locally

```bash
pnpm install        # or: npm install --legacy-peer-deps
cp .env.example .env.local
# Optional: add your free devnet key from https://devnet.multihopper.com/developer/dashboard
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000). Without an API key configured, HopDesk starts transparently in **Simulation Mode** (using MultiHopper's exact documented on-chain fee schedules) so anyone can inspect routes and pricing immediately; adding a Devnet or Mainnet key activates live API execution.

### 2. Run Full Verification Suite

```bash
pnpm run typecheck  # Strict TypeScript check
pnpm run lint       # Next.js ESLint check
pnpm run test       # Vitest unit + integration tests (pricing, MH_018/019, HMAC, Solana tx order, API routes)
pnpm run build      # Production Next.js build
```

### 3. Deploy Free ($0) to Vercel

1. Push this repository to GitHub.
2. Import the repository in [Vercel](https://vercel.com/new) (Hobby tier = `$0/mo`).
3. Add environment variables in Vercel Project Settings:
   - `MULTIHOPPER_ENV=mainnet` (or `devnet` for staging)
   - `MULTIHOPPER_MAINNET_API_KEY=mh_live_...`
   - `MULTIHOPPER_DEVNET_API_KEY=mh_test_...`
   - `MULTIHOPPER_WEBHOOK_SECRET=whsec_...`
   - `NEXT_PUBLIC_INTEGRATOR_REWARDS_WALLET=<your-solana-rewards-wallet>`
4. Register `https://<your-vercel-domain>/api/webhooks/multihopper` via `POST /api/v1/webhooks`.

## License

MIT
