# SolPredict — crypto price prediction markets on Solana

Trade YES/NO on where **BTC, SOL and ETH close**. Binary markets priced by
the [pm-AMM](https://predict-pm-amm.dev) (Paradigm's uniform AMM for outcome
tokens) on Solana **devnet**. One-tap trading via auto-funded burner wallets —
no extension, no setup.

Built for the **Solana Perps and Prediction Markets hackathon** (Dec 2026).
Submissions close **9 Dec 2026, 04:00 WIB**.

## What it is

- **App** (`app/`, Vite + React): market list, live YES/NO prices from the
  pm-AMM curve, one-tap trading (buy/sell YES/NO), portfolio + claim, market
  creator. Burner wallet per visitor, funded by the pm-AMM faucet.
- **Markets**: 6 binary crypto-price markets (2 batches × BTC/SOL/ETH),
  seeded at 50% with 50–100 mUSDC each. Batch A expires 9 Dec 03:00 WIB
  (resolves before submissions close); batch B expires 16 Dec 06:59 WIB
  (live through judging).
- **Oracle resolver** (`scripts/resolve-markets.cjs`): at expiry it reads the
  public CoinGecko spot price, compares it to the strike, and resolves the
  market. The rule is printed next to every market, so anyone can audit a
  resolution against CoinGecko history.
- **On-chain core**: the deployed pm-AMM program
  `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` (devnet + mainnet), used
  through the official `@pm-amm/sdk` v0.2.0. We build *on* the engine instead
  of rewriting it — that is what the $PREDICT sponsor bounty asks for, and
  what the hackathon kit tells builders to do.

## Why the pm-AMM (not LMSR / order book / constant-product)

- **Order books** need market makers; a fresh binary market's book is empty.
  The pm-AMM is tradable from second zero with only seed collateral.
- **LMSR** has unbounded worst-case loss for the house and flat liquidity
  across prices. The pm-AMM concentrates liquidity near 50% (where price
  discovery happens) and has *uniform* loss-vs-rebalancing: LPs lose a
  constant fraction, not everything.
- **Constant-product** treats YES/NO like ordinary tokens. As the price
  nears 0/1 or expiry approaches, LPs are nearly guaranteed to lose almost
  everything. The pm-AMM's time-decaying liquidity
  (`L_eff = L0·√(T−t)`) withdraws value continuously, so LPs end with about
  half their wealth in expectation instead of zero.
- Numbers behind the choice are in [`ANALYSIS.md`](ANALYSIS.md) (price-impact
  tables computed with the SDK's own math).

## Repo map

```
app/                  Vite + React frontend (burner wallets, trade, portfolio)
scripts/
  analyze-amm.cjs     off-chain AMM calibration (price impact vs seed size)
  amm-analysis.json   numbers behind ANALYSIS.md
  seed-markets.cjs    create the 6 launch markets (builder wallet)
  e2e.cjs             full-cycle verification: create->trade->resolve->claim
  resolve-markets.cjs oracle resolver (CoinGecko price -> resolve)
  status.cjs          read-only: balances + live market state
lib/http-provider.cjs AnchorProvider with HTTPS-polling confirmation
quickstart/           the pm-AMM kit's canonical quickstart (reference)
docs/                 pm-AMM llms.txt, burner kit, helpers (reference)
```

## Run it

```bash
npm install          # root: SDK + web3.js for the scripts
npm run analyze      # off-chain AMM calibration (no SOL needed)
npm run status       # read-only: builder balances + market state

# app
npm --prefix app install
npm --prefix app run build   # -> app/dist (static, serve anywhere)
npm --prefix app run dev     # local dev server
```

### Scripts that send transactions

They use `lib/http-provider.cjs`: the sandbox proxy blocks websockets, so the
stock Anchor `sendAndConfirm` always fails here even when the transaction
landed. The override signs, sends via `sendRawTransaction` (HTTPS) and polls
`getSignatureStatuses` (HTTPS). In a normal browser the app uses the stock
SDK path — no override needed there.

```bash
npm run seed         # create the 6 launch markets (needs ~0.35 devnet SOL)
npm run e2e          # full-cycle verification on a 5-min test market
npm run resolve      # dry run: what the oracle bot would resolve
npm run resolve:run  # actually resolve expired markets
```

## Getting devnet SOL (current status)

- **Builder wallet** `H2WaFXEuSRY6PEHJvqaNEbF2bzR4TXLf85kWbL8jYEgZ` holds
  **1,000 mUSDC** (pm-AMM faucet) and **10 SOL** — Dani claimed it himself
  at https://faucet.solana.com on 5 Dec 2026, 19:09 WIB (the faucet gave
  10 SOL, not 1). Seeding + E2E are done (see below).
- The pm-AMM faucet's SOL reserve is dry (`solSkipped: "reserve"`, checked
  5 Dec 2026) and the public devnet RPC airdrop is closed (HTTP 410, since
  1 Dec 2026).

## What is verified so far (5 Dec 2026)

- ✅ pm-AMM faucet: 1,000 mUSDC claimed to 3 fresh dev wallets (txs
  finalized on devnet).
- ✅ SDK math: price-impact tables reproduce the pm-AMM invariant
  (pool value at 50% == seed deposit, exactly).
- ✅ App builds clean (`tsc + vite build`, 5 Dec).
- ✅ Scripts run read-only against devnet (balances, market reads).
- ✅ Market seeding (5 Dec 19:15 WIB): all 6 launch markets created on
  devnet — Batch A SOL/BTC/ETH (expire 9 Dec 03:00 WIB) + Batch B SOL/BTC/ETH
  (expire 16 Dec 06:59 WIB). Market IDs: A-SOL 170187559449199, A-BTC
  239947186419016, A-ETH 256026057975398, B-SOL 215445476586480, B-BTC
  266746312453724, B-ETH 156829402478343.
- ✅ E2E full cycle PASSED (5 Dec 19:15 WIB, ~10.4 min): create → buy YES
  (5 mUSDC) → buy NO (5 mUSDC) → sell YES → expiry → resolve YES → claim
  winnings. Test market 115638074134139, view at
  https://pm-amm-devnet.vercel.app/market/115638074134139. End balances
  973.3 mUSDC (from 1,000; −26.7 expected — the test deliberately buys both
  sides and NO expires worthless on a YES resolution). Note: E2E test
  markets need `durationSecs` ≥ 600 (300s hits the pm-AMM's on-chain
  minimum boundary, error 6012 `InvalidDuration`).

## Resolution rules

Each market resolves YES if the CoinGecko spot price of its asset at expiry
is >= the strike, otherwise NO. The rule is printed in the app next to every
market, and `scripts/resolve-markets.cjs` is the bot that executes it. The
pm-AMM itself has manual resolution only (its authority is the market
creator); the bot is the transparent adapter on top. A future step is an
on-chain Pyth-based resolver — the pm-AMM docs list it as the top
contribution, and the market account's `authority` field can hold a program
PDA.

## Submission (for the parent agent — not done by this repo)

1. Register at https://hackathons.solana.com/hackathons/perps-and-prediction-markets
   (Google sign-in) and at https://superteam.fun/earn/hackathon/long-tail
   for the Long Tail track.
2. Submit Project before **9 Dec 2026, 04:00 WIB** with links: this repo,
   the deployed app URL, and (once SOL lands) the E2E evidence + demo video.
3. Also eligible for the **PREDICT Spark $1,000 investment bounty** (best use
   of the pm-AMM): the submission should stress traction on the pm-AMM,
   depth of integration, and why the pm-AMM beats LMSR/order book/CPAMM.

## Honest limitations

- Resolution is manual (creator authority) + an off-chain bot. No oracle,
  timelock or dispute process yet — same limitation the pm-AMM itself
  declares.
- The pm-AMM program has no third-party audit (266 tests incl. a Python
  reference oracle, on-chain solvency check on every swap).
- Devnet only for this demo. Mainnet would need real USDC, a funded market
  creator, and the same program ID (it already runs on mainnet).
- Traction is the biggest judging weight and the hardest to earn in 3.5 days.
  The burner-wallet one-tap flow exists to maximize jury trades; real user
  traction needs distribution after the hackathon.
