# Superteam Earn Submission Guide — MultiHopper Build & Route Challenge

Listing: `https://earn.superteam.fun/listing/multihopper-build-and-route-challenge-up-to-dollar50000-revenue-share-1`

## 1. Critical Official Eligibility & Rule Checklist

Before submitting on Superteam Earn, verify every official requirement:

- [ ] **MultiHopper Developer Account & API Keys**
  - Devnet testing key (`mh_test_...`): `https://devnet.multihopper.com/developer/dashboard`
  - Production mainnet key (`mh_live_...`): `https://multihopper.com/developer/dashboard`
  - Complete MultiHopper Partner Onboarding and obtain your **registered integration identifier** and revenue-share configuration.
- [ ] **Rewards Wallet Rent-Exempt Prerequisite (Prevents `MH_091`)**
  - Registered rewards wallet (`B8e3K3ShizxzYCzQxFuPdg35P19p5dQ6NLaiJw1hw5Ep` or chosen payout wallet) MUST hold at least `getMinimumBalanceForRentExemption(0)` lamports (currently ~`329,600` lamports / `0.00033 SOL` on mainnet; verify live in HopDesk → *Revenue & Qualification* tab) **before the first production v1 `/prepare`**.
  - On devnet, fund free via `solana airdrop 1 <wallet> --url devnet`.
- [ ] **Community Requirements**
  - Join MultiHopper Builder Community on Telegram: `https://t.me/multihopperbuilderportal`
  - Follow MultiHopper on X: `https://x.com/Multihopper`
  - **Confirm measurement window dates in Telegram** (Superteam Earn API shows `deadline: 2027-01-11T21:59:59.000Z`, while `business.multihopper.com/build-and-route/` notes older Nov 2026 campaign text being reconciled).
- [ ] **$100,000 Qualifying Mainnet Production Volume Requirement**
  - Official rules mandate **at least $100,000 USD in verified mainnet production volume** through your MultiHopper-integrated product to qualify for the prize pool ($5,000 guaranteed base scaling up to $50,000, split 60%/25%/15% or proportional to top-3 volume).
  - Devnet volume, failed/refunded/free transfers, and circular/self-wash transfers are strictly excluded.
  - Note: **0.25% ongoing integration revenue share** is uncapped, paid atomically on-chain per transfer, and does **not** depend on winning the prize pool.

## 2. Step-by-Step Deployment ($0 Cost)

1. Create a public GitHub repo under `newgodev` (e.g. `https://github.com/newgodev/hopdesk-multihopper`) and push `E:\workspace\superteam-multihopper`.
2. Deploy on Vercel Hobby (`$0`) and configure environment variables from `.env.example`.
3. Mint a devnet key (`mh_test_...`), run one real devnet end-to-end test transfer via HopDesk, and capture Solscan links.
4. Complete production onboarding at `https://multihopper.com/developer/dashboard`, configure `MULTIHOPPER_MAINNET_API_KEY`, and verify your rewards wallet clears the rent-exempt check inside HopDesk.
5. Record a 90-second screen demo showing:
   - Batch CSV DAO Payroll import (Multi-Send) + 2D SVG topology & timing schedule
   - Side-by-side v2 One-Payment vs v1 Custom Route (Hop Library + Templates) fee & 0.25% revenue breakdown
   - Live wallet execution + Compliance Audit Receipt JSON export
   - Revenue & Qualification dashboard (`/api/v1/usage` + live Solana RPC rewards-wallet preflight) + HMAC Webhook test

## 3. Ready-to-Use Superteam Earn Submission Copy

- **Product Name**: HopDesk — Compliant Multi-Hop Solana Treasury, Private Payroll & Custom Route Console
- **Problem Statement**: DAOs, crypto payroll teams, OTC desks, and launch operators on Solana need discreet multi-recipient distributions without exposing full treasury graphs or touching non-compliant mixers. Integrating MultiHopper's v1 multi-transaction bundles, hop-library rules (`MH_018`), multi-destination rent checks (`MH_017`), and v2 one-payment flows manually is error-prone for finance teams.
- **MultiHopper Integration**: Full end-to-end integration of **both Solana v1 (`/api/v1/transfers/estimate`, `/transfers`, `/prepare`, `/confirm-broadcast`, `/hop-library`, `/route-templates`, `/usage`) and Solana v2 One-Payment (`/api/v2/solana/transfers` with up to 255 destinations + Revolver fragmented timing)**, plus HMAC-SHA256 webhook verification (`/api/webhooks/multihopper`), ordered resumable bundle signing, TRM compliance audit receipt exports, and live rewards-wallet rent-exempt preflight checks.
- **Required Attachments on Superteam Earn**:
  1. Live Product URL (Vercel URL)
  2. Short Demo Video (Loom / YouTube unlisted)
  3. GitHub Repository URL (`newgodev/hopdesk-multihopper`)
  4. Registered MultiHopper Integration Identifier
  5. Verifiable Mainnet Transaction Hashes & Qualifying-Volume Summary (`/api/v1/usage` export + customer use-case evidence)
