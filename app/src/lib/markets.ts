import type { AssetKey } from "./devnet";

export interface RegistryMarket {
  /** Numeric market id returned by createMarket (routes the reference app). */
  id: number;
  /** Market account PDA (base58). */
  pda: string;
  name: string;
  asset: AssetKey;
  strike: number;
  /** Unix seconds when the market ends (resolution price is read at/after this). */
  endTs: number;
  seedUsdc: number;
  batch: string;
}

export function resolutionRule(m: RegistryMarket): string {
  const when = new Date(m.endTs * 1000).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  });
  return (
    `Resolves YES if the CoinGecko ${m.asset} price at ${when} WIB is >= ` +
    `$${m.strike.toLocaleString("en-US")}; otherwise NO. Resolved by the ` +
    `SolPredict oracle bot from the public CoinGecko price.`
  );
}

export function fmtUsd(n: number): string {
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: n < 100 ? 2 : 0,
  });
}

export function fmtPct(p: number): string {
  return `${(p * 100).toFixed(1)}%`;
}

export function timeLeft(endTs: number, now = Math.floor(Date.now() / 1000)): string {
  const s = Math.max(endTs - now, 0);
  if (s === 0) return "ended";
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h left`;
  if (h > 0) return `${h}h ${m}m left`;
  return `${m}m left`;
}
