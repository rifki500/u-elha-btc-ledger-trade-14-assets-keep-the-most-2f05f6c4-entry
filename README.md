[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/rifki500/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4-entry/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/rifki500/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4-entry/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

# BTC Ledger bot — volatility-normalized mean-reversion dip buyer

Entry for make.fun bounty `u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4`
("BTC Ledger: Trade 3 Assets, Keep the Most BTC"). Model-free, deterministic,
no network, no secrets.

## What it does

Starts with 1 BTC of paper money and trades ETH, SOL and RAY against BTC
on 15-minute candles. It sits in BTC most of the time and only buys after
a sharp 1-hour drop that is large relative to the asset's own recent
volatility, exiting quickly on the bounce (+1% take-profit, 3% trailing
stop, 3% hard stop, 16-step dead-money exit), with a 1.5% global
drawdown guard and a guaranteed-trade fallback near the end of the
window. Full rules, parameters and backtest results: [STRATEGY.md](STRATEGY.md).

## Run

```sh
node main.ts   # node 22+, reads candle lines on stdin, writes one decision per line on stdout
```

## Local grade (practice window, 1–4 Dec 2026)

From the unpacked kit directory:

```sh
node cli/makefun.mjs grade-local --kit . --bot <path-to-this-repo> --driver process
```

Result: **score 1.006833264457 BTC, final 1.010346718431 BTC, worst
drawdown 0.3477%, 15 trades, 0 rejected** — vs hold 1.0000 and the house
momentum baseline 0.6209 on the same window. Two runs give identical
`result_sha256`, i.e. the bot is deterministic.

## Backtests (22 three-day windows, Oct–Dec 2026)

Average score 0.9955, worst window 0.9856, best 1.0096, average worst
drawdown 0.37%, ~3.8 trades per window. See STRATEGY.md for the
per-window table and the methodology (Coinbase public 15m candles,
validated against the kit's own practice data within 0.5%).

## License

MIT — see [LICENSE](LICENSE).
