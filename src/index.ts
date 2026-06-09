import { Hono } from "hono";
import { cors } from "hono/cors";
import type { Env, Vars } from "./types";
import { requireAuth, issueToken } from "./auth";
import { runIngestion } from "./ingest";

import summary from "./routes/summary";
import creatives from "./routes/creatives";
import accounts from "./routes/accounts";
import funnel from "./routes/funnel";
import losers from "./routes/losers";
import geo from "./routes/geo";
import scale from "./routes/scale";
import dashboards from "./routes/dashboards";
import products from "./routes/products";
import settings from "./routes/settings";

const app = new Hono<{ Bindings: Env; Variables: Vars }>();

app.use("*", async (c, next) => {
  const origin = c.env.ALLOW_ORIGIN || "*";
  return cors({
    origin,
    credentials: origin !== "*",
    allowHeaders: ["Content-Type", "Authorization"],
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  })(c, next);
});

app.get("/api/health", (c) => c.json({ ok: true, service: "dash-app-v3" }));

// Single-password login -> signed bearer token.
app.post("/api/login", async (c) => {
  const { password } = await c.req.json<{ password: string }>().catch(() => ({ password: "" }));
  if (!c.env.DASH_PASSWORD || password !== c.env.DASH_PASSWORD) {
    return c.json({ error: "senha inválida" }, 401);
  }
  const token = await issueToken(c.env);
  return c.json({ token });
});

// Everything else under /api requires auth.
app.use("/api/*", async (c, next) => {
  const path = new URL(c.req.url).pathname;
  if (path === "/api/login" || path === "/api/health") return next();
  return requireAuth(c, next);
});

const api = app.basePath("/api");
api.route("/", summary);
api.route("/", creatives);
api.route("/", accounts);
api.route("/", funnel);
api.route("/", losers);
api.route("/", geo);
api.route("/", scale);
api.route("/", dashboards);
api.route("/", products);
api.route("/", settings);

export default {
  fetch: app.fetch,
  // Cron Trigger every POLL_MINUTES: ingest + (hourly) rollup/retention.
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runIngestion(env).then((r) => console.log("ingest", JSON.stringify(r))));
  },
};
