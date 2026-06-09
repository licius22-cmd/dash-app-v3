import postgres from "postgres";
import type { Env } from "./types";

// One postgres.js client per request/invocation. Hyperdrive pools connections
// at the edge, so we keep `max` small and disable prepared statements / type
// fetching (recommended for Hyperdrive + Supavisor transaction pooler).
export function getSql(env: Env) {
  return postgres(env.DB.connectionString, {
    max: 5,
    fetch_types: false,
    prepare: false,
    idle_timeout: 20,
  });
}

export type Sql = ReturnType<typeof getSql>;
