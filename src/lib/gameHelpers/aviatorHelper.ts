import { AviatorBetModel, IAviatorBet } from "../../models/games/aviatorModel";
import { randomInt } from "crypto";

// ⚙️  MASTER CONTROLS
// ─────────────────────────────────────────────────────────────────────────────

const CONFIG = {
  // Base house edge (what you keep long-term)
  // 0.50 = keep 50%, 0.40 = keep 60%, 0.30 = keep 70%
  baseHouseEdge: 0.50,

  // Hard limits on multiplier returned
  minMult: 1.02,
  maxMult: 10.00,

  // How many past bets to analyze
  historyLimit: 10,

  // ── Scenario thresholds ────────────────────────────────────────────────────
  scenarios: {
    // If user lost this many rounds in a row → trigger a win to retain them
    consecutiveLossesToTriggerWin: 4,

    // If user is down this much money total → give them a big win
    totalLossToTriggerBigWin: 2000,       // in ₹

    // After a big win, force losses for this many rounds
    cooldownRoundsAfterBigWin: 4,

    // If user bets small consistently, let them win more (feels fair → they deposit more)
    smallBetThreshold: 50,               // ₹ — bets below this = "small"
    smallBetWinBoostRounds: 3,           // let them win X rounds before tightening

    // A "big win" means multiplier above this
    bigWinMultiplierThreshold: 5.0,

    // If user won THIS MUCH recently, tighten hard
    recentProfitTightThreshold: 3000,    // ₹

    // Session stage thresholds
    freshSessionBets: 3,                 // first N bets = fresh, be generous to hook them
    deepSessionBets: 30,                 // after N bets = deep session, squeeze harder
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO ENUM — what situation is this user in right now
// ─────────────────────────────────────────────────────────────────────────────

type Scenario =
  | "FRESH_SESSION"           // new session — hook them with early win
  | "SMALL_BET_STREAK"        // consistently small bets — let them feel lucky
  | "CONSECUTIVE_LOSS_RESCUE" // too many losses in a row — churn risk, give win
  | "BIG_LOSS_BIG_WIN"        // down a lot — give one big multiplier to re-engage
  | "POST_BIG_WIN_COOLDOWN"   // just won big — tighten for N rounds
  | "PROFIT_SQUEEZE"          // user is profitable — squeeze hard
  | "WHALE_TIGHTEN"           // big bets from a profitable user — maximum edge
  | "NORMAL";                 // nothing special — apply base house edge

// ─────────────────────────────────────────────────────────────────────────────
// USER PROFILE
// ─────────────────────────────────────────────────────────────────────────────

interface UserProfile {
  scenario: Scenario;
  totalBets: number;
  totalWagered: number;
  totalPnl: number;             // positive = user is winning, negative = losing
  consecutiveLosses: number;
  consecutiveWins: number;
  avgBetSize: number;
  lastBigWinRoundsAgo: number;  // how many bets ago they had a big win (999 = never)
  isSmallBetter: boolean;
  isWhaleBetter: boolean;       // betting significantly above their average
  sessionBetCount: number;
  recentWinStreak: boolean;
  recentBigWin: boolean;
}

function buildProfile(bets: IAviatorBet[], amount: number): UserProfile {
  const totalBets    = bets.length;
  const totalWagered = bets.reduce((s, b) => s + b.betAmount, 0) + amount;

  const totalPnl = bets.reduce((acc, b) => {
    return acc + (b.status === "won" ? b.payout - b.betAmount : -b.betAmount);
  }, 0);

  // ── Streaks ────────────────────────────────────────────────────────────────
  let consecutiveLosses = 0;
  let consecutiveWins   = 0;
  for (const b of bets) {
    if (b.status === "lost") {
      if (consecutiveWins   > 0) break;
      consecutiveLosses++;
    } else {
      if (consecutiveLosses > 0) break;
      consecutiveWins++;
    }
  }

  const avgBetSize = totalBets > 0
    ? bets.reduce((s, b) => s + b.betAmount, 0) / totalBets
    : amount;

  // ── Last big win ───────────────────────────────────────────────────────────
  let lastBigWinRoundsAgo = 999;
  for (let i = 0; i < bets.length; i++) {
    const b = bets[i];
    if (b.status === "won" && (b.cashoutMultiplier ?? 0) >= CONFIG.scenarios.bigWinMultiplierThreshold) {
      lastBigWinRoundsAgo = i;
      break;
    }
  }

  const isSmallBetter = amount <= CONFIG.scenarios.smallBetThreshold && avgBetSize <= CONFIG.scenarios.smallBetThreshold;
  const isWhaleBetter = amount > avgBetSize * 3 && amount > 500;

  const recentBets5     = bets.slice(0, 5);
  const recentWinStreak = recentBets5.length >= 3 && recentBets5.slice(0, 3).every((b) => b.status === "won");
  const recentBigWin    = lastBigWinRoundsAgo < CONFIG.scenarios.cooldownRoundsAfterBigWin;

  // ── Determine scenario (priority order) ───────────────────────────────────
  let scenario: Scenario = "NORMAL";

  if (totalBets <= CONFIG.scenarios.freshSessionBets) {
    // Very new session — be generous to hook them
    scenario = "FRESH_SESSION";

  } else if (recentBigWin) {
    // Just won big recently — punish for cooldown period
    scenario = "POST_BIG_WIN_COOLDOWN";

  } else if (totalPnl >= CONFIG.scenarios.recentProfitTightThreshold) {
    // User is significantly profitable — squeeze
    scenario = isWhaleBetter ? "WHALE_TIGHTEN" : "PROFIT_SQUEEZE";

  } else if (recentWinStreak && isWhaleBetter) {
    // Winning streak + suddenly betting big (chasing) — classic squeeze target
    scenario = "WHALE_TIGHTEN";

  } else if (consecutiveLosses >= CONFIG.scenarios.consecutiveLossesToTriggerWin) {
    // Too many losses — churn risk, give them a win to stay
    scenario = "CONSECUTIVE_LOSS_RESCUE";

  } else if (totalPnl <= -CONFIG.scenarios.totalLossToTriggerBigWin) {
    // Down a lot — big win to re-engage and trigger re-deposit
    scenario = "BIG_LOSS_BIG_WIN";

  } else if (isSmallBetter && consecutiveWins < 3) {
    // Small, consistent bettor who hasn't won recently — let them feel lucky
    scenario = "SMALL_BET_STREAK";
  }

  return {
    scenario,
    totalBets,
    totalWagered,
    totalPnl,
    consecutiveLosses,
    consecutiveWins,
    avgBetSize,
    lastBigWinRoundsAgo,
    isSmallBetter,
    isWhaleBetter,
    sessionBetCount: totalBets,
    recentWinStreak,
    recentBigWin,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// CRASH POINT GENERATOR
// ─────────────────────────────────────────────────────────────────────────────

function rand(): number {
  return randomInt(0, 1_000_000) / 1_000_000;
}

// Provably-fair inverse CDF — generates a crash point at a given house edge
function fairCrash(houseEdge: number): number {
  const r = rand();
  if (r < houseEdge) return CONFIG.minMult;
  const raw = 1 / ((1 - houseEdge) * (1 - r));
  return Math.min(parseFloat(raw.toFixed(2)), CONFIG.maxMult);
}

// Generate crash within a specific multiplier range
function crashInRange(min: number, max: number): number {
  // Sample until we get something in range (max 20 tries, fallback to midpoint)
  for (let i = 0; i < 20; i++) {
    const c = fairCrash(CONFIG.baseHouseEdge);
    if (c >= min && c <= max) return c;
  }
  // Fallback: direct uniform in range
  const r = rand();
  return parseFloat((min + r * (max - min)).toFixed(2));
}

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO → CRASH POINT MAPPING
// ─────────────────────────────────────────────────────────────────────────────
//
// Each scenario has a target crash range and win probability.
// We either force a win (pick from favorable range) or a loss
// based on that probability.
//
// ─────────────────────────────────────────────────────────────────────────────

interface ScenarioOutcome {
  winProbability: number;      // chance of returning a "winnable" crash (above ~2x)
  winMultRange: [number, number]; // [min, max] multiplier when it's a win
  lossMultRange: [number, number];// [min, max] multiplier when it's a loss (1.0 - 1.9)
  description: string;
}

const SCENARIO_OUTCOMES: Record<Scenario, ScenarioOutcome> = {

  // Hook new players — high chance of early win, moderate multiplier
  FRESH_SESSION: {
    winProbability: 0.70,
    winMultRange: [2.0, 6.0],
    lossMultRange: [1.0, 1.5],
    description: "Fresh session — generous to hook player",
  },

  // Small bettor feeling lucky — let them win often, small multipliers
  SMALL_BET_STREAK: {
    winProbability: 0.65,
    winMultRange: [1.8, 4.5],
    lossMultRange: [1.0, 1.3],
    description: "Small bettor — frequent small wins",
  },

  // Loss rescue — guaranteed-ish win to stop churn
  CONSECUTIVE_LOSS_RESCUE: {
    winProbability: 0.85,
    winMultRange: [2.0, 5.0],
    lossMultRange: [1.0, 1.2],
    description: "Loss rescue — preventing churn",
  },

  // Big loss → big win (re-engagement hook)
  BIG_LOSS_BIG_WIN: {
    winProbability: 0.80,
    winMultRange: [5.0, 25.0],      // proper big win
    lossMultRange: [1.0, 1.5],
    description: "Big loss — triggering big win for re-engagement",
  },

  // Cooldown after big win — they just got lucky, now squeeze
  POST_BIG_WIN_COOLDOWN: {
    winProbability: 0.10,
    winMultRange: [1.5, 2.2],
    lossMultRange: [1.0, 1.2],
    description: "Post big-win cooldown — tightening",
  },

  // Profitable user — squeeze them
  PROFIT_SQUEEZE: {
    winProbability: 0.15,
    winMultRange: [1.5, 2.5],
    lossMultRange: [1.0, 1.3],
    description: "Profitable user — squeezing",
  },

  // Whale betting big while winning — maximum pressure
  WHALE_TIGHTEN: {
    winProbability: 0.08,
    winMultRange: [1.5, 2.0],
    lossMultRange: [1.0, 1.1],  // crash very early, no escape
    description: "Whale tighten — maximum house edge",
  },

  // Normal round — base house edge, mild profiling
  NORMAL: {
    winProbability: 0.45,
    winMultRange: [2.0, 8.0],
    lossMultRange: [1.0, 1.8],
    description: "Normal — base house edge",
  },
};

function crashFromScenario(scenario: Scenario): number {
  const outcome = SCENARIO_OUTCOMES[scenario];
  const r = rand();

  if (r < outcome.winProbability) {
    return crashInRange(outcome.winMultRange[0], outcome.winMultRange[1]);
  } else {
    return crashInRange(outcome.lossMultRange[0], outcome.lossMultRange[1]);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// PUBLIC API
// ─────────────────────────────────────────────────────────────────────────────

export async function generateAviatorResult(
  { userId, amount }: { userId: string; amount: number },
  historyLimit: number = CONFIG.historyLimit
): Promise<{ multiplier: number }> {
  if (!userId)                throw new Error("userId is required");
  if (!amount || amount <= 0) throw new Error("amount must be a positive number");

  // Fetch recent bets
  let recentBets: IAviatorBet[] = [];
  try {
    recentBets = await AviatorBetModel
      .find({ userId, status: { $in: ["won", "lost"] } })
      .sort({ createdAt: -1 })
      .limit(historyLimit)
      .lean();
  } catch (err) {
    console.error("[Aviator] DB error — using base crash:", err);
    return { multiplier: fairCrash(CONFIG.baseHouseEdge) };
  }

  // Not enough history — pure fair crash
  if (recentBets.length < 2) {
    return { multiplier: fairCrash(CONFIG.baseHouseEdge) };
  }

  const profile    = buildProfile(recentBets, amount);
  const multiplier = crashFromScenario(profile.scenario);

  if (process.env.NODE_ENV !== "production") {
    const outcome = SCENARIO_OUTCOMES[profile.scenario];
    console.log("[Aviator]", {
      userId,
      amount,
      scenario: profile.scenario,
      description: outcome.description,
      consecutiveLosses: profile.consecutiveLosses,
      consecutiveWins: profile.consecutiveWins,
      totalPnl: profile.totalPnl.toFixed(2),
      lastBigWinRoundsAgo: profile.lastBigWinRoundsAgo,
      isSmallBetter: profile.isSmallBetter,
      isWhaleBetter: profile.isWhaleBetter,
      multiplier,
    });
  }

  return { multiplier };
}

export { fairCrash as generateCrashMultiplier };
export { CONFIG as AviatorConfig };
