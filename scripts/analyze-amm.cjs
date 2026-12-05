// Off-chain AMM calibration for SolPredict (no SOL needed, no chain calls).
//
// Uses the pm-AMM SDK's own pricing math (@pm-amm/sdk/math) to answer:
//   - how much does a trade move the price for a given seed deposit?
//   - how much does it cost to move the price 50% -> 60% / 70%?
//   - how does the pool's effective liquidity decay over a market's life?
//
// Seed model (derived from the pm-AMM invariant, to be verified against the
// first live market): at seeding price P0 the reserves sit on
//   x = L(u*Phi(u) + phi(u) - u),  y = L(u*Phi(u) + phi(u)),  u = Phi^-1(P0)
// with L = lEff at creation. Solvency (vault must cover the winning side)
// pins lEff(0) = deposit / phi(0) ~= 2.507 * deposit at P0 = 50%.
// lEff then decays as sqrt(T - t): lEff(t) = lEff(0) * sqrt((T - t) / T).
//
// Run: node scripts/analyze-amm.cjs
// Output: scripts/amm-analysis.json (numbers for ANALYSIS.md)

const fs = require("fs");
const path = require("path");
const {
  capitalPhi,
  phi,
  phiInv,
  priceFromReserves,
  estimateSwapOutput,
  poolValue,
} = require("@pm-amm/sdk/math");

const FEE_BPS = 200; // 2% on the USDC leg
const MICRO = 1e6;

// Reserves (raw 6dp units) for a market seeded with `deposit` mUSDC at price p0.
function seedReserves(depositUsdc, p0 = 0.5, durationSecs = 300000) {
  const u = phiInv(p0);
  const lEff0 = (depositUsdc * MICRO) / phi(0); // solvency-bound seeding, P0 = 50%
  const x = lEff0 * (u * capitalPhi(u) + phi(u) - u);
  const y = lEff0 * (u * capitalPhi(u) + phi(u));
  return { x, y, lEff: lEff0, durationSecs };
}

// Price after buying YES with `usdcIn` mUSDC (fee-aware: quote on 98%).
function buyYes(state, usdcIn) {
  const amountIn = usdcIn * MICRO * (1 - FEE_BPS / 10000);
  const { output, priceAfter, priceImpact } = estimateSwapOutput(
    state.x,
    state.y,
    state.lEff,
    amountIn,
    "yes",
  );
  return {
    yesOut: output / MICRO,
    priceAfter,
    priceImpact,
  };
}

function main() {
  const deposits = [25, 50, 100, 250];
  const tradeSizes = [5, 10, 25, 50];
  const rows = [];

  console.log("=== pm-AMM price impact @ 50% seed (2% fee applied) ===\n");
  for (const d of deposits) {
    const s = seedReserves(d);
    console.log(
      `seed ${d} mUSDC: lEff(0)=${(s.lEff / MICRO).toFixed(1)} mUSDC, ` +
        `pool value=${(poolValue(0.5, s.lEff) / MICRO).toFixed(1)} mUSDC, ` +
        `reserves YES=NO=${(s.x / MICRO).toFixed(1)}`,
    );
    for (const t of tradeSizes) {
      if (t > d) continue;
      const r = buyYes(s, t);
      console.log(
        `  buy YES ${t} mUSDC -> ${r.yesOut.toFixed(2)} YES, ` +
          `price 50% -> ${(r.priceAfter * 100).toFixed(1)}% ` +
          `(impact ${(r.priceImpact * 100).toFixed(1)}%)`,
      );
      rows.push({ deposit: d, tradeUsdc: t, yesOut: +r.yesOut.toFixed(4), priceAfter: +r.priceAfter.toFixed(4) });
    }
  }

  console.log("\n=== cost to move the price (seed 50 mUSDC, buys of YES) ===");
  const s50 = seedReserves(50);
  // Binary-search the USDC input that lands the price at a target.
  function usdcToReach(target) {
    let lo = 0;
    let hi = 400;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      const p = buyYes(s50, mid).priceAfter;
      if (p < target) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  }
  const move = {};
  for (const target of [0.55, 0.6, 0.65, 0.7, 0.8]) {
    move[`${Math.round(target * 100)}%`] = +usdcToReach(target).toFixed(2);
    console.log(`  50% -> ${Math.round(target * 100)}%: ~${move[`${Math.round(target * 100)}%`]} mUSDC of YES buys`);
  }

  console.log("\n=== effective liquidity decay (seed 50 mUSDC, 3.5-day market) ===");
  const T = 3.5 * 86400;
  const decay = {};
  for (const frac of [0, 0.25, 0.5, 0.75, 0.9, 0.99]) {
    const lEff = (50 / phi(0)) * Math.sqrt(1 - frac);
    decay[`${Math.round(frac * 100)}% elapsed`] = +lEff.toFixed(1);
    console.log(
      `  ${Math.round(frac * 100)}% elapsed: lEff=${lEff.toFixed(1)} mUSDC, ` +
        `pool value @50% = ${(poolValue(0.5, lEff * MICRO) / MICRO).toFixed(1)} mUSDC`,
    );
  }

  const out = {
    generatedAt: new Date().toISOString(),
    model:
      "seed: lEff(0) = deposit/phi(0) ~= 2.507*deposit at 50%; lEff(t) = lEff(0)*sqrt((T-t)/T); fee 2% on USDC leg",
    priceImpact: rows,
    costToMovePrice_seed50: move,
    liquidityDecay_seed50_3_5d: decay,
    recommendation: {
      flagshipSol: 100,
      btcEth: 50,
      note: "100 mUSDC seed on SOL keeps a 25 mUSDC YES buy under ~10pts of price impact; 50 mUSDC is enough for BTC/ETH at expected early volumes. Re-verify against the first live market's on-chain reserves.",
    },
  };
  fs.writeFileSync(path.join(__dirname, "amm-analysis.json"), JSON.stringify(out, null, 2));
  console.log("\nwrote scripts/amm-analysis.json");
}

main();
