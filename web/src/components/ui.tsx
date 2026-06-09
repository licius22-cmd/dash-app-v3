import React from "react";

export const fmtMoney = (n: number) =>
  "R$ " + (n ?? 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmtNum = (n: number) => (n ?? 0).toLocaleString("pt-BR");
export const fmtX = (n: number) => `${(n ?? 0).toFixed(2)}x`;
export const fmtPct = (n: number) => `${((n ?? 0) * 100).toFixed(1)}%`;

export function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "pos" | "neg" }) {
  return (
    <div className="card kpi">
      <div className="label">{label}</div>
      <div className={`value ${tone ?? ""}`}>{value}</div>
      {sub && <div className="sub">{sub}</div>}
    </div>
  );
}

export function Badge({ color, children }: { color: "green" | "yellow" | "red" | "muted"; children: React.ReactNode }) {
  return <span className={`badge b-${color}`}>{children}</span>;
}

export const severityColor = (s: string): "green" | "yellow" | "red" | "muted" =>
  s === "healthy" ? "green" : s === "watch" ? "yellow" : s === "slow_down" ? "yellow" : s === "pause" ? "red" : "muted";
export const severityLabel = (s: string) =>
  ({ healthy: "Saudável", watch: "Observar", slow_down: "Desacelerar", pause: "Pausar" } as any)[s] ?? s;

export function ScoreBar({ score, color }: { score: number; color: "green" | "yellow" | "red" }) {
  const c = `var(--${color})`;
  return (
    <div className="bar" title={`${score}/100`}>
      <span style={{ width: `${score}%`, background: c }} />
    </div>
  );
}

// Components breakdown list (death-signal / scale-score components).
export function Components({ items }: { items: { label: string; points: number; max?: number; note?: string }[] }) {
  return (
    <div>
      {items.map((c, i) => (
        <div className="comp" key={i}>
          <span>{c.label} {c.note && <span className="muted">· {c.note}</span>}</span>
          <span className="pts">{c.points.toFixed(0)}{c.max ? `/${c.max}` : " pts"}</span>
        </div>
      ))}
    </div>
  );
}

export function Funnel({ steps }: { steps: { label: string; n: number }[] }) {
  return (
    <div className="funnel">
      {steps.map((s, i) => (
        <React.Fragment key={s.label}>
          <div className="step">
            <div className="n">{fmtNum(s.n)}</div>
            <div className="l">{s.label}</div>
            {i > 0 && (
              <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
                {steps[i - 1].n > 0 ? fmtPct(s.n / steps[i - 1].n) : "—"}
              </div>
            )}
          </div>
          {i < steps.length - 1 && <div className="arrow">→</div>}
        </React.Fragment>
      ))}
    </div>
  );
}

// Tiny inline SVG sparkline for trend series.
export function Spark({ data, width = 220, height = 40 }: { data: number[]; width?: number; height?: number }) {
  if (!data.length) return <svg width={width} height={height} />;
  const max = Math.max(...data, 0.0001);
  const min = Math.min(...data, 0);
  const span = max - min || 1;
  const pts = data.map((v, i) => `${(i / (data.length - 1 || 1)) * width},${height - ((v - min) / span) * height}`);
  return (
    <svg width={width} height={height}>
      <polyline points={pts.join(" ")} fill="none" stroke="var(--accent)" strokeWidth="2" />
    </svg>
  );
}
