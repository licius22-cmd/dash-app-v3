import type { Env } from "./types";

const num = (v: string | undefined, d: number) => {
  const n = v === undefined ? NaN : Number(v);
  return Number.isFinite(n) ? n : d;
};

// Tunable decision-engine + ingestion parameters, resolved from env vars.
export function params(env: Env) {
  return {
    pollMinutes: num(env.POLL_MINUTES, 10),
    breakevenRoas: num(env.BREAKEVEN_ROAS, 1.0),
    maturityHours: num(env.MATURITY_HOURS, 6),
    minConvForDecision: num(env.MIN_CONV_FOR_DECISION, 10),
    minSpendForDecision: num(env.MIN_SPEND_FOR_DECISION, 20),
    scaleMaxSpend: num(env.SCALE_MAX_SPEND, 300),
    scaleMinRoas: num(env.SCALE_MIN_ROAS, 1.5),
    geoBadRoas: num(env.GEO_BAD_ROAS, 0.9),
    geoBadDays: num(env.GEO_BAD_DAYS, 3),
    pitchSecondDefault: num(env.PITCH_SECOND_DEFAULT, 40),
  };
}

export type Params = ReturnType<typeof params>;
