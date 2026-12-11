# STRATEGY.md — "Slow Trend Rider"

Paper-trading bot for make.fun's **BTC Ledger: Trade 14 Assets, Keep the Most
BTC**. Starts with 1 BTC of paper money and trades ETH, SOL and RAY quoted in
BTC on 15-minute candles. Every trade pays a 0.3% fee and fills at the next
candle's open. Score = final BTC × (1 − worst drawdown), so protecting the
equity curve matters as much as growing it.

## Idea in one line

Only ride **broad, multi-hour uptrends** (at least 2 of the 3 assets trending
together), enter once with size, exit fast on reversal — and stay in BTC the
rest of the time.

## Rules

**State.** The bot mirrors the ledger exactly (cash, positions, pending fills,
all in integer pBTC), so it always knows total holdings E and never asks for
more than it can spend. Deterministic: no randomness, no clock, no network.

**Warm-up.** No trades in the first 48 steps (EMA + 48-step returns need
history).

**Entry (per asset, 60% of E).** All of these must hold:

- EMA(8) above EMA(32) of log closes, separation > 0.3%;
- 48-step (12h) log return above a per-asset bar — ETH 1.5%, SOL 2.0%,
  RAY 3.0% (bars scale with each asset's 15-minute noise: 31 / 37 / 46 bp);
- 12-step return positive;
- **broad confirmation:** at least 2 of the 3 assets trend at the same time
  (a single asset's jump can be noise — RAY alone printed +4.5% in a flat
  practice window, then reversed);
- **fresh confirmation:** the trend confirmed within the last 12 steps
  (no chasing an already-extended trend);
- no drawdown-guard pause, no post-loss cooldown, and not in the last
  12 steps of the window (a position opened there cannot earn back its
  0.6% round-trip fee before the forced closing sale).

**Pyramid.** While already > 1% in profit and the 48-step return exceeds 6%,
add 25% of E once, while the position is under 70% of E.

**Exits (full, 100%).** Whichever fires first:

- 3-step return below −0.8% (ETH/SOL) / −1.2% (RAY);
- 12-step return below −1.5% / −2.0%;
- EMA separation below −0.5%;
- trailing stop: price gives back 1.2% (1.8% RAY) from its peak since entry.

**Mild exit.** Close slips below the fast EMA(8): sell 25% of E (about half
the position) now, the rest on the full signal.

**Drawdown guard.** If equity falls > 1.5% below its peak, exit everything
and pause entries for 24 steps. The peak resets at the trigger so the guard
cannot latch forever on an old peak while the bot sits flat.

**Loss discipline.** Every exit is scored net of both fees. Two losing round
trips in a row on one asset pause its entries for 24 steps; any exit pauses
re-entry for 12 steps (stops buy–sell–buy churn). Exit checks run before
pyramid buys, so the bot never adds to a position on a step its exit signal
is already true.

## Practice-window validation (kit, `grade-local --driver process`)

| Window | Score (BTC) | Final BTC | Worst DD | Trades |
|--------|-----------:|----------:|---------:|-------:|
| Full, 1–4 Dec (288 steps) | **1.027742** | 1.044775 | 1.63% | 4 |
| Sub-window 1 (steps 0–95) | 1.000000 | 1.000000 | 0.00% | 0 |
| Sub-window 2 (steps 96–191) | 1.000000 | 1.000000 | 0.00% | 0 |
| Sub-window 3 (steps 192–287) | 1.004928 | 1.020391 | 1.52% | 7 |

Baselines on the same window: hold = 1.000000 BTC (0 trades, no prize);
momentum = 0.620892 BTC (440 trades, 21.2% drawdown — overtrading destroys
it). Dev-top entry at the time of building scored ≈ 1.0083 BTC.

Runtime ≈ 0.23 s locally for the full window (limit 300 s). Two runs give
byte-identical decisions (deterministic).

## What the bot does NOT do (honest limits)

- **It does not trade flat markets.** Both flat sub-windows score exactly
  1.000000 — the bot stays in BTC and loses nothing. The median sub-window
  is therefore 1.000000, not above it: the edge lives entirely in broad
  rallies, and there was exactly one in the practice window.
- **It makes few trades (4 in the full window).** That is deliberate: a
  mean-reversion variant built alongside this one (Bollinger dip-buying,
  24 trades) scored **lower** — 1.004485 full, 0.992895 / 0.980827 in the
  flat windows — because 15-minute noise has no reliable mean reversion
  after the 0.6% round-trip fee. Forcing trade count up costs score.
- **Practice does not predict the final.** The final window (11–14 Dec) is
  unseen. If it has no broad rally, this bot scores ≈ 1.000000 with no
  trades and no prize; if it has one, the bot rides it with the rules above.
  That asymmetry — never lose in chop, ride the rally when it comes — is
  the design, not an accident.
