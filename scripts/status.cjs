// SolPredict — read-only status (no SOL needed, no transactions).
//
// Prints builder-wallet balances, the live state of every registry market
// (YES price, time left, resolved?), and the pm-AMM faucet status.
//
// Run: node scripts/status.cjs

const fs = require("fs");
const path = require("path");
const { Keypair, PublicKey, LAMPORTS_PER_SOL } = require("@solana/web3.js");
const { makeClient, APP_URL } = require("../lib/http-provider.cjs");
const { i80f48ToNumber, priceFromReserves } = require("@pm-amm/sdk/math");

const WALLET_FILE = path.join(__dirname, "..", "quickstart", "devnet-wallet.json");
const REGISTRY = path.join(__dirname, "..", "app", "src", "markets.json");

async function main() {
  const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(WALLET_FILE, "utf8"))));
  const { connection, client } = makeClient(kp);
  const sol = (await connection.getBalance(kp.publicKey)) / LAMPORTS_PER_SOL;
  console.log(`builder ${kp.publicKey.toBase58()}: ${sol.toFixed(3)} SOL`);
  console.log(`faucet: POST ${APP_URL}/api/faucet {wallet} -> 1000 mUSDC (SOL reserve: dry, solSkipped=reserve)`);

  const registry = JSON.parse(fs.readFileSync(REGISTRY, "utf8"));
  if (registry.length === 0) {
    console.log("\nregistry empty — no markets seeded yet (node scripts/seed-markets.cjs).");
    return;
  }
  console.log(`\n${registry.length} markets:`);
  for (const m of registry) {
    const acc = await client.fetchMarket(new PublicKey(m.pda));
    if (!acc) {
      console.log(`- ${m.name}: NOT FOUND on-chain`);
      continue;
    }
    const now = Math.floor(Date.now() / 1000);
    const lZero = i80f48ToNumber(acc.lZero);
    const lEff = lZero * Math.sqrt(Math.max(acc.endTs.toNumber() - now, 1));
    const lLast = lZero * Math.sqrt(Math.max(acc.endTs.toNumber() - acc.lastAccrualTs.toNumber(), 1));
    const x = i80f48ToNumber(acc.reserveYes) * (lEff / lLast);
    const y = i80f48ToNumber(acc.reserveNo) * (lEff / lLast);
    const price = priceFromReserves(x, y, lEff);
    const left = acc.endTs.toNumber() - now;
    const status = acc.resolved
      ? `RESOLVED ${acc.winningSide === 1 ? "YES" : "NO"}`
      : left <= 0
        ? "EXPIRED, awaiting resolution"
        : `${Math.floor(left / 3600)}h ${Math.floor((left % 3600) / 60)}m left`;
    console.log(
      `- [${m.batch}] ${m.name}\n  YES ${(price * 100).toFixed(1)}% · ${status} · id ${m.id} · ${APP_URL}/market/${m.id}`,
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
