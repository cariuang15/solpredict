import { useCallback, useEffect, useMemo, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import type { MarketAccount, SwapDirection } from "@pm-amm/sdk";
import { useBurnerWallet } from "./lib/useBurnerWallet";
import { fetchMarkets, marketState, minOutput, quoteSwap, type MarketState } from "./lib/pm-amm-helpers";
import {
  APP_URL,
  ASSETS,
  fetchSpotPrices,
  shortAddr,
  solscanAccountUrl,
  solscanTxUrl,
  type AssetKey,
} from "./lib/devnet";
import { fmtPct, fmtUsd, resolutionRule, timeLeft, type RegistryMarket } from "./lib/markets";
import registry from "./markets.json";

const MARKETS = registry as RegistryMarket[];
const MICRO = 1e6;

type View = { kind: "list" } | { kind: "market"; pda: string };

interface Position {
  yes: number;
  no: number;
}

export default function App() {
  const { publicKey, client, connection, balances, status, error, refresh } = useBurnerWallet({
    storageKey: "solpredict-burner",
  });
  const [view, setView] = useState<View>({ kind: "list" });
  const [accounts, setAccounts] = useState<Record<string, MarketAccount | null>>({});
  const [positions, setPositions] = useState<Record<string, Position>>({});
  const [spot, setSpot] = useState<Record<string, number>>({});
  const [showCreate, setShowCreate] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const pdas = useMemo(() => MARKETS.map((m) => new PublicKey(m.pda)), []);
  const states = useMemo(() => {
    const out: Record<string, MarketState> = {};
    for (const m of MARKETS) {
      const a = accounts[m.pda];
      if (a) out[m.pda] = marketState(a);
    }
    return out;
  }, [accounts]);

  const loadMarkets = useCallback(async () => {
    if (!client || pdas.length === 0) return;
    try {
      const res = await fetchMarkets(client, pdas);
      const next: Record<string, MarketAccount | null> = {};
      MARKETS.forEach((m, i) => {
        next[m.pda] = res[i];
      });
      setAccounts(next);
    } catch (e) {
      console.error("loadMarkets", e);
    }
  }, [client, pdas]);

  const loadPositions = useCallback(async () => {
    if (!client || !publicKey || MARKETS.length === 0) return;
    const next: Record<string, Position> = {};
    await Promise.all(
      MARKETS.map(async (m) => {
        const pda = new PublicKey(m.pda);
        const yesMint = client.yesMint(pda);
        const noMint = client.noMint(pda);
        const [y, n] = await Promise.all(
          [yesMint, noMint].map(async (mint) => {
            const ata = getAssociatedTokenAddressSync(mint, publicKey);
            try {
              const b = await connection.getTokenAccountBalance(ata);
              return Number(b.value.uiAmount ?? 0);
            } catch {
              return 0;
            }
          }),
        );
        next[m.pda] = { yes: y, no: n };
      }),
    );
    setPositions(next);
  }, [client, connection, publicKey]);

  useEffect(() => {
    loadMarkets();
    const t = setInterval(loadMarkets, 20000);
    return () => clearInterval(t);
  }, [loadMarkets]);

  useEffect(() => {
    loadPositions();
  }, [loadPositions]);

  useEffect(() => {
    fetchSpotPrices()
      .then(setSpot)
      .catch(() => undefined);
    const t = setInterval(() => {
      fetchSpotPrices()
        .then(setSpot)
        .catch(() => undefined);
    }, 60000);
    return () => clearInterval(t);
  }, []);

  const selected =
    view.kind === "market" ? MARKETS.find((m) => m.pda === view.pda) : undefined;
  const solLow = balances !== null && balances.sol < 0.003;

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand" onClick={() => setView({ kind: "list" })}>
          <span className="logo">◉</span> SolPredict
          <span className="tag">crypto price markets</span>
        </div>
        <div className="wallet">
          {status === "loading" || status === "funding" ? (
            <span className="muted">setting up your test wallet…</span>
          ) : publicKey ? (
            <>
              <span title={publicKey.toBase58()}>{shortAddr(publicKey.toBase58())}</span>
              <span className="pill">
                {balances ? `${balances.sol.toFixed(3)} SOL` : "…"} ·{" "}
                {balances ? `${balances.usdc.toFixed(0)} mUSDC` : "…"}
              </span>
              <button
                className="btn small"
                onClick={async () => {
                  await refresh();
                  setNotice("Balances refreshed.");
                }}
              >
                Refresh
              </button>
            </>
          ) : (
            <span className="muted">wallet unavailable</span>
          )}
        </div>
      </header>

      {error && (
        <div className="banner warn">
          Test funds: {error}. Trading needs devnet SOL + mUSDC — the pm-AMM
          faucet gives 1,000 mUSDC per wallet per hour; its SOL reserve is
          sometimes dry (a devnet-wide issue, not this app).
        </div>
      )}
      {solLow && !error && (
        <div className="banner warn">
          Your burner has mUSDC but almost no SOL for fees. The pm-AMM faucet
          SOL reserve is dry right now — try the official Solana faucet (
          <a href="https://faucet.solana.com" target="_blank" rel="noreferrer">
            faucet.solana.com
          </a>
          ) for devnet SOL, or wait and tap Refresh.
        </div>
      )}
      {notice && (
        <div className="banner" onClick={() => setNotice(null)}>
          {notice} <span className="muted">(tap to dismiss)</span>
        </div>
      )}

      <main>
        {view.kind === "list" ? (
          <>
            <section className="hero">
              <h1>Will BTC, SOL or ETH close above the line?</h1>
              <p>
                Binary YES/NO markets priced by the{" "}
                <a href="https://predict-pm-amm.dev" target="_blank" rel="noreferrer">
                  pm-AMM
                </a>{" "}
                (Paradigm&apos;s uniform AMM for outcome tokens) on Solana devnet. One
                tap to trade — your burner wallet is funded automatically, no
                extension needed. 2% swap fee, split 50/50 protocol / market
                creator.
              </p>
              <div className="spot">
                {Object.entries(ASSETS).map(([key, a]) => (
                  <span key={key} className="spot-item">
                    {a.symbol}{" "}
                    <b>{spot[key] ? fmtUsd(spot[key]) : "…"}</b>
                  </span>
                ))}
                <span className="muted">live via CoinGecko</span>
              </div>
            </section>

            {MARKETS.length === 0 ? (
              <div className="empty">
                <h2>No markets yet</h2>
                <p>
                  The first markets are being seeded on devnet. Check back in a
                  few minutes — or create one below.
                </p>
              </div>
            ) : (
              <div className="grid">
                {MARKETS.map((m) => {
                  const st = states[m.pda];
                  const pos = positions[m.pda];
                  return (
                    <article
                      key={m.pda}
                      className="card"
                      onClick={() => setView({ kind: "market", pda: m.pda })}
                    >
                      <div className="card-top">
                        <span className="asset">{m.asset}</span>
                        <span className="muted">{timeLeft(m.endTs)}</span>
                      </div>
                      <h2>{m.name}</h2>
                      <div className="price-row">
                        <span className="yes-price">
                          YES {st ? fmtPct(st.price) : "…"}
                        </span>
                        <span className="muted">NO {st ? fmtPct(1 - st.price) : "…"}</span>
                      </div>
                      <div className="card-foot">
                        <span className="muted">
                          strike {fmtUsd(m.strike)} · seed {m.seedUsdc} mUSDC
                        </span>
                        {pos && (pos.yes > 0 || pos.no > 0) && (
                          <span className="pill">
                            you: {pos.yes.toFixed(1)} YES / {pos.no.toFixed(1)} NO
                          </span>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            <section className="create">
              <button className="btn" onClick={() => setShowCreate((v) => !v)}>
                {showCreate ? "Hide market creator" : "+ Create a market"}
              </button>
              {showCreate && (
                <CreateMarket
                  client={client}
                  spot={spot}
                  onCreated={(m) => {
                    setNotice(
                      `Market created: ${m.name} — it will appear in the list after the next refresh.`,
                    );
                    loadMarkets();
                  }}
                />
              )}
            </section>

            <section className="explain">
              <h2>How it works</h2>
              <ol>
                <li>
                  <b>Price.</b> Each market is a YES/NO question about a crypto
                  closing price. The pm-AMM prices YES tokens from the pool
                  reserves — liquidity concentrates near 50% and decays as
                  expiry nears, so LPs don&apos;t bleed out at the extremes the
                  way a constant-product pool would.
                </li>
                <li>
                  <b>Trade.</b> Buy YES if you think the price closes above the
                  strike, NO if below. 1 YES = 1 mUSDC if you&apos;re right, 0 if
                  not. YES + NO always redeems 1:1 for mUSDC.
                </li>
                <li>
                  <b>Resolve.</b> At expiry the SolPredict oracle bot reads the
                  public CoinGecko price and resolves the market. Winners claim
                  1 mUSDC per winning token.
                </li>
              </ol>
              <p className="muted">
                Devnet only — mUSDC and SOL here have no real value. Markets are
                created by {shortAddr("H2WaFXEuSRY6PEHJvqaNEbF2bzR4TXLf85kWbL8jYEgZ")}{" "}
                (the builder wallet). Engine:{" "}
                <a href="https://predict-pm-amm.dev" target="_blank" rel="noreferrer">
                  pm-AMM
                </a>{" "}
                program <code>GV1F…TwN16y</code> ·{" "}
                <a href={APP_URL} target="_blank" rel="noreferrer">
                  reference app
                </a>
              </p>
            </section>
          </>
        ) : (
          selected && (
            <MarketDetail
              market={selected}
              account={accounts[selected.pda] ?? null}
              state={states[selected.pda]}
              position={positions[selected.pda] ?? { yes: 0, no: 0 }}
              client={client}
              balances={balances}
              spot={spot[selected.asset]}
              onBack={() => setView({ kind: "list" })}
              onTraded={() => {
                loadMarkets();
                loadPositions();
                refresh();
              }}
              onNotice={setNotice}
            />
          )
        )}
      </main>

      <footer className="muted">
        SolPredict · built for the Solana Perps &amp; Prediction Markets hackathon
        (Dec 2026) · devnet only, play money ·{" "}
        <a href="https://github.com/cariuang15/solpredict" target="_blank" rel="noreferrer">
          source on GitHub
        </a>
      </footer>
    </div>
  );
}

function MarketDetail(props: {
  market: RegistryMarket;
  account: MarketAccount | null;
  state: MarketState | undefined;
  position: Position;
  client: ReturnType<typeof useBurnerWallet>["client"];
  balances: { sol: number; usdc: number } | null;
  spot: number | undefined;
  onBack: () => void;
  onTraded: () => void;
  onNotice: (s: string) => void;
}) {
  const { market, account, state, position, client, balances, spot } = props;
  const [side, setSide] = useState<"yes" | "no">("yes");
  const [amount, setAmount] = useState("5");
  const [busy, setBusy] = useState(false);
  const [lastSig, setLastSig] = useState<string | null>(null);

  const direction: SwapDirection = side === "yes" ? "usdcToYes" : "usdcToNo";
  const quote = useMemo(() => {
    if (!account || !state || state.resolved || state.expired) return null;
    const amt = Math.floor(Number(amount || 0) * MICRO);
    if (!amt || amt <= 0) return null;
    try {
      return quoteSwap(account, direction, amt);
    } catch {
      return null;
    }
  }, [account, state, amount, direction]);

  const ladder = useMemo(() => {
    if (!account || !state || state.resolved || state.expired) return [];
    return [5, 10, 25].map((n) => {
      try {
        const q = quoteSwap(account, "usdcToYes", n * MICRO);
        return { n, out: q.out / MICRO };
      } catch {
        return { n, out: 0 };
      }
    });
  }, [account, state]);

  async function trade() {
    if (!client || !quote) return;
    setBusy(true);
    try {
      const amt = Math.floor(Number(amount) * MICRO);
      const sig = await client.send.swap(
        new PublicKey(market.pda),
        direction,
        amt,
        minOutput(quote),
      );
      setLastSig(sig);
      props.onNotice(`Bought ${quote.out / MICRO} ${side.toUpperCase()} — tx confirmed.`);
      props.onTraded();
    } catch (e) {
      props.onNotice(`Trade failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  async function sellAll() {
    if (!client) return;
    const held = side === "yes" ? position.yes : position.no;
    if (held <= 0) return;
    setBusy(true);
    try {
      const dir: SwapDirection = side === "yes" ? "yesToUsdc" : "noToUsdc";
      const amt = Math.floor(held * MICRO);
      if (!account) return;
      const q = quoteSwap(account, dir, amt);
      const sig = await client.send.swap(
        new PublicKey(market.pda),
        dir,
        amt,
        minOutput(q),
      );
      setLastSig(sig);
      props.onNotice(`Sold ${held.toFixed(2)} ${side.toUpperCase()} for ~${(q.out / MICRO).toFixed(2)} mUSDC.`);
      props.onTraded();
    } catch (e) {
      props.onNotice(`Sell failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  async function claim() {
    if (!client) return;
    setBusy(true);
    try {
      const sig = await client.send.claimWinnings(new PublicKey(market.pda));
      setLastSig(sig);
      props.onNotice("Winnings claimed — 1 mUSDC per winning token.");
      props.onTraded();
    } catch (e) {
      props.onNotice(`Claim failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  async function redeem() {
    if (!client) return;
    const n = Math.min(position.yes, position.no);
    if (n <= 0) return;
    setBusy(true);
    try {
      const sig = await client.send.redeemPair(
        new PublicKey(market.pda),
        Math.floor(n * MICRO),
      );
      setLastSig(sig);
      props.onNotice(`Redeemed ${n.toFixed(2)} YES+NO pairs for ${n.toFixed(2)} mUSDC.`);
      props.onTraded();
    } catch (e) {
      props.onNotice(`Redeem failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  const winner = state?.winner;
  const heldWinning = winner === "yes" ? position.yes : winner === "no" ? position.no : 0;
  const canTrade = !!client && !!state && !state.resolved && !state.expired && (balances?.sol ?? 0) >= 0.001;

  return (
    <div>
      <button className="btn small" onClick={props.onBack}>
        ← All markets
      </button>
      <h1 className="detail-title">{market.name}</h1>
      <p className="muted">{resolutionRule(market)}</p>
      <div className="detail-grid">
        <div className="panel">
          <div className="stat-row">
            <div>
              <div className="stat-label">YES price</div>
              <div className="stat-big">{state ? fmtPct(state.price) : "…"}</div>
            </div>
            <div>
              <div className="stat-label">NO price</div>
              <div className="stat-big">{state ? fmtPct(1 - state.price) : "…"}</div>
            </div>
            <div>
              <div className="stat-label">Spot {market.asset}</div>
              <div className="stat-big">{spot ? fmtUsd(spot) : "…"}</div>
            </div>
            <div>
              <div className="stat-label">Ends</div>
              <div className="stat-big">{timeLeft(market.endTs)}</div>
            </div>
          </div>
          {winner && (
            <div className="banner">
              Resolved: <b>{winner.toUpperCase()}</b> won. 1 {winner.toUpperCase()} = 1
              mUSDC.
            </div>
          )}
          <h3>What a buy does to the price</h3>
          <table className="ladder">
            <thead>
              <tr>
                <th>Buy YES with</th>
                <th>You get</th>
              </tr>
            </thead>
            <tbody>
              {ladder.map((r) => (
                <tr key={r.n}>
                  <td>{r.n} mUSDC</td>
                  <td>~{r.out.toFixed(2)} YES</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted small">
            Quotes from the pm-AMM curve, 2% fee included. Liquidity decays as
            expiry nears — the pool is designed to lose value uniformly, not all
            at once.
          </p>
          <p className="muted small">
            Market account:{" "}
            <a href={solscanAccountUrl(market.pda)} target="_blank" rel="noreferrer">
              {shortAddr(market.pda)}
            </a>{" "}
            · id {market.id} ·{" "}
            <a
              href={`${APP_URL}/market/${market.id}`}
              target="_blank"
              rel="noreferrer"
            >
              open in reference app
            </a>
          </p>
        </div>

        <div className="panel">
          <h3>Trade</h3>
          <div className="side-toggle">
            <button
              className={side === "yes" ? "btn yes active" : "btn yes"}
              onClick={() => setSide("yes")}
            >
              YES {state ? fmtPct(state.price) : ""}
            </button>
            <button
              className={side === "no" ? "btn no active" : "btn no"}
              onClick={() => setSide("no")}
            >
              NO {state ? fmtPct(1 - state.price) : ""}
            </button>
          </div>
          <label className="field">
            Amount (mUSDC)
            <input
              type="number"
              min="0"
              step="1"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <div className="quote">
            {quote ? (
              <>
                You get ~<b>{(quote.out / MICRO).toFixed(2)} {side.toUpperCase()}</b>{" "}
                (fee {(quote.fee / MICRO).toFixed(2)} mUSDC, avg{" "}
                {(quote.avgPrice * 100).toFixed(1)}¢ per token)
              </>
            ) : (
              <span className="muted">Enter an amount for a quote.</span>
            )}
          </div>
          <button className="btn primary" disabled={!canTrade || !quote || busy} onClick={trade}>
            {busy ? "Confirming…" : `Buy ${side.toUpperCase()}`}
          </button>
          {!canTrade && (
            <p className="muted small">
              {state?.resolved || state?.expired
                ? "This market is closed."
                : (balances?.sol ?? 0) < 0.001
                  ? "You need a little devnet SOL for fees first."
                  : "Connect a wallet to trade."}
            </p>
          )}
          {lastSig && (
            <p className="small">
              Last tx:{" "}
              <a href={solscanTxUrl(lastSig)} target="_blank" rel="noreferrer">
                {shortAddr(lastSig)}
              </a>
            </p>
          )}

          <h3>Your position</h3>
          <p>
            {position.yes.toFixed(2)} YES · {position.no.toFixed(2)} NO
          </p>
          <div className="row">
            <button
              className="btn small"
              disabled={busy || (side === "yes" ? position.yes : position.no) <= 0}
              onClick={sellAll}
            >
              Sell all {side.toUpperCase()}
            </button>
            <button
              className="btn small"
              disabled={busy || Math.min(position.yes, position.no) <= 0}
              onClick={redeem}
            >
              Redeem pairs
            </button>
            <button
              className="btn small"
              disabled={busy || !winner || heldWinning <= 0}
              onClick={claim}
            >
              Claim winnings
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function CreateMarket(props: {
  client: ReturnType<typeof useBurnerWallet>["client"];
  spot: Record<string, number>;
  onCreated: (m: { name: string }) => void;
}) {
  const [asset, setAsset] = useState<AssetKey>("SOL");
  const [strike, setStrike] = useState("");
  const [days, setDays] = useState("3");
  const [seed, setSeed] = useState("50");
  const [busy, setBusy] = useState(false);

  const spotPrice = props.spot[asset];
  const name =
    strike && Number(strike) > 0
      ? `Will ${asset} close above $${Number(strike).toLocaleString("en-US")} on ${new Date(
          Date.now() + Number(days || 0) * 86400000,
        ).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}?`
      : "";

  async function create() {
    if (!props.client || !name) return;
    setBusy(true);
    try {
      const res = await props.client.send.createMarket({
        name,
        durationSecs: Math.floor(Number(days) * 86400),
        initialPriceBps: 5000,
        depositUsdc: Number(seed),
      });
      props.onCreated({ name });
      console.log("created market", res);
    } catch (e) {
      props.onCreated({ name: `Create failed: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel create-form">
      <p className="muted">
        Creates a binary market on the pm-AMM, seeded at 50% with your mUSDC.
        You become its resolution authority — resolve it after expiry from the
        market page (or the oracle bot, if the rule is a price close).
      </p>
      <div className="form-row">
        <label className="field">
          Asset
          <select value={asset} onChange={(e) => setAsset(e.target.value as AssetKey)}>
            {(Object.keys(ASSETS) as AssetKey[]).map((k) => (
              <option key={k} value={k}>
                {ASSETS[k].name} ({k})
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Strike (USD){spotPrice ? ` — spot ${fmtUsd(spotPrice)}` : ""}
          <input
            type="number"
            min="0"
            step="any"
            value={strike}
            placeholder={spotPrice ? String(Math.ceil(spotPrice * 1.05)) : "e.g. 60"}
            onChange={(e) => setStrike(e.target.value)}
          />
        </label>
        <label className="field">
          Duration (days)
          <input
            type="number"
            min="1"
            max="30"
            value={days}
            onChange={(e) => setDays(e.target.value)}
          />
        </label>
        <label className="field">
          Seed liquidity (mUSDC)
          <input
            type="number"
            min="10"
            value={seed}
            onChange={(e) => setSeed(e.target.value)}
          />
        </label>
      </div>
      <p className="preview">
        {name ? <>Market: “{name}”</> : "Fill in a strike to preview the market name."}
      </p>
      <button
        className="btn primary"
        disabled={!props.client || !name || busy}
        onClick={create}
      >
        {busy ? "Creating…" : "Create market"}
      </button>
    </div>
  );
}
