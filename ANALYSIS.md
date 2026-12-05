# SolPredict — analysis: which markets, and how the AMM is priced

Date: 5 Dec 2026. Spot prices (CoinGecko, live at build time): **BTC $43,720 ·
SOL $56.42 · ETH $1,395.17**. All numbers below were computed with the
pm-AMM SDK's own math (`@pm-amm/sdk/math`) — see
`scripts/analyze-amm.cjs` and `scripts/amm-analysis.json`.

## 1. Which markets to open first — and why

### The pick: crypto closing prices (BTC / SOL / ETH)

| Criterion | Crypto prices | Sports / events / news |
|---|---|---|
| **Interest** | BTC/SOL/ETH dominate crypto mindshare and volume — the largest pool of people who would actually trade | Narrower, fragmented |
| **Resolution** | Objective, public, verifiable: CoinGecko spot price at expiry vs a strike | Subjective, or needs licensed sports data |
| **Data availability** | Free CoinGecko API; Pyth feeds exist on Solana for a future on-chain step | No free, reliable feed in 3.5 days |
| **Model fit** | The pm-AMM paper's motivating example is literally *a price minus a strike ending above zero* (Gaussian score dynamics) | One-off surprises (elections, earthquakes) are where the model is weakest — the paper says so |

### Order within the set

1. **SOL first (flagship, seed 100 mUSDC).** Solana-native asset — the
   hackathon's home chain, and the most volatile of the three, so a 3.5-day
   window has real price action. Judges and users here are Solana people.
2. **BTC second (seed 50).** Largest absolute mindshare; the market everyone
   has an opinion on.
3. **ETH third (seed 50).** Completes the majors trio; a third independent
   price process.

### Strikes

Set just above spot so the 50% seed price is approximately fair and the
outcome is genuinely contested — not a foregone conclusion either way.
Round numbers, easy to reason about.

| Market | Spot (5 Dec) | Strike | Above spot |
|---|---|---|---|
| SOL Dec 9 | $56.42 | $60 | +6.3% |
| BTC Dec 9 | $43,720 | $45,000 | +2.9% |
| ETH Dec 9 | $1,395 | $1,450 | +3.9% |
| SOL Dec 16 | $56.42 | $65 | +15.2% |
| BTC Dec 16 | $43,720 | $48,000 | +9.8% |
| ETH Dec 16 | $1,395 | $1,600 | +14.7% |

Batch B strikes are further out because 10.5 days gives more room for a
bigger move — a near strike on a 10-day market would be a near-certainty by
expiry.

### Two batches, two jobs

- **Batch A (expires 9 Dec 03:00 WIB)** resolves *before submissions close*
  (9 Dec 04:00 WIB). It proves the full cycle — create → trade → resolve →
  claim — with on-chain evidence in the submission.
- **Batch B (expires 16 Dec 06:59 WIB)** stays live through judging, so the
  jury can trade it with burner wallets in one tap.

## 2. AMM parameters

### Seed model

At a 50% seed the pm-AMM invariant gives reserves YES = NO = deposit and
effective liquidity `lEff(0) = deposit / φ(0) ≈ 2.507 × deposit`. The
analysis script verifies this: pool value at 50% equals the deposit exactly
(25 → 25.0, 50 → 50.0, 100 → 100.0, 250 → 250.0). `lEff` then decays as
`√(T−t)` — by design, the pool's value is withdrawn to LPs continuously
instead of evaporating at expiry.

### Price impact of a YES buy (2% fee included, seed at 50%)

| Seed | 5 mUSDC buy | 10 mUSDC buy | 25 mUSDC buy | 50 mUSDC buy |
|---|---|---|---|---|
| 25 mUSDC | 50% → 55.9% | 50% → 61.1% | 50% → 73.5% | — |
| **50 mUSDC** | **50% → 53.0%** | **50% → 55.9%** | **50% → 63.5%** | **50% → 73.5%** |
| **100 mUSDC** | **50% → 51.5%** | **50% → 53.0%** | **50% → 57.2%** | **50% → 63.5%** |
| 250 mUSDC | 50% → 50.6% | 50% → 51.2% | 50% → 53.0% | 50% → 55.9% |

Reading: doubling the seed halves the price impact. A 25 mUSDC seed is too
thin — a 10 mUSDC trade moves the price 11 points. At 50, a typical
5 mUSDC trade moves it 3 points (fine for a demo); at 100, 1.5 points.

**Choice: SOL 100 mUSDC, BTC/ETH 50 mUSDC.** The flagship gets the deeper
book; the other two are deep enough for expected early volumes. Total seed
400 mUSDC for 6 markets.

### Cost to move the price (seed 50 mUSDC)

| Move | YES buys needed |
|---|---|
| 50% → 55% | ~8.4 mUSDC |
| 50% → 60% | ~17.8 mUSDC |
| 50% → 65% | ~28.4 mUSDC |
| 50% → 70% | ~40.4 mUSDC |
| 50% → 80% | ~70.9 mUSDC |

A single 1,000-mUSDC faucet wallet cannot single-handedly pin a market at
an extreme — manipulation is expensive, and the other side can always buy
the cheap side back.

### Liquidity decay (seed 50 mUSDC, 3.5-day market)

| Elapsed | lEff | Pool value @50% |
|---|---|---|
| 0% | 125.3 | 50.0 mUSDC |
| 25% | 108.5 | 43.3 mUSDC |
| 50% | 88.6 | 35.4 mUSDC |
| 75% | 62.7 | 25.0 mUSDC |
| 90% | 39.6 | 15.8 mUSDC |
| 99% | 12.5 | 5.0 mUSDC |

At 75% elapsed the pool still holds half its starting value. Compare a
static pool, which would hold nearly nothing usable near expiry. This is
the pm-AMM's core advantage for LPs, and why a 3.5-day market stays
tradable to the end.

### Other parameters

- **Initial price 5000 bps (50%).** Fair for at-the-money strikes; the market
  finds its own price from the first trade.
- **Swap fee 2%** (fixed by the program; 50% protocol DAO / 50% market
  creator). Our markets earn the creator half, which funds further seeding.
- **YES↔NO swaps are free** (no fee on the pure pair leg) — the app exposes
  this via Redeem pairs (YES+NO → 1 mUSDC, always, no fee).

## 3. What could go wrong

- **Faucet SOL drought** (happening now): burner wallets get mUSDC but no
  SOL, so they can't transact. Mitigation in the app: honest banner + link
  to the official Solana faucet; the builder wallet funds its own markets
  once it has SOL.
- **Thin early markets**: with only the seed as liquidity, the first big
  trade moves the price a lot. Mitigation: 100 mUSDC on the flagship, and
  the app shows the price-impact ladder before you trade.
- **Resolution trust**: the resolver is our bot + CoinGecko. Mitigation: the
  rule is public and the price is checkable after the fact; the documented
  next step is an on-chain Pyth resolver.
- **Traction**: the biggest judging weight. The one-tap burner flow is the
  main lever; beyond the hackathon, distribution (X, Farcaster, Telegram)
  matters more than any feature.
