// SolPredict — oracle resolver (off-chain adapter).
//
// For every expired, unresolved market in app/src/markets.json where the
// builder wallet is the resolution authority: read the public CoinGecko spot
// price at expiry, compare it to the market's strike, and resolve YES/NO.
//
// This is the "oracle adapter" the pm-AMM docs list as a first-class
// contribution: the pm-AMM itself has manual resolution only, so the adapter
// is a transparent, rule-based resolver with a public price source. The rule
// is printed in the app next to every market, so anyone can audit a
// resolution against CoinGecko history.
//
// Default is a dry run (prints what it WOULD do). Pass --execute to send.
//
// Run: node scripts/resolve-markets.cjs [--execute]

const fs = require("fs");
const path = require("path");
const { Keypair, PublicKey } = require("@solana/web3.js");
const { makeClient, sleep } = require("../lib/http-provider.cjs");

const WALLET_FILE = path.join(__dirname, "..", "quickstart", "devnet-wallet.json");
const REGISTRY = path.join(__dirname, "..", "app", "src", "markets.json");

const COINGECKO_IDS = { BTC: "bitcoin", SOL: "solana", ETH: "ethereum" };

async function spotPrice(asset) {
  const id = COINGECKO_IDS[asset];
  const res = await fetch(
    `https://api.coingecko.com/api/v3/simple/price?ids=${id}&vs_currencies=usd`,
  );
  if (!res.ok) throw new Error(`CoinGecko ${res.status}`);
  const body = await res.json();
  return body[id].usd;
}

async function main() {
  const execute = process.argv.includes("--execute");
  const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(WALLET_FILE, "utf8"))));
  const { client } = makeClient(kp);
  const registry = JSON.parse(fs.readFileSync(REGISTRY, "utf8"));
  const now = Math.floor(Date.now() / 1000);
  console.log(`resolver as ${kp.publicKey.toBase58()} (dry run: ${!execute})`);

  let acted = 0;
  for (const m of registry) {
    const market = new PublicKey(m.pda);
    const acc = await client.fetchMarket(market);
    if (!acc) {
      console.log(`- ${m.name}: account not found`);
      continue;
    }
    if (acc.resolved) {
      console.log(`- ${m.name}: already resolved (${acc.winningSide === 1 ? "YES" : "NO"})`);
      continue;
    }
    if (acc.endTs.toNumber() > now) {
      console.log(`- ${m.name}: live (${acc.endTs.toNumber() - now}s left)`);
      continue;
    }
    if (acc.authority.toBase58() !== kp.publicKey.toBase58()) {
      console.log(`- ${m.name}: not our authority, skipping`);
      continue;
    }
    const price = await spotPrice(m.asset);
    const side = price >= m.strike ? "yes" : "no";
    console.log(
      `- ${m.name}: expired, ${m.asset} spot $${price} vs strike $${m.strike} -> resolve ${side.toUpperCase()}`,
    );
    if (execute) {
      const sig = await client.send.resolveMarket(market, side);
      console.log(`  resolved: ${sig}`);
      acted += 1;
      await sleep(1500);
    }
  }
  console.log(execute ? `\nresolved ${acted} market(s).` : `\ndry run — pass --execute to resolve.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
