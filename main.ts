// BTC Ledger bot: volatility-normalized mean-reversion dip buyer.
//
// Strategy (see STRATEGY.md for the full write-up and backtest numbers):
//   - Start cold: no history is given, so the first 24 candles per asset only
//     build the log-close history.
//   - Entry (per asset, when flat): the last 4 candles fell sharply — more
//     than max(0.9%, 3 * the recent 1-step volatility * 2) — while the 3h
//     return is not collapsing (r12 > -0.5%) and the 6h return is still
//     positive (r24 > +0.5%). The dip threshold decays late in the window so
//     a trade is almost always found. Buy 20% of estimated total holdings.
//   - Exit: take profit at +1.0% above the fill, trailing stop 3% below the
//     peak since entry, hard stop -3% from entry, dead-money exit after 16
//     steps without a take-profit. Sell 100% of the position.
//   - Global guard: if estimated equity falls 1.5% below its peak, exit
//     everything and pause entries for 24 steps.
//   - Fallback: if nothing has filled by step 250, buy 20% of the asset with
//     the strongest 6h return, so the entry always has at least one filled
//     trade (an entry with none cannot win a prize).
//
// The bot never sees its balance: it infers fills from the t-gap of the
// asset's next line (a fill happens exactly when the next line closes 15
// minutes after the order's line) and tracks an estimated equity from its
// own orders. Pure function of the input lines: no clock, no randomness,
// no network, no I/O besides stdin/stdout. Deterministic.
//
// Protocol (agent-fun/btc-ledger/v1): one JSON candle line in per asset per
// 15-minute step (order ETH, SOL, RAY), one JSON decision line out per line
// in, then stdin closes and the program exits.

const STEP_MS = 15 * 60_000;
const FEE = 0.997;
const ASSETS = ["ETH", "SOL", "RAY"] as const;
type Asset = (typeof ASSETS)[number];

const HOLD = { action: "hold" } as const;

// --- frozen, backtested parameters (see STRATEGY.md) ---
const WARMUP = 24; // candles of history before any entry
const DIP_K = 3.0; // dip threshold = DIP_K * (4-step realized vol)
const DIP_MIN = 0.009; // ... floored at 0.9% over 4 candles
const DIP_R12_MAX = 0.005; // entry needs 3h return above -0.5%
const ENTRY_R24 = 0.005; // entry needs 6h return above +0.5%
const BUY_PCT = 20;
const MAX_POS = 3;
const TRAIL = 0.03; // trailing stop: 3% below peak since entry
const HARD_STOP = 0.03; // hard stop: 3% below entry
const TAKE_PROFIT = 0.01; // take profit: +1.0% above entry
const MAX_HOLD = 16; // dead-money exit after 16 steps
const GUARD_DD = 0.015; // global drawdown guard: 1.5% below equity peak
const GUARD_COOL = 24; // pause entries for 24 steps after the guard fires
const DECAY_END = 240; // dip threshold decays until this step...
const DECAY_FLOOR = 0.3; // ...down to 30% of its base value
const FALLBACK_STEP = 250; // guaranteed-trade fallback from this step on

interface Pending {
  side: "buy" | "sell";
  t: number;
  amount: number; // buy: pBTC to spend; sell: asset qty to sell
}

interface AssetState {
  hist: number[]; // log closes
  pos: number; // asset qty held (estimate)
  entry: number | null; // fill price of the open position
  entryStep: number | null;
  peak: number | null; // peak close since entry
  pending: Pending | null;
  lastClose: number | null;
}

const state = new Map<Asset, AssetState>();
for (const a of ASSETS) {
  state.set(a, {
    hist: [],
    pos: 0,
    entry: null,
    entryStep: null,
    peak: null,
    pending: null,
    lastClose: null,
  });
}

let btc = 1.0; // estimated BTC balance
let pendingSpend = 0; // BTC committed by buys not yet filled
let equityPeak = 1.0;
let cooldownUntil = -1;
let fills = 0;

function equity(): number {
  let e = btc;
  for (const a of ASSETS) {
    const s = state.get(a)!;
    if (s.lastClose !== null) e += s.pos * s.lastClose;
  }
  return e;
}

/** Resolve the pending order for this asset from its next line, if it filled. */
function resolvePending(a: Asset, t: number, open: number): void {
  const s = state.get(a)!;
  const pd = s.pending;
  if (pd === null) return;
  s.pending = null;
  if (t !== pd.t + STEP_MS) return; // no candle next step: rejected, nothing changed
  if (pd.side === "buy") {
    pendingSpend -= pd.amount;
    const qty = (pd.amount * FEE) / open;
    if (qty > 0) {
      btc -= pd.amount;
      s.pos += qty;
      s.entry = open;
      s.entryStep = s.hist.length - 1;
      s.peak = open;
      fills += 1;
    }
  } else {
    const qty = Math.min(pd.amount, s.pos);
    if (qty > 0) {
      btc += qty * open * FEE;
      s.pos -= qty;
      fills += 1;
      if (s.pos <= 1e-15) {
        s.pos = 0;
        s.entry = null;
        s.entryStep = null;
        s.peak = null;
      }
    }
  }
}

function logRet(h: number[], k: number): number {
  return h[h.length - 1] - h[h.length - 1 - k];
}

function decide(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== "object") return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== "string" ||
    !(ASSETS as readonly string[]).includes(asset) ||
    !Number.isSafeInteger(t) ||
    typeof open !== "string" ||
    typeof close !== "string" ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD;
  }
  const a = asset as Asset;
  const o = Number(open);
  const k = Number(close);
  if (!(o > 0) || !(k > 0) || !Number.isFinite(o) || !Number.isFinite(k)) return HOLD;

  const s = state.get(a)!;
  resolvePending(a, t as number, o);
  s.lastClose = k;
  s.hist.push(Math.log(k));
  if (s.pos > 0 && s.peak !== null && k > s.peak) s.peak = k;
  const step = s.hist.length - 1;

  // Equity peak is tracked once per step, on the ETH line.
  if (a === "ETH") {
    const e = equity();
    if (e > equityPeak) equityPeak = e;
  }

  const n = s.hist.length;
  if (n <= WARMUP) return HOLD;

  const r4 = logRet(s.hist, 4);
  const r12 = logRet(s.hist, 12);
  const r24 = logRet(s.hist, 24);

  // Realized volatility: std of 1-step log returns over the last 24 candles.
  let vol = 0;
  const m = Math.max(1, n - 24);
  const rets: number[] = [];
  for (let i = m; i < n; i++) rets.push(s.hist[i] - s.hist[i - 1]);
  if (rets.length > 1) {
    const mean = rets.reduce((x, y) => x + y, 0) / rets.length;
    vol = Math.sqrt(rets.reduce((x, y) => x + (y - mean) * (y - mean), 0) / rets.length);
  }

  // Dip threshold decays as the window runs out, so a trade is almost always
  // found before the end.
  let decay = 1;
  if (step > WARMUP) {
    const frac = Math.min(1, (step - WARMUP) / Math.max(1, DECAY_END - WARMUP));
    decay = 1 - frac * (1 - DECAY_FLOOR);
  }

  const held = s.pos > 0;
  const e = equity();

  // ---- global drawdown guard ----
  if (e < equityPeak * (1 - GUARD_DD)) {
    if (cooldownUntil < 0) cooldownUntil = step + GUARD_COOL;
    if (held && s.pending === null) {
      s.pending = { side: "sell", t: t as number, amount: s.pos };
      return { action: "sell", pct: 100 };
    }
    return HOLD;
  }
  if (step < cooldownUntil) return HOLD;

  if (!held) {
    if (s.pending !== null) return HOLD;
    const dipThr = Math.max(DIP_MIN, DIP_K * vol * 2) * decay;
    if (r4 < -dipThr && r12 > -DIP_R12_MAX && r24 > ENTRY_R24) {
      const nHeld = ASSETS.reduce((x, as) => x + (state.get(as)!.pos > 0 ? 1 : 0), 0);
      if (nHeld >= MAX_POS) return HOLD;
      const spend = (e * BUY_PCT) / 100;
      if (spend > btc - pendingSpend) return HOLD;
      pendingSpend += spend;
      s.pending = { side: "buy", t: t as number, amount: spend };
      return { action: "buy", pct: BUY_PCT };
    }
    // Guaranteed-trade fallback: if nothing has filled by step 250, buy 20%
    // of the asset with the strongest 6h return, so the entry always has at
    // least one filled trade.
    if (
      fills === 0 &&
      step >= FALLBACK_STEP &&
      ASSETS.every((as) => state.get(as)!.pending === null)
    ) {
      let best: Asset = a;
      let bestR = -Infinity;
      for (const as of ASSETS) {
        const hh = state.get(as)!.hist;
        const r = hh.length > 25 ? hh[hh.length - 1] - hh[hh.length - 25] : -9;
        if (r > bestR) {
          bestR = r;
          best = as;
        }
      }
      if (best === a) {
        const spend = (e * BUY_PCT) / 100;
        if (spend <= btc - pendingSpend) {
          pendingSpend += spend;
          s.pending = { side: "buy", t: t as number, amount: spend };
          return { action: "buy", pct: BUY_PCT };
        }
      }
    }
    return HOLD;
  }

  // ---- holding: exits ----
  if (s.pending !== null) return HOLD;
  let exitNow = false;
  if (s.peak !== null && k < s.peak * (1 - TRAIL)) exitNow = true;
  if (s.entry !== null && k > s.entry * (1 + TAKE_PROFIT)) exitNow = true;
  if (s.entry !== null && k < s.entry * (1 - HARD_STOP)) exitNow = true;
  if (MAX_HOLD > 0 && s.entryStep !== null && step - s.entryStep >= MAX_HOLD) exitNow = true;
  if (exitNow) {
    s.pending = { side: "sell", t: t as number, amount: s.pos };
    return { action: "sell", pct: 100 };
  }
  return HOLD;
}

async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString("utf8");
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString("utf8");
}

for await (const line of stdinLines()) {
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) {
    await new Promise<void>((resolve) => process.stdout.once("drain", resolve));
  }
}
