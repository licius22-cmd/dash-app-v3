// =====================================================================
// Decision engine. Everything here exposes its components — no blind
// traffic-light. Callers render the parts and the derived color.
// =====================================================================
import type { Params } from "../config";

export const clamp = (x: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, x));
const pct = (cur: number, base: number) => (base > 0 ? (cur - base) / base : 0);

// ---------------------------------------------------------------------
// Volume gate — every recommendation must pass this before we opine.
// ---------------------------------------------------------------------
export interface VolumeGate {
  passed: boolean;
  conversions: number;
  spend: number;
  minConv: number;
  minSpend: number;
  reason: string;
}

export function volumeGate(conversions: number, spend: number, p: Params): VolumeGate {
  const passed = conversions >= p.minConvForDecision && spend >= p.minSpendForDecision;
  const reason = passed
    ? "Volume suficiente para decidir."
    : conversions < p.minConvForDecision
      ? `Poucas conversões (${conversions}/${p.minConvForDecision}).`
      : `Gasto baixo (R$${spend.toFixed(0)}/${p.minSpendForDecision}).`;
  return { passed, conversions, spend, minConv: p.minConvForDecision, minSpend: p.minSpendForDecision, reason };
}

// ---------------------------------------------------------------------
// Cohort ROAS — revenue attributed to the *click hour*. Only conversions
// whose click is older than MATURITY_HOURS are considered "mature".
// ---------------------------------------------------------------------
export interface CohortRoas {
  spend: number;
  revenue: number;           // mature revenue (click older than maturity window)
  roas: number;
  matureConversions: number;
  immatureRevenue: number;   // pending revenue still inside the maturity window
  maturityHours: number;
}

export function cohortRoas(
  spend: number,
  matureRevenue: number,
  matureConversions: number,
  immatureRevenue: number,
  p: Params,
): CohortRoas {
  return {
    spend,
    revenue: matureRevenue,
    roas: spend > 0 ? matureRevenue / spend : 0,
    matureConversions,
    immatureRevenue,
    maturityHours: p.maturityHours,
  };
}

// ---------------------------------------------------------------------
// Death signal — leading indicators, NOT a ROAS regression.
//   CTR falling · CPM rising · frequency rising · pitch-rate falling
// ---------------------------------------------------------------------
export type Severity = "healthy" | "watch" | "slow_down" | "pause";

export interface DeathComponent {
  key: "ctr" | "cpm" | "frequency" | "pitch_rate";
  label: string;
  current: number;
  baseline: number;
  deltaPct: number;   // signed change current-vs-baseline
  points: number;     // 0..30 contribution to the danger score
  note: string;
}

export interface DeathSignal {
  severity: Severity;
  score: number;      // 0..100 danger (higher = worse)
  components: DeathComponent[];
  reasons: string[];
}

export interface LeadingIndicators {
  ctrCur: number; ctrBase: number;
  cpmCur: number; cpmBase: number;
  freqCur: number; freqBase: number;     // frequency uses absolute level + trend
  pitchCur: number; pitchBase: number;   // pitch-rate = pitch_reached / plays
}

export function deathSignal(ind: LeadingIndicators): DeathSignal {
  const comps: DeathComponent[] = [];
  const reasons: string[] = [];

  // CTR falling: more negative delta -> more danger (cap 30).
  {
    const d = pct(ind.ctrCur, ind.ctrBase);
    const points = clamp(d < 0 ? Math.min(30, (-d) * 100) : 0, 0, 30);
    if (d <= -0.15) reasons.push(`CTR caiu ${(d * 100).toFixed(0)}%`);
    comps.push({ key: "ctr", label: "CTR", current: ind.ctrCur, baseline: ind.ctrBase, deltaPct: d, points, note: "queda de CTR = fadiga de hook" });
  }
  // CPM rising: positive delta -> danger.
  {
    const d = pct(ind.cpmCur, ind.cpmBase);
    const points = clamp(d > 0 ? Math.min(25, d * 80) : 0, 0, 25);
    if (d >= 0.2) reasons.push(`CPM subiu ${(d * 100).toFixed(0)}%`);
    comps.push({ key: "cpm", label: "CPM", current: ind.cpmCur, baseline: ind.cpmBase, deltaPct: d, points, note: "CPM subindo = leilão piorando / audiência saturando" });
  }
  // Frequency: danger from both rising trend and high absolute level.
  {
    const d = pct(ind.freqCur, ind.freqBase);
    const abs = ind.freqCur;
    const trendPts = clamp(d > 0 ? d * 40 : 0, 0, 15);
    const absPts = clamp(abs >= 2 ? (abs - 2) * 10 : 0, 0, 15);
    const points = clamp(trendPts + absPts, 0, 25);
    if (abs >= 2.5) reasons.push(`Frequência alta (${abs.toFixed(1)})`);
    comps.push({ key: "frequency", label: "Frequência", current: abs, baseline: ind.freqBase, deltaPct: d, points, note: "frequência alta/subindo = saturação" });
  }
  // Pitch-rate falling: VSL hook decaying.
  {
    const d = pct(ind.pitchCur, ind.pitchBase);
    const points = clamp(d < 0 ? Math.min(20, (-d) * 80) : 0, 0, 20);
    if (d <= -0.15) reasons.push(`Pitch-rate caiu ${(d * 100).toFixed(0)}%`);
    comps.push({ key: "pitch_rate", label: "Pitch-rate", current: ind.pitchCur, baseline: ind.pitchBase, deltaPct: d, points, note: "menos gente chega no pitch" });
  }

  const score = clamp(comps.reduce((s, c) => s + c.points, 0), 0, 100);
  const severity: Severity =
    score >= 70 ? "pause" : score >= 45 ? "slow_down" : score >= 20 ? "watch" : "healthy";
  return { severity, score, components: comps, reasons };
}

// ---------------------------------------------------------------------
// Scale Score 0–100 = mature ROAS + CPM trend + CTR decay + frequency +
// headroom. Color derived; components always exposed.
// ---------------------------------------------------------------------
export interface ScaleComponent {
  key: string; label: string; value: number; points: number; max: number; note: string;
}
export interface ScaleScore {
  score: number;             // 0..100
  color: "green" | "yellow" | "red";
  components: ScaleComponent[];
}

export interface ScaleInputs {
  matureRoas: number;
  breakevenRoas: number;
  cpmDeltaPct: number;       // negative is good
  ctrDeltaPct: number;       // negative is bad (decay)
  frequency: number;         // absolute
  spend: number;             // current spend used for headroom
  scaleMaxSpend: number;     // ceiling for headroom
}

export function scaleScore(i: ScaleInputs): ScaleScore {
  const comps: ScaleComponent[] = [];

  // ROAS vs breakeven -> up to 45 pts. 1x breakeven = ~22, 2.5x+ = 45.
  {
    const ratio = i.breakevenRoas > 0 ? i.matureRoas / i.breakevenRoas : i.matureRoas;
    const points = clamp((ratio - 0.5) * 22, 0, 45);
    comps.push({ key: "roas", label: "ROAS maduro", value: i.matureRoas, points, max: 45, note: `${ratio.toFixed(2)}x do breakeven` });
  }
  // CPM trend -> up to 15 (falling CPM rewarded).
  {
    const points = clamp(15 - i.cpmDeltaPct * 60, 0, 15);
    comps.push({ key: "cpm", label: "Tendência de CPM", value: i.cpmDeltaPct, points, max: 15, note: i.cpmDeltaPct <= 0 ? "estável/caindo" : "subindo" });
  }
  // CTR decay -> up to 15 (no decay rewarded).
  {
    const points = clamp(15 + i.ctrDeltaPct * 60, 0, 15);
    comps.push({ key: "ctr", label: "Decay de CTR", value: i.ctrDeltaPct, points, max: 15, note: i.ctrDeltaPct >= 0 ? "firme" : "decaindo" });
  }
  // Frequency -> up to 10 (low frequency rewarded).
  {
    const points = clamp(10 - Math.max(0, i.frequency - 1.5) * 6, 0, 10);
    comps.push({ key: "frequency", label: "Frequência", value: i.frequency, points, max: 10, note: i.frequency < 2 ? "fresca" : "saturando" });
  }
  // Headroom -> up to 15 (room left under scaleMaxSpend rewarded).
  {
    const used = i.scaleMaxSpend > 0 ? clamp(i.spend / i.scaleMaxSpend, 0, 1) : 1;
    const points = clamp((1 - used) * 15, 0, 15);
    comps.push({ key: "headroom", label: "Headroom de gasto", value: 1 - used, points, max: 15, note: `${((1 - used) * 100).toFixed(0)}% abaixo do teto` });
  }

  const score = clamp(comps.reduce((s, c) => s + c.points, 0), 0, 100);
  const color: ScaleScore["color"] = score >= 65 ? "green" : score >= 40 ? "yellow" : "red";
  return { score, color, components: comps };
}

// ---------------------------------------------------------------------
// Funnel decomposition into 3 levers: hook / VSL / offer-checkout.
// ---------------------------------------------------------------------
export interface FunnelLevers {
  hook: number;     // pitch_reached / plays
  vsl: number;      // ic / pitch_reached
  offer: number;    // purchases / ic
  weakest: "hook" | "vsl" | "offer";
  diagnosis: string;
}

export function funnelLevers(plays: number, pitch: number, ic: number, purchases: number): FunnelLevers {
  const hook = plays > 0 ? pitch / plays : 0;
  const vsl = pitch > 0 ? ic / pitch : 0;
  const offer = ic > 0 ? purchases / ic : 0;
  // Compare each lever against a soft expectation; pick the one furthest below.
  const gaps = {
    hook: 0.55 - hook,
    vsl: 0.12 - vsl,
    offer: 0.45 - offer,
  };
  const weakest = (Object.keys(gaps) as (keyof typeof gaps)[]).reduce((a, b) =>
    gaps[a] >= gaps[b] ? a : b,
  );
  const diag: Record<string, string> = {
    hook: "Elo fraco: HOOK (criativo→pitch). Pouca gente passa do começo do VSL — teste novos criativos/aberturas.",
    vsl: "Elo fraco: VSL (pitch→IC). Chegam no pitch mas não iniciam checkout — revise corpo/prova do VSL.",
    offer: "Elo fraco: OFERTA/CHECKOUT (IC→venda). Iniciam mas não compram — revise preço/oferta/checkout.",
  };
  return { hook, vsl, offer, weakest, diagnosis: diag[weakest] };
}
