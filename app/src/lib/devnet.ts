import { PublicKey } from "@solana/web3.js";

export const DEVNET_RPC = "https://api.devnet.solana.com";
export const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
export const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
export const APP_URL = "https://pm-amm-devnet.vercel.app";
export const BUILDER_WALLET = "H2WaFXEuSRY6PEHJvqaNEbF2bzR4TXLf85kWbL8jYEgZ";

/** CoinGecko ids for the assets we list. */
export const ASSETS = {
  BTC: { id: "bitcoin", symbol: "BTC", name: "Bitcoin" },
  SOL: { id: "solana", symbol: "SOL", name: "Solana" },
  ETH: { id: "ethereum", symbol: "ETH", name: "Ethereum" },
} as const;

export type AssetKey = keyof typeof ASSETS;

export async function fetchSpotPrices(): Promise<Record<string, number>> {
  const ids = Object.values(ASSETS)
    .map((a) => a.id)
    .join(",");
  const res = await fetch(
    `https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=usd`,
  );
  if (!res.ok) throw new Error(`CoinGecko ${res.status}`);
  const body = (await res.json()) as Record<string, { usd: number }>;
  const out: Record<string, number> = {};
  for (const [key, asset] of Object.entries(ASSETS)) {
    if (body[asset.id]) out[key] = body[asset.id].usd;
  }
  return out;
}

export function solscanTxUrl(sig: string): string {
  return `https://solscan.io/tx/${sig}?cluster=devnet`;
}

export function solscanAccountUrl(addr: string): string {
  return `https://solscan.io/account/${addr}?cluster=devnet`;
}

export function shortAddr(addr: string): string {
  return `${addr.slice(0, 4)}…${addr.slice(-4)}`;
}
