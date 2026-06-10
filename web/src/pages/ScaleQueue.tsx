import { useFilters, usePolling } from "../lib/filters";
import { FilterBar, NoDash } from "../components/FilterBar";
import { Badge, ScoreBar, Components, fmtMoney, fmtX } from "../components/ui";

export default function ScaleQueue() {
  const { activeId, filters, buildQuery } = useFilters();
  const { data } = usePolling<any>(() => (activeId ? `/api/scale-queue${buildQuery()}` : ""), [activeId, JSON.stringify(filters)], 60000);

  return (
    <>
      <div className="topbar"><h1>Fila de escala</h1></div>
      <FilterBar />
      {!activeId && <NoDash />}
      {activeId && data && (
        <div className="muted" style={{ marginBottom: 12 }}>
          Critério: gasto &lt; {fmtMoney(data.criteria.scaleMaxSpend)} · ROAS maduro ≥ {data.criteria.scaleMinRoas}x · maturidade {data.criteria.maturityHours}h · gate de volume aprovado.
        </div>
      )}
      {activeId && (
        <div className="grid" style={{ gridTemplateColumns: "1fr" }}>
          {(data?.queue || []).map((q: any) => (
            <div className="card" key={q.creative_id}>
              <div className="row">
                <strong style={{ fontSize: 16 }}>{q.creative_id}</strong>
                <Badge color={q.scale_color}>Escala {q.scale_score}</Badge>
                <div className="right row">
                  <span>ROAS {fmtX(q.cohort_roas)}</span>
                  <span className="muted">Gasto {fmtMoney(q.spend)}</span>
                  <span className="pos">Headroom {fmtMoney(q.headroom)}</span>
                  {q.best_account && <span className="muted">→ {q.best_account.name}</span>}
                </div>
              </div>
              <div style={{ margin: "10px 0" }}><ScoreBar score={q.scale_score} color={q.scale_color} /></div>
              <Components items={q.components.map((c: any) => ({ label: c.label, points: c.points, max: c.max, note: c.note }))} />
            </div>
          ))}
          {!data?.queue?.length && <div className="card empty">Nenhum criativo pronto pra escalar (ainda). Verifique gate de volume e ROAS.</div>}
        </div>
      )}
    </>
  );
}
