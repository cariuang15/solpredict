// Shared plumbing for SolPredict scripts (Node CJS).
//
// Two sandbox facts shape this file:
// 1. The egress proxy kills direct TLS websockets (wss://), so the stock
//    Anchor `sendAndConfirm` (websocket-based confirmation) always fails
//    here with `TransactionExpiredTimeoutError` even when the transaction
//    LANDED. Everything below confirms over plain HTTPS polling instead.
// 2. The pm-AMM faucet drips mUSDC but its SOL reserve is dry
//    (solSkipped: "reserve"), and the public devnet RPC airdrop is closed
//    (410). Scripts that send transactions need devnet SOL in the wallet
//    (see README "Getting devnet SOL").

const { Connection, PublicKey } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { PmAmmClient } = require("@pm-amm/sdk");

const RPC_URL = process.env.RPC_URL || "https://api.devnet.solana.com";
const PROGRAM_ID = "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y";
const USDC_MINT = "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"; // devnet mock USDC, 6 dp
const APP_URL = "https://pm-amm-devnet.vercel.app";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Poll getSignatureStatuses over HTTPS until confirmed/finalized. */
async function pollSignature(connection, signature, { timeoutMs = 120000, intervalMs = 2000 } = {}) {
  const start = Date.now();
  for (;;) {
    const res = await connection.getSignatureStatuses([signature], {
      searchTransactionHistory: true,
    });
    const st = res && res.value && res.value[0];
    if (st) {
      if (st.err) {
        throw new Error(`tx ${signature} failed on-chain: ${JSON.stringify(st.err)}`);
      }
      if (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized") {
        return signature;
      }
    }
    if (Date.now() - start > timeoutMs) {
      throw new Error(`tx ${signature} not confirmed in ${timeoutMs}ms (may still land)`);
    }
    await sleep(intervalMs);
  }
}

/**
 * AnchorProvider whose sendAndConfirm works without websockets:
 * sign -> sendRawTransaction (HTTPS) -> poll getSignatureStatuses (HTTPS).
 * Drop-in for everything the pm-AMM SDK's `send.*` helpers do.
 */
function httpProvider(connection, keypair) {
  const provider = new AnchorProvider(connection, new Wallet(keypair), {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });
  provider.sendAndConfirm = async (tx, signers = [], _opts = {}) => {
    if (signers && signers.length) tx.partialSign(...signers);
    tx.feePayer = tx.feePayer || keypair.publicKey;
    const { blockhash } = await connection.getLatestBlockhash("confirmed");
    tx.recentBlockhash = blockhash;
    tx.sign(keypair);
    const sig = await connection.sendRawTransaction(tx.serialize(), {
      skipPreflight: false,
      preflightCommitment: "confirmed",
    });
    await pollSignature(connection, sig);
    return sig;
  };
  // The stock confirmTransaction is also websocket-based; route it to polling.
  provider.connection.confirmTransaction = async (sig) => pollSignature(connection, sig);
  return provider;
}

function makeClient(keypair, rpcUrl = RPC_URL) {
  const connection = new Connection(rpcUrl, "confirmed");
  const provider = httpProvider(connection, keypair);
  const client = PmAmmClient.fromProvider(
    provider,
    new PublicKey(PROGRAM_ID),
    new PublicKey(USDC_MINT),
  );
  return { connection, provider, client };
}

module.exports = {
  RPC_URL,
  PROGRAM_ID,
  USDC_MINT,
  APP_URL,
  sleep,
  pollSignature,
  httpProvider,
  makeClient,
};
