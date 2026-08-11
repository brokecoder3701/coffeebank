# COFFEEBANK 🏦

**The golden airdrop of Solana. Jeets fill the crates, hodlers catch the drops.**

$COFFEEBANK is a Solana tech memecoin with an automatic buy-and-airdrop flywheel: pump.fun creator rewards are auto-claimed each cycle (`CYCLE_MS`), **20% stays in the treasury for operations** (`OPS_RESERVE_PERCENT`), and the remaining **80% market-buys $COFFEE** via Jupiter, which is then **airdropped pro-rata to every holder with at least 200k $COFFEEBANK** (`MIN_HOLDING`). No staking. No claiming. Built on trust.

- Reward token: `REWARD_TOKEN_MINT` — default $COFFEE `J8PSdNP3QewKq2Z1JJJFDMaqF7KcaiJhR7gbr5KZpump`

- **Frontend** — Next.js landing page + live transparency dashboard (deploys on **Vercel**)
- **Backend** — Express + PostgreSQL fee claimer/distributor (deploys on **Railway**)

---

## Features

- 🏦 **Auto-claims** pump.fun creator rewards every distribution cycle (`CYCLE_MS`, default 5 min)
- 🏗️ **Ops reserve** — `OPS_RESERVE_PERCENT` (default 20%) of every claim stays in the treasury
- 🔄 **Auto-buys $COFFEE** with the remaining 80% via Jupiter
- 💰 **Airdrops $COFFEE** proportionally to all holders with ≥ `MIN_HOLDING` (default 200k) $COFFEEBANK
- 🎲 **The Bank's Games** — optional randomized reward events (buybacks, jackpots, lucky draws) on a timer
- 📊 **Full transparency dashboard** with live stats (holders, rounds, per-payment history)
- 🔗 **On-chain verified** — every transaction linkable on Solscan
- ⚙️ **Fully configurable** — set env vars, done

---

## Quick Start (5 minutes)

### Prerequisites

- A token deployed on [pump.fun](https://pump.fun)
- The deployer wallet private key (base58)
- A Solana RPC endpoint ([Helius](https://helius.dev), [Chainstack](https://chainstack.com), or public mainnet)

---

### Step 1: Deploy Backend (Railway)

The backend is an Express + PostgreSQL service that claims fees and distributes SOL.

1. Create a new project on [Railway](https://railway.com)
2. Add a **PostgreSQL** database to the project
3. Connect this repo — set the **root directory** to `backend` (a `railway.toml` is already included)
4. Set environment variables:

| Variable | Description |
|---|---|
| `WALLET_PRIVATE_KEY` | Deployer wallet private key (base58) — **required** |
| `TOKEN_MINT` | Your token's mint address — **required** |
| `DATABASE_URL` | PostgreSQL connection string (Railway injects this automatically) |
| `SOLANA_RPC_URL` | RPC endpoint — **required** |
| `CYCLE_MS` | Distribution cycle in milliseconds (default: `300000` = 5 min; set `90000` for 90s) |
| `MIN_HOLDING` | Minimum $COFFEEBANK balance to qualify for airdrops (default: `500000`) |
| `REWARD_TOKEN_MINT` | Token bought and airdropped each cycle (default: $COFFEE `J8PSdNP3QewKq2Z1JJJFDMaqF7KcaiJhR7gbr5KZpump`) |
| `OPS_RESERVE_PERCENT` | % of every claim kept in the treasury for operations (default: `20`) |
| `PORT` | HTTP port (default: `4000`) |

Railway will run `npm start` which compiles and launches the server.

---

### Step 2: Deploy Frontend (Vercel)

The frontend is the COFFEEBANK landing page + Next.js transparency dashboard.

1. Import this repo on [Vercel](https://vercel.com)
2. Set the **root directory** to `frontend`
3. Set environment variables:

| Variable | Description |
|---|---|
| `NEXT_PUBLIC_API_URL` | Your Railway backend URL — **required** |
| `NEXT_PUBLIC_TOKEN_CA` | Your token mint address — **required** |
| `NEXT_PUBLIC_TOKEN_NAME` | Token display name (default: `$COFFEEBANK`) |
| `NEXT_PUBLIC_TOKEN_DESCRIPTION` | Short description shown on the homepage |
| `NEXT_PUBLIC_TWITTER_URL` | Your X/Twitter profile URL |

4. Deploy

---

### Step 3 (optional): Swap in final artwork

The site ships with generated COFFEEBANK art in `frontend/public/`. To use your own renders, just replace these files (keep the same names):

- `coffeebank-mascot.jpg` — square mascot card image
- `coffeebank-hero-bg.jpg` — wide hero background (16:9)
- `background.jpg` — full-page backdrop behind the hero (16:9)
- `drop-01.jpg`, `drop-02.jpg`, `drop-03.jpg` — THE DROP RUN step images (16:9)
- `footer.jpg` — banner artwork at the bottom of the landing page (16:9)
- `og-image.jpg` — social share card (1200×630)
- `favicon-16x16.png`, `favicon-32x32.png`, `apple-touch-icon.png`, `favicon.ico` — favicons

---

## The Bank's Games — Randomized Reward Events

Optional engine that turns fee revenue into surprise events. When enabled, **a configurable slice of every claim goes into a pot**, and every `DROP_EVENTS_INTERVAL_MS` (default 15 min) the backend rolls a weighted dice and fires **one random event**:

| Event | What happens |
|---|---|
| `buyback_airdrop` | Market-buys $COFFEEBANK with the pot via Jupiter, then airdrops the tokens pro-rata to every qualified holder |
| `lucky_vault` | `DROP_LUCKY_COUNT` (default 20) random holders split the pot in SOL |
| `golden_bat` | **1** random holder takes the entire pot in SOL |
| `small_savers` | The smallest `DROP_SMALL_SAVERS_PERCENT`% (default 30%) of holders split the pot equally |
| `bank_holiday` | Every qualified holder receives an equal flat SOL share |

Enable it on Railway with:

```bash
DROP_EVENTS_ENABLED=true
DROP_EVENTS_INTERVAL_MS=900000   # 15 minutes
DROP_RESERVE_PERCENT=20          # 20% of each claim feeds the pot
DROP_EVENT_WEIGHTS=buyback_airdrop:30,lucky_vault:25,golden_bat:15,small_savers:15,bank_holiday:15
```

All knobs (weights, winner counts, minimums, slippage) live in [`backend/.env.example`](backend/.env.example). Results are recorded in the `drop_events` table and served at `GET /api/drop-events` (includes current pot balance).

Notes:

- Lottery draws are **weighted by balance** by default (bigger bags, better odds) — set `DROP_LUCKY_WEIGHTED=false` for equal odds per wallet.
- `buyback_airdrop` creates missing token accounts for recipients (~0.002 SOL rent each, paid by the treasury wallet) — with many holders this adds up.
- With the events engine off (`DROP_EVENTS_ENABLED=false`, the default), behaviour is identical to the classic template.

---

## Architecture

```
┌─────────────────────────────────┐      ┌──────────────────────────────┐
│         Backend (Railway)        │      │       Frontend (Vercel)       │
│                                 │      │                              │
│  Scheduler (every CYCLE_MS)     │      │  Next.js App Router          │
│    └─ Claimer                   │      │    /           ← landing page │
│        └─ claim pump.fun fees   │      │    /dashboard  ← live stats  │
│    └─ Snapshot                  │◄─────│                              │
│        └─ fetch token holders   │ API  │  Polls /api/* every 30 s    │
│    └─ Distributor               │      │                              │
│        └─ send SOL per holder   │      └──────────────────────────────┘
│                                 │
│  Express REST API               │
│  PostgreSQL database            │
└─────────────────────────────────┘
```

---

## API Endpoints

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/stats` | Aggregate totals (SOL distributed, rounds, holders, …) |
| `GET` | `/api/holders` | Latest holder snapshot with balances and percentages |
| `GET` | `/api/distributions` | Paginated list of distribution rounds (`?page=1&limit=10`) |
| `GET` | `/api/distributions/:id` | Single distribution with all per-holder payments |
| `GET` | `/api/events` | Recent system event log |
| `GET` | `/api/drop-events` | Recent randomized reward events + current pot balance |
| `GET` | `/health` | Health check |

---

## Database Schema

| Table | Description |
|---|---|
| `claim_rounds` | Each fee-claim cycle (tx signature, SOL amount) |
| `snapshots` | Holder snapshots taken at distribution time |
| `snapshot_holders` | Individual balances per snapshot |
| `distributions` | Distribution rounds (links claim round + snapshot) |
| `distribution_payments` | Per-wallet SOL transfer records |
| `events` | System event log |

---

## Switching to a Different Token

1. Update `WALLET_PRIVATE_KEY` and `TOKEN_MINT` on Railway
2. Update `NEXT_PUBLIC_TOKEN_CA` (and other `NEXT_PUBLIC_*` vars) on Vercel
3. Reset the database so old distribution history is cleared:

```bash
DATABASE_URL="postgresql://..." npx tsx backend/scripts/reset-db.ts
```

Railway will restart the backend automatically after env var changes. Vercel will rebuild the frontend.

---

## Local Development

```bash
# Backend
cd backend
cp .env.example .env   # fill in your values
npm install
npm run dev            # ts-node watch on port 4000

# Frontend (separate terminal)
cd frontend
cp .env.example .env.local   # fill in your values
pnpm install
pnpm dev               # Next.js on port 3000
```

---

## License

MIT — drop drop drop, get paid.
