import { useFilters, usePolling } from "../lib/filters";
import { FilterBar, NoDash } from "../components/FilterBar";
import { Badge, fmtMoney, fmtX, severityColor, severityLabel } from "../components/ui";

export default function Losers() {
  const { activeId, filters, buildQuery } = useFilters();
  const { data } = usePolling<{ losers: any[] }>(() => (activeId ? `/api/losers${buildQuery()}` : ""), [activeId, JSON.stringify(filters)], 60000);

  return (
    <>
      <div className="topbar"><h1>Prejuízo / sem potencial de escala</h1></div>
      <FilterBar />
      {!activeId && <NoDash />}
      {activeId && (
        <div className="grid" style={{ gridTemplateColumns: "1fr" }}>
          {(data?.losers || []).map((l) => (
            <div className="card" key={l.creative_id}>
              <div className="row">
                <strong style={{ fontSize: 16 }}>{l.creative_id}</strong>
                <Badge color={severityColor(l.severity)}>{severityLabel(l.severity)}</Badge>
                <Badge color="muted">{l.action}</Badge>
                <div className="right row">
                  <span className="muted">Gasto {fmtMoney(l.spend)}</span>
                  <span className={l.profit >= 0 ? "pos" : "neg"}>Lucro {fmtMoney(l.profit)}</span>
                  <span>ROAS {fmtX(l.cohort_roas)}</span>
                </div>
              </div>
              {l.reasons?.length > 0 && (
                <div className="row" style={{ marginTop: 8 }}>{l.reasons.map((r: string, i: number) => <span className="pill" key={i}>{r}</span>)}</div>
              )}
              {!l.volume_gate.passed && <div className="muted" style={{ marginTop: 8 }}>⚠ {l.volume_gate.reason}</div>}
            </div>
          ))}
          {!data?.losers?.length && <div className="card empty">Nenhum criativo em prejuízo no período. 🎉</div>}
        </div>
      )}
    </>
  );
}
