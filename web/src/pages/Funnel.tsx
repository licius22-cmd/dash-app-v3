import { useFilters, usePolling } from "../lib/filters";
import { FilterBar, NoDash } from "../components/FilterBar";
import { Funnel, Badge, fmtPct, fmtNum } from "../components/ui";

const leverLabel: any = { hook: "HOOK (criativo→pitch)", vsl: "VSL (pitch→IC)", offer: "OFERTA (IC→venda)" };

export default function FunnelPage() {
  const { activeId, filters, buildQuery } = useFilters();
  const { data } = usePolling<any>(() => (activeId ? `/api/funnel${buildQuery()}` : ""), [activeId, JSON.stringify(filters)], 60000);

  return (
    <>
      <div className="topbar"><h1>Funil VTurb × RedTrack</h1></div>
      <FilterBar />
      {!activeId && <NoDash />}
      {activeId && data && (
        <>
          <div className="card">
            <Funnel steps={[
              { label: "Plays", n: data.total.plays },
              { label: "Pitch", n: data.total.pitch },
              { label: "IC", n: data.total.ic },
              { label: "Vendas", n: data.total.sales },
            ]} />
            <div className="grid" style={{ gridTemplateColumns: "repeat(3,1fr)", marginTop: 16 }}>
              {(["hook", "vsl", "offer"] as const).map((k) => (
                <div className="card" key={k} style={{ background: "var(--card-2)" }}>
                  <div className="muted" style={{ fontSize: 12 }}>{leverLabel[k]}</div>
                  <div style={{ fontSize: 22, fontWeight: 700 }}>{fmtPct(data.total.levers[k])}</div>
                  {data.total.levers.weakest === k && <Badge color="red">elo fraco</Badge>}
                </div>
              ))}
            </div>
            <div className="muted" style={{ marginTop: 14 }}>{data.total.levers.diagnosis}</div>
          </div>
          <div className="section-title">Por criativo</div>
          <div className="card">
            <table>
              <thead><tr><th>Criativo</th><th className="num">Plays</th><th className="num">Hook</th><th className="num">VSL</th><th className="num">Oferta</th><th>Elo fraco</th></tr></thead>
              <tbody>
                {data.creatives.map((c: any) => (
                  <tr key={c.creative_id}>
                    <td>{c.creative_id} <span className="muted">{c.label}</span></td>
                    <td className="num">{fmtNum(c.plays)}</td>
                    <td className="num">{fmtPct(c.levers.hook)}</td>
                    <td className="num">{fmtPct(c.levers.vsl)}</td>
                    <td className="num">{fmtPct(c.levers.offer)}</td>
                    <td><Badge color="yellow">{leverLabel[c.levers.weakest].split(" ")[0]}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
