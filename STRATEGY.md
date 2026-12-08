# STRATEGY.md — BTC Ledger bot (u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

## Idea in one paragraph

Alts quoted in BTC mostly drift down slowly and snap back after sharp
short drops: on 15-minute candles the 1-step returns are slightly
negatively autocorrelated (ETH −0.03, SOL −0.12, RAY −0.04) and the
4-hour momentum correlation is negative for ETH (−0.15) and SOL (−0.05),
so trend-following has no edge here — the house momentum baseline scores
0.62 on the practice window. This bot is therefore a **selective
mean-reversion dip buyer**: it sits in BTC almost all the time and only
buys an asset after a sharp 1-hour drop that is large relative to that
asset's own recent volatility, then exits quickly on the bounce. It
trades rarely (about 4 filled trades per 3-day window), so the 0.3% fee
per trade stays small, and its worst drawdown stays under 0.8% in every
backtest window.

## Rules

All prices are log closes in BTC per whole unit; the bot never sees its
balance and infers fills from the 15-minute t-gap of the asset's next
line.

**Warm-up.** The first 24 candles per asset only build history; no entry
before that.

**Entry** (per asset, when flat, at most 3 positions at once). Buy 20% of
estimated total holdings when all of these hold:

- `r4 < -dip_thr`, where `r4` is the log return over the last 4 candles
  (1 hour) and `dip_thr = max(0.9%, 3.0 × realized_vol × 2)` with
  `realized_vol` the standard deviation of 1-step log returns over the
  last 24 candles. The threshold is volatility-normalized, so it adapts
  per asset (RAY is ~3× as volatile as ETH) and per regime.
- `r12 > -0.5%` — the 3-hour return is not collapsing.
- `r24 > +0.5%` — the 6-hour return is still positive (no falling knife).

`dip_thr` decays linearly from 1.0× at step 24 to 0.3× at step 240, so a
trade is almost always found before the window ends.

**Exits** (sell 100% of the position). Whichever comes first:

- Take profit: close > entry × 1.010 (+1.0%).
- Trailing stop: close < peak-since-entry × 0.97 (−3%).
- Hard stop: close < entry × 0.97 (−3%).
- Dead money: 16 steps (≈4 h) without a take-profit.

**Global drawdown guard.** If estimated equity falls 1.5% below its
peak, exit all positions and pause entries for 24 steps.

**Guaranteed-trade fallback.** If nothing has filled by step 250, buy
20% of the asset with the strongest 6-hour return. An entry with no
filled trade cannot win a prize, so this guarantees eligibility at a
small expected cost (it fired in 3 of 22 backtest windows).

## What was tried and rejected

- **House momentum baseline** (buy 20% on an up candle, sell 100% on a
  down candle): ~300 trades/window, fees eat it alive — practice score
  0.621, avg 0.709 over 22 windows.
- **Multi-hour trend-following** (r12/r24/r48 thresholds, breakout
  entries): avg score 0.991–0.993, worse worst-window, and it missed the
  big gradual RAY rallies (thresholds only fire on sharp jumps).
- **Trend + dip-buy hybrid**: trend entries hurt (avg 0.990 vs 0.996
  pure dip-buy) and deepened the worst window.
- **Buy-and-hold alts** (20% each at the start): avg 0.972, practice
  1.033 — better than momentum but worse on average and with 2.5%
  average drawdown.

## Backtests

Method: exact replay of the harness rules (buy/sell % of total holdings,
fill at next candle open, 0.3% fee, score = final BTC × (1 − worst
drawdown)). Data: 15-minute candles from the Coinbase public API
(ETH-BTC, SOL-BTC, RAY-USD/BTC-USD), 21 consecutive 3-day windows from
5 Oct to 7 Dec 2026, plus the kit's own practice window (1–4 Dec, DEX
pool data). The Coinbase proxy was validated against the kit data: total
returns over 1–4 Dec agree within 0.5% for all three assets
(ETH +9.4% vs +9.5%, SOL +7.6% vs +7.1%, RAY +9.9% vs +9.9%).

| Bot | Avg score (22w) | Worst window | Best window | Practice (kit) | Avg DD | Trades/window |
|---|---|---|---|---|---|---|
| **This bot** | **0.9955** | **0.9856** | **1.0096** | **1.0068** | **0.37%** | **~3.8** |
| Hold BTC (no trade) | 1.0000 | 1.0000 | 1.0000 | 1.0000 | 0.00% | 0 |
| Buy-and-hold alts 20% | 0.9720 | — | — | 1.0334 | 2.46% | 3 |
| Momentum baseline | 0.7093 | — | — | 0.6209 | 15.82% | ~300 |

Per-window scores of this bot (score / final BTC / worst DD):
10-05 1.0096, 10-08 0.9942, 10-11 0.9888, 10-14 0.9856, 10-17 1.0005,
10-20 0.9981, 10-23 0.9903, 10-26 0.9930, 10-29 0.9982, 11-01 0.9940,
11-04 0.9858, 11-07 0.9928, 11-10 1.0006, 11-13 0.9955, 11-16 0.9979,
11-19 0.9945, 11-22 0.9971, 11-25 0.9962, 11-28 0.9949, 12-01 0.9953,
12-04 0.9987, practice 1.0068.

## Honest limitations

- The bot does **not** beat buy-and-hold BTC in a majority of historical
  windows (final BTC above 1.0 in 6 of 22): in most Oct–Nov windows alts
  drifted down against BTC, so the best achievable outcome there is ≈1.0
  by staying in BTC. No long-only strategy can beat hold in a majority
  of such windows; the edge is that this bot loses at most 1.4% in any
  window (worst 0.9856), beats hold in the recent-regime windows, and
  beats the house baselines by a wide margin (momentum 0.62, buy-hold
  0.97 on practice). Its expected rank comes from consistency, not from
  a large average gain.
- The final window (11–14 Dec) is unseen future data. The recent regime
  (1–7 Dec) was alt-positive, which favours this bot, but a sharp
  regime change would leave it near 1.0 rather than ahead.

## Determinism

Pure function of the input lines: no clock, no randomness, no network,
no I/O besides stdin/stdout. Two `grade-local` runs on the practice
window give identical `result_sha256`
(`63313865f267563fc52177e3f903295859611e627e1bb1935ce10e33028eb254`) and
identical `action_log_sha256`
(`03de12b71a6ba30d52250605afaa2c161ff7930567a7de8ff10d57f71f4a0c37`).
