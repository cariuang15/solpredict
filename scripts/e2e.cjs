// SolPredict — end-to-end verification on devnet (the demo's proof).
//
// Full cycle on a throwaway 10-minute market with a throwaway wallet:
//   create -> buy YES -> buy NO -> sell some YES -> wait for expiry
//   -> resolve -> claim winnings -> print every signature + balances.
//
// Needs devnet SOL in the E2E wallet (~0.15 SOL). Uses the HTTP-polling
// provider (lib/http-provider.cjs) because websockets are blocked here.
//
// Run: node scripts/e2e.cjs

const fs = require("fs");
const path = require("path");
const { Keypair, PublicKey, LAMPORTS_PER_SOL } = require("@solana/web3.js");
const { getAssociatedTokenAddressSync } = require("@solana/spl-token");
const { makeClient, sleep, APP_URL } = require("../lib/http-provider.cjs");
const { i80f48ToNumber, priceFromReserves } = require("@pm-amm/sdk/math");

const WALLET_FILE = path.join(__dirname, "..", "quickstart", "devnet-wallet2.json");
const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");

async function tokenBalance(connection, mint, owner) {
  const ata = getAssociatedTokenAddressSync(mint, owner);
  try {
    return Number((await connection.getTokenAccountBalance(ata)).value.uiAmount ?? 0);
  } catch {
    return 0;
  }
}

async function main() {
  const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(WALLET_FILE, "utf8"))));
  const { connection, client } = makeClient(kp);
  console.log(`e2e wallet ${kp.publicKey.toBase58()}`);

  const sol = (await connection.getBalance(kp.publicKey)) / LAMPORTS_PER_SOL;
  const usdc0 = await tokenBalance(connection, USDC_MINT, kp.publicKey);
  console.log(`start: ${sol.toFixed(3)} SOL · ${usdc0} mUSDC`);
  if (sol < 0.15) {
    console.error(`NEED ~0.15 devnet SOL for the E2E run, have ${sol.toFixed(3)}. See README "Getting devnet SOL".`);
    process.exit(2);
  }
  if (usdc0 < 50) {
    console.error(`NEED >= 50 mUSDC, have ${usdc0}. Claim the pm-AMM faucet first.`);
    process.exit(2);
  }

  const name = `E2E test ${new Date().toISOString().slice(0, 16)}`;
  console.log(`\n1. create market "${name}" (600s, seed 25 mUSDC)`);
  const { marketId, marketPda, signature: sigCreate } = await client.send.createMarket({
    name,
    durationSecs: 600,
    initialPriceBps: 5000,
    depositUsdc: 25,
  });
  const market = new PublicKey(marketPda);
  console.log(`   marketId ${marketId} pda ${marketPda}\n   tx ${sigCreate}`);
  console.log(`   open: ${APP_URL}/market/${marketId}`);

  const yesMint = client.yesMint(market);
  const noMint = client.noMint(market);
  const price = async () => {
    const m = await client.fetchMarket(market);
    const now = Math.floor(Date.now() / 1000);
    const lZero = i80f48ToNumber(m.lZero);
    const lEff = lZero * Math.sqrt(Math.max(m.endTs.toNumber() - now, 1));
    const lLast = lZero * Math.sqrt(Math.max(m.endTs.toNumber() - m.lastAccrualTs.toNumber(), 1));
    const x = i80f48ToNumber(m.reserveYes) * (lEff / lLast);
    const y = i80f48ToNumber(m.reserveNo) * (lEff / lLast);
    return priceFromReserves(x, y, lEff);
  };

  console.log(`\n2. buy YES with 5 mUSDC (price ${(await price()) * 100}%)`);
  // swap() takes RAW units; quote on 98% (2% fee) with 1% slippage, per the kit.
  const minOut = (q) => Math.floor(q * 0.99);
  const { estimateSwapOutput } = require("@pm-amm/sdk/math");
  let m = await client.fetchMarket(market);
  const now = Math.floor(Date.now() / 1000);
  const lZero = i80f48ToNumber(m.lZero);
  const lEff = lZero * Math.sqrt(Math.max(m.endTs.toNumber() - now, 1));
  const lLast = lZero * Math.sqrt(Math.max(m.endTs.toNumber() - m.lastAccrualTs.toNumber(), 1));
  const x = i80f48ToNumber(m.reserveYes) * (lEff / lLast);
  const y = i80f48ToNumber(m.reserveNo) * (lEff / lLast);
  const qYes = estimateSwapOutput(x, y, lEff, 5_000_000 * 0.98, "yes");
  const sigYes = await client.send.swap(market, "usdcToYes", 5_000_000, minOut(qYes.output));
  console.log(`   tx ${sigYes} -> YES balance ${await tokenBalance(connection, yesMint, kp.publicKey)}`);

  console.log(`\n3. buy NO with 5 mUSDC (price ${(await price()) * 100}%)`);
  m = await client.fetchMarket(market);
  const qNo = estimateSwapOutput(x, y, lEff, 5_000_000 * 0.98, "no");
  const sigNo = await client.send.swap(market, "usdcToNo", 5_000_000, minOut(qNo.output));
  console.log(`   tx ${sigNo} -> NO balance ${await tokenBalance(connection, noMint, kp.publicKey)}`);

  console.log(`\n4. sell 2 YES back to USDC`);
  const sigSell = await client.send.swap(market, "yesToUsdc", 2_000_000, 1);
  console.log(`   tx ${sigSell} -> YES balance ${await tokenBalance(connection, yesMint, kp.publicKey)}`);

  console.log(`\n5. wait for expiry (~10 min from creation)...`);
  for (;;) {
    m = await client.fetchMarket(market);
    const left = m.endTs.toNumber() - Math.floor(Date.now() / 1000);
    if (left <= 0) break;
    process.stdout.write(`   ${left}s left\r`);
    await sleep(15000);
  }
  console.log("   expired.                                   ");

  console.log(`\n6. resolve YES (test market — the test's own rule)`);
  const sigResolve = await client.send.resolveMarket(market, "yes");
  console.log(`   tx ${sigResolve}`);

  console.log(`\n7. claim winnings (1 mUSDC per YES token)`);
  const sigClaim = await client.send.claimWinnings(market);
  console.log(`   tx ${sigClaim}`);

  const usdc1 = await tokenBalance(connection, USDC_MINT, kp.publicKey);
  const yes1 = await tokenBalance(connection, yesMint, kp.publicKey);
  const no1 = await tokenBalance(connection, noMint, kp.publicKey);
  console.log(`\nend: ${usdc1} mUSDC (was ${usdc0}) · YES ${yes1} · NO ${no1}`);
  console.log(`\nE2E OK — market ${marketId} created, traded both sides, sold, resolved YES, claimed.`);
  console.log(`Verify: ${APP_URL}/market/${marketId}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
