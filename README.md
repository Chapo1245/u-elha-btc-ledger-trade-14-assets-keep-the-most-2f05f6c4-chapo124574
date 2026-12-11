# BTC Ledger bot — Slow Trend Rider

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/Chapo1245/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4-chapo124574/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/Chapo1245/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4-chapo124574/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A deterministic Node 22 paper-trading bot for the [make.fun BTC Ledger bounty](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4): it starts with 1 BTC of paper money and trades ETH, SOL and RAY quoted in BTC on 15-minute candles. Score = final BTC × (1 − worst drawdown).

## Strategy

**Slow Trend Rider** — only ride broad, multi-hour uptrends, exit fast on reversal, stay in BTC the rest of the time. See [STRATEGY.md](STRATEGY.md) for the full rules.

- **Entry:** EMA(8) > EMA(32) with > 0.3% separation, 48-step return above a per-asset bar (ETH 1.5% / SOL 2.0% / RAY 3.0%), 12-step return positive, **at least 2 of 3 assets trending together**, and confirmation fresh (≤ 12 steps). Size 60% of total holdings.
- **Exits:** 3-step / 12-step reversal thresholds, EMA cross down, or a 1.2% trailing stop (1.8% RAY); close below EMA(8) scales out half the position first.
- **Guards:** 1.5% equity drawdown guard (exit all, pause 24 steps), 12-step re-entry pause after any exit, 24-step pause after 2 consecutive losing round trips, no entries in the last 12 steps.

## Practice-window results (kit harness, `grade-local --driver process`)

| Window | Score (BTC) | Final BTC | Worst DD | Trades |
|--------|-----------:|----------:|---------:|-------:|
| Full, 1–4 Dec (288 steps) | **1.027742** | 1.044775 | 1.63% | 4 |
| Sub-window 1 (steps 0–95) | 1.000000 | 1.000000 | 0.00% | 0 |
| Sub-window 2 (steps 96–191) | 1.000000 | 1.000000 | 0.00% | 0 |
| Sub-window 3 (steps 192–287) | 1.004928 | 1.020391 | 1.52% | 7 |

Baselines on the same window: hold 1.000000 BTC, momentum 0.620892 BTC (440 trades). Runtime ≈ 0.23 s for the full window (limit 300 s); two runs give identical decisions.

## Run

`main.ts` (Node 22, stdlib only) reads one JSON candle per line on stdin and answers each line with exactly one decision before the next line arrives:

```json
{"action":"hold"}
{"action":"buy","pct":60}
{"action":"sell","pct":100}
```

## Files

- `main.ts` — the bot (entrypoint)
- `STRATEGY.md` — strategy, parameters, validation, honest limits
- `LICENSE` — MIT
