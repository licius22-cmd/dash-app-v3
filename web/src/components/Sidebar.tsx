import { useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { clearToken } from "../lib/api";
import { useFilters } from "../lib/filters";

const SCREENS = [
  { to: "/", label: "Resumo", end: true },
  { to: "/criativos", label: "Buscar criativo" },
  { to: "/contas", label: "Contas no dia" },
  { to: "/funil", label: "Funil VTurb×RedTrack" },
  { to: "/prejuizo", label: "Prejuízo / sem escala" },
  { to: "/geo", label: "País & Estado" },
  { to: "/escala", label: "Fila de escala & GEO" },
];

export function Sidebar() {
  const { dashboards, activeId, selectDash, createDash, renameDash, deleteDash, reorderDash } = useFilters();
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const nav = useNavigate();

  const move = (idx: number, dir: -1 | 1) => {
    const ids = dashboards.map((d) => d.id);
    const j = idx + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[idx], ids[j]] = [ids[j], ids[idx]];
    reorderDash(ids);
  };

  const onNew = async () => { const name = prompt("Nome da nova dash:"); if (name) await createDash(name); };
  const onRename = async (id: string, cur: string) => { const name = prompt("Renomear dash:", cur); if (name) await renameDash(id, name); setMenuFor(null); };
  const onDelete = async (id: string, name: string) => { if (confirm(`Excluir a dash "${name}"? Os dados dela permanecem no banco.`)) await deleteDash(id); setMenuFor(null); };
  const onEditScope = (id: string) => { selectDash(id); setMenuFor(null); nav("/config"); };

  return (
    <aside className="sidebar">
      <div className="brand">Nutra Ads IQ<small>performance intelligence</small></div>

      <div className="dash-head">
        <span>Dashboards</span>
        <button className="ghost mini" onClick={onNew} title="Nova dash">＋</button>
      </div>
      <div className="dash-list">
        {dashboards.map((d, i) => (
          <div key={d.id} className={`dash-item ${d.id === activeId ? "active" : ""}`}>
            <button className="dash-name" onClick={() => selectDash(d.id)} title={d.name}>
              <span className="dash-dot" />{d.name}{d.is_default ? " ⭐" : ""}
            </button>
            <div className="reorder">
              <button className="ghost mini" onClick={() => move(i, -1)} title="Subir">▲</button>
              <button className="ghost mini" onClick={() => move(i, 1)} title="Descer">▼</button>
            </div>
            <button className="ghost mini" onClick={() => setMenuFor(menuFor === d.id ? null : d.id)} title="Menu">⋯</button>
            {menuFor === d.id && (
              <div className="dash-menu">
                <button onClick={() => onRename(d.id, d.name)}>Renomear</button>
                <button onClick={() => onEditScope(d.id)}>Editar escopo</button>
                <button className="danger" onClick={() => onDelete(d.id, d.name)}>Excluir</button>
              </div>
            )}
          </div>
        ))}
        {!dashboards.length && <div className="muted" style={{ padding: "8px 10px" }}>Crie sua primeira dash ＋</div>}
      </div>

      <div className="dash-head" style={{ marginTop: 14 }}><span>Telas</span></div>
      <nav className="nav">
        {SCREENS.map((s) => (
          <NavLink key={s.to} to={s.to} end={(s as any).end} className={({ isActive }) => (isActive ? "active" : "")}>{s.label}</NavLink>
        ))}
        <NavLink to="/config" className={({ isActive }) => (isActive ? "active" : "")}>Configurações</NavLink>
        <a onClick={() => { clearToken(); location.href = "/login"; }} style={{ cursor: "pointer", marginTop: 10 }}>Sair</a>
      </nav>
    </aside>
  );
}
