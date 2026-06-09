// Creative is the dimension that joins all sources. We normalize any incoming
// label (FB ad_name, RedTrack sub, etc.) to a canonical IMG\d+ code.

const IMG_RE = /IMG\s*0*(\d+)/i;

// "img-33", "IMG 33", "Creative IMG33 v2" -> "IMG33". Returns null if no match.
export function canonicalCreative(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const m = IMG_RE.exec(raw);
  if (!m) return null;
  return `IMG${m[1]}`;
}

// FB account ids come as "act_123456" — normalize to bare digits "123456".
export function canonicalAccount(raw: string | null | undefined): string | null {
  if (!raw) return null;
  return raw.replace(/^act_/i, "").trim() || null;
}

export function safeCountry(c: string | null | undefined): string {
  return (c || "").trim().toUpperCase();
}

export function safeRegion(r: string | null | undefined): string {
  return (r || "").trim();
}

// Truncate a timestamp (ms or Date) to the start of its hour, UTC.
export function bucketHour(d: Date | number): Date {
  const t = typeof d === "number" ? new Date(d) : d;
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate(), t.getUTCHours()));
}
