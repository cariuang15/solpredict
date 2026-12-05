// SolPredict — seed the launch markets on the pm-AMM (devnet).
//
// Creates 6 binary crypto-price markets (2 batches x BTC/SOL/ETH) from the
// builder wallet and writes them to app/src/markets.json (the app registry).
//
// Needs devnet SOL in the builder wallet (~0.05 SOL per market + fees).
// Exits with a clear message if the balance is too low — see README
// "Getting devnet SOL".
//
// Run: node scripts/seed-markets.cjs [--dry-run]

const fs = require("fs");
const path = require("path");
const { Keypair, PublicKey, LAMPORTS_PER_SOL } = require("@solana/web3.js");
const { getAssociatedTokenAddressSync } = require("@solana/spl-token");
const { makeClient, sleep } = require("../lib/http-provider.cjs");

const WALLET_FILE = path.join(__dirname, "..", "quickstart", "devnet-wallet.json");
const REGISTRY = path.join(__dirname, "..", "app", "src", "markets.json");

// Batch A resolves before submissions close (9 Dec 04:00 WIB) so the full
// create -> trade -> resolve -> claim cycle is provable before we submit.
// Batch B stays live through judging (results 22 Dec for Long Tail; Perps
// judging runs to 15 Dec).
const BATCHES = [
  {
    batch: "A-dec9",
    endIso: "2026-12-08T20:00:00Z", // 9 Dec 03:00 WIB
    markets: [
      { asset: "SOL", strike: 60, seedUsdc: 100 },
      { asset: "BTC", strike: 45000, seedUsdc: 50 },
      { asset: "ETH", strike: 1450, seedUsdc: 50 },
    ],
  },
  {
    batch: "B-dec16",
    endIso: "2026-12-15T23:59:00Z", // 16 Dec 06:59 WIB
    markets: [
      { asset: "SOL", strike: 65, seedUsdc: 100 },
      { asset: "BTC", strike: 48000, seedUsdc: 50 },
      { asset: "ETH", strike: 1600, seedUsdc: 50 },
    ],
  },
];

function marketName(asset, strike, endIso) {
  const d = new Date(endIso);
  // Name the market by its WIB close date (the audience's timezone).
  const day = d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Jakarta" });
  return `Will ${asset} close above $${strike.toLocaleString("en-US")} on ${day}?`;
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(WALLET_FILE, "utf8"))));
  const { connection, client } = makeClient(kp);
  console.log(`builder ${kp.publicKey.toBase58()}`);

  const sol = (await connection.getBalance(kp.publicKey)) / LAMPORTS_PER_SOL;
  const ata = getAssociatedTokenAddressSync(
    new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"),
    kp.publicKey,
  );
  let usdc = 0;
  try {
    usdc = Number((await connection.getTokenAccountBalance(ata)).value.uiAmount ?? 0);
  } catch {
    usdc = 0;
  }
  console.log(`balance ${sol.toFixed(3)} SOL · ${usdc} mUSDC`);

  const totalSeed = BATCHES.flatMap((b) => b.markets).reduce((s, m) => s + m.seedUsdc, 0);
  const needSol = 0.05 * BATCHES.flatMap((b) => b.markets).length + 0.05;
  if (dryRun) {
    console.log(`\nDRY RUN — would create ${BATCHES.flatMap((b) => b.markets).length} markets, total seed ${totalSeed} mUSDC, need ~${needSol.toFixed(2)} SOL:`);
    for (const batch of BATCHES) {
      for (const m of batch.markets) {
        console.log(`  [${batch.batch}] "${marketName(m.asset, m.strike, batch.endIso)}" seed ${m.seedUsdc}, ends ${batch.endIso}`);
      }
    }
    return;
  }
  if (sol < needSol) {
    console.error(
      `\nNEED ~${needSol.toFixed(2)} devnet SOL to seed ${BATCHES.flatMap((b) => b.markets).length} markets, have ${sol.toFixed(3)}. ` +
        `Get it at https://faucet.solana.com (paste the builder address above) — see README "Getting devnet SOL".`,
    );
    process.exit(2);
  }
  if (usdc < totalSeed) {
    console.error(`\nNEED ${totalSeed} mUSDC seed, have ${usdc}. Claim the pm-AMM faucet first.`);
    process.exit(2);
  }

  const registry = JSON.parse(fs.readFileSync(REGISTRY, "utf8"));
  const have = new Set(registry.map((m) => `${m.batch}:${m.asset}`));

  for (const batch of BATCHES) {
    const endTs = Math.floor(new Date(batch.endIso).getTime() / 1000);
    const durationSecs = endTs - Math.floor(Date.now() / 1000);
    for (const m of batch.markets) {
      const key = `${batch.batch}:${m.asset}`;
      if (have.has(key)) {
        console.log(`skip ${key} (already in registry)`);
        continue;
      }
      const name = marketName(m.asset, m.strike, batch.endIso);
      console.log(`\n${key}: "${name}" seed ${m.seedUsdc} mUSDC, ends ${batch.endIso}`);
      if (dryRun) continue;
      const { marketId, marketPda, signature } = await client.send.createMarket({
        name,
        durationSecs,
        initialPriceBps: 5000,
        depositUsdc: m.seedUsdc,
      });
      console.log(`  marketId ${marketId} pda ${marketPda} tx ${signature}`);
      registry.push({
        id: marketId,
        pda: marketPda,
        name,
        asset: m.asset,
        strike: m.strike,
        endTs,
        seedUsdc: m.seedUsdc,
        batch: batch.batch,
      });
      fs.writeFileSync(REGISTRY, JSON.stringify(registry, null, 2));
      await sleep(1500); // stay under the public RPC rate limit
    }
  }
  console.log(`\ndone. registry now has ${registry.length} markets.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
