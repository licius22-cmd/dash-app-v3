import type { Context, Next } from "hono";
import type { Env, Vars } from "./types";
import { signToken, verifyToken } from "./crypto";

const DAY = 24 * 60 * 60 * 1000;

export async function issueToken(env: Env): Promise<string> {
  return signToken(env.SETTINGS_SECRET, Date.now() + 7 * DAY);
}

function bearer(c: Context): string | null {
  const h = c.req.header("Authorization");
  if (h?.startsWith("Bearer ")) return h.slice(7);
  const cookie = c.req.header("Cookie") || "";
  const m = /dash_token=([^;]+)/.exec(cookie);
  return m ? decodeURIComponent(m[1]) : null;
}

// Gate every /api route except /api/login and /api/health.
export async function requireAuth(c: Context<{ Bindings: Env; Variables: Vars }>, next: Next) {
  const token = bearer(c);
  if (!token || !(await verifyToken(c.env.SETTINGS_SECRET, token))) {
    return c.json({ error: "unauthorized" }, 401);
  }
  await next();
}
