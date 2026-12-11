// BTC Ledger bot — "Slow Trend Rider"
// Trend-following on BTC-quoted 15m closes with a drawdown guard.
// Fresh design from the brief + RULES.txt. No baselines read.
// Decisions: buy/sell/hold per line, pct = % of total holdings E.
// The bot mirrors the ledger (cash, positions, pending fills) so it always
// knows E and never asks for more than it can spend.
const SCALE = 10n ** 12n;
const FEE_NUM = 9970n;
const FEE_DEN = 10000n;
const ASSETS = ["ETH", "SOL", "RAY"];

function value(q, p) {
  return (q * p) / SCALE;
}

// ---- per-asset price state ----
const st = {};
for (const a of ASSETS) {
  st[a] = {
    closes: [], // log closes (Number)
    emaF: null, // span 8
    emaS: null, // span 32
    entryLog: 0, // log price at entry
    peakLog: 0, // highest log close since entry (trailing stop)
    reentryArmed: true, // false after an exit until the trend resets
    trendSince: -1, // step the current uptrend confirmation began
    scaledOut: false, // half the position already sold on a mild signal
    losers: 0, // consecutive losing round trips
    cooldownUntil: -1,
    inPos: false,
  };
}

// ---- own ledger mirror ----
let cash = SCALE;
const pos = { ETH: 0n, SOL: 0n, RAY: 0n };
const pending = {}; // asset -> {kind, spend|qty}
for (const a of ASSETS) pending[a] = null;

let step = -1;
let lastT = -1;
let peakE = SCALE;
let guardUntil = -1;
const latestClose = { ETH: 0n, SOL: 0n, RAY: 0n };
const trend = { ETH: false, SOL: false, RAY: false };

function equity(latest) {
  let e = cash;
  for (const a of ASSETS) e += value(pos[a], latest[a]);
  return e;
}

function posValue(a, latest) {
  return value(pos[a], latest[a]);
}

// Apply a pending fill for asset a at this line's open (fills happen at the
// next candle's open, before the step's first line).
function applyFill(a, open) {
  const p = pending[a];
  if (!p) return;
  pending[a] = null;
  if (p.kind === "buy") {
    const qty = (((p.spend * FEE_NUM) / FEE_DEN) * SCALE) / open;
    if (qty > 0n) {
      pos[a] += qty;
      cash -= p.spend;
    }
  } else {
    const proceeds = (value(p.qty, open) * FEE_NUM) / FEE_DEN;
    pos[a] -= p.qty;
    cash += proceeds;
  }
}

function logClose(close) {
  return Math.log(Number(close) / 1e12);
}

let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (line.length > 0) handleLine(line);
  }
});
process.stdin.on("end", () => process.exit(0));

function handleLine(line) {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    process.stdout.write('{"action":"hold"}\n');
    return;
  }
  const a = msg.asset;
  const s = st[a];
  if (!s || typeof msg.t !== "number") {
    process.stdout.write('{"action":"hold"}\n');
    return;
  }
  if (msg.t !== lastT) {
    lastT = msg.t;
    step++;
  }
  const open = BigInt(msg.open);
  const close = BigInt(msg.close);
  applyFill(a, open);

  const lc = logClose(close);
  if (s.emaF === null) {
    s.emaF = lc;
    s.emaS = lc;
  } else {
    const kF = 2 / (8 + 1);
    const kS = 2 / (32 + 1);
    s.emaF = lc * kF + s.emaF * (1 - kF);
    s.emaS = lc * kS + s.emaS * (1 - kS);
  }
  s.closes.push(lc);
  if (s.closes.length > 64) s.closes.shift();

  const latest = {};
  for (const x of ASSETS) latest[x] = x === a ? close : latestClose[x];
  latestClose[a] = close;
  const E = equity(latest);
  if (E > peakE) peakE = E;

  let answer = '{"action":"hold"}';

  // Drawdown guard: equity >1.5% below peak -> exit everything, pause 24 steps.
  // Reset the peak at the trigger so the guard cannot latch forever on an
  // old peak while the bot sits flat (a flat bot's equity cannot fall).
  if (E * 1000n < peakE * 985n) {
    guardUntil = step + 24;
    peakE = E;
  }
  const inGuard = step < guardUntil;
  const inPos = pos[a] > 0n;

  if (step >= 48 && s.closes.length >= 49) {
    const n = s.closes.length;
    const ret3 = lc - s.closes[n - 4];
    const ret12 = lc - s.closes[n - 13];
    const ret48 = lc - s.closes[n - 49];
    const sep = s.emaF - s.emaS;
    // Strong multi-hour trend only. Entry bar is per-asset: 48-step noise
    // scales with 15m volatility (ETH 31bp, SOL 37bp, RAY 46bp), so RAY
    // needs a bigger move to count as trend rather than noise. Fee round
    // trip is 0.6% — demand 1.5%+ of trend.
    const ENTRY = { ETH: 0.015, SOL: 0.02, RAY: 0.03 };
    const EXIT12 = { ETH: -0.015, SOL: -0.015, RAY: -0.02 };
    const EXIT3 = { ETH: -0.008, SOL: -0.008, RAY: -0.012 };
    const TRAIL = { ETH: 0.012, SOL: 0.012, RAY: 0.018 };
    const upTrend = sep > 0.003 && ret48 > ENTRY[a] && ret12 > 0;
    // Fresh confirmation only: enter a trend within 12 steps of its
    // confirmation. Chasing an already-extended trend (step 278 in the
    // practice rally) buys the top and adds a second drawdown leg.
    if (upTrend && s.trendSince < 0) s.trendSince = step;
    if (!upTrend) s.trendSince = -1;
    const fresh = s.trendSince >= 0 && step - s.trendSince <= 12;
    // A fresh trend also re-arms re-entry.
    if (ret48 < ENTRY[a] * 0.5) s.reentryArmed = true;
    // Mild exit: close slips below the fast EMA — the trend is bending.
    // Sell part of the position (25% of E) now; the rest exits on the full
    // signal. Halves the give-back when a rally rolls over.
    const mildExit = inPos && !s.scaledOut && lc < s.emaF - 0.001;
    const trailHit = inPos && lc < s.peakLog - TRAIL[a];
    const downTrend = sep < -0.005 || ret12 < EXIT12[a] || ret3 < EXIT3[a] || trailHit;
    // Broad-trend confirmation: a single asset's 48-step jump can be noise
    // (RAY alone hit +4.5% in flat window 1, then reversed). Only enter when
    // at least 2 of the 3 assets trend together — the real rally is broad.
    trend[a] = upTrend;
    let trending = 0;
    for (const x of ASSETS) if (trend[x]) trending++;
    const confirmed = trending >= 2;

    // No fresh entries in the last 12 steps: a position opened there cannot
    // earn back its 0.6% round-trip fee before the forced closing sale.
    const tooLate = step >= 276;

    if (inGuard && inPos) {
      // guard exit: sell the whole position
      answer = '{"action":"sell","pct":100}';
      pending[a] = { kind: "sell", qty: pos[a] };
      recordExit(s, lc);
    } else if (inPos && downTrend) {
      // full exit BEFORE pyramid: a buy must never fire on a step whose
      // exit signal is already true (practice step 253 did exactly that)
      answer = '{"action":"sell","pct":100}';
      pending[a] = { kind: "sell", qty: pos[a] };
      recordExit(s, lc);
    } else if (mildExit) {
      // half out: sell 25% of E (under half of a 60% position)
      const pv = posValue(a, latest);
      if (pv * 100n >= E * 30n) {
        answer = '{"action":"sell","pct":25}';
        const amt = ((E * 25n) / 100n) * SCALE / close;
        pending[a] = { kind: "sell", qty: amt > pos[a] ? pos[a] : amt };
        s.scaledOut = true;
      }
    } else if (!inGuard && !inPos && upTrend && confirmed && fresh && s.reentryArmed && !tooLate && step >= s.cooldownUntil) {
      const pct = buyPct(E, 60);
      if (pct >= 20) {
        answer = `{"action":"buy","pct":${pct}}`;
        const spend = (E * BigInt(pct)) / 100n;
        pending[a] = { kind: "buy", spend };
        s.entryLog = lc;
        s.peakLog = lc;
        s.scaledOut = false;
      }
    } else if (!inGuard && inPos && upTrend && confirmed && ret48 > 0.06 && lc > s.entryLog + 0.01) {
      // pyramid once, only while already profitable: add while small
      const pv = posValue(a, latest);
      if (pv * 100n < E * 70n) {
        const pct = buyPct(E, 25);
        if (pct >= 20) {
          answer = `{"action":"buy","pct":${pct}}`;
          const spend = (E * BigInt(pct)) / 100n;
          pending[a] = { kind: "buy", spend };
        }
      }
    }
  }

  s.inPos = pos[a] > 0n;
  if (s.inPos && lc > s.peakLog) s.peakLog = lc;
  process.stdout.write(answer + "\n");
}

// Largest buy pct (<= wanted) that fits in spendable cash, else 0.
function buyPct(E, wanted) {
  let pendSpend = 0n;
  for (const x of ASSETS) {
    if (pending[x] && pending[x].kind === "buy") pendSpend += pending[x].spend;
  }
  const spendable = cash - pendSpend;
  if (spendable <= 0n) return 0;
  let pct = wanted;
  while (pct >= 20 && (E * BigInt(pct)) / 100n > spendable) pct--;
  return pct >= 20 ? pct : 0;
}

// Score a round trip net of both fees; two losers in a row -> 24-step pause.
// Any exit also imposes a 12-step re-entry pause (stops buy-sell-buy churn).
function recordExit(s, exitLog) {
  s.cooldownUntil = step + 12;
  s.reentryArmed = false; // re-enter only after the trend resets (ret48 dips)
  const net = exitLog - s.entryLog - 2 * 0.003;
  if (net < 0) {
    s.losers++;
    if (s.losers >= 2) s.cooldownUntil = step + 24;
  } else {
    s.losers = 0;
  }
}
