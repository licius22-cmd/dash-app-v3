import { NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { getToken, clearToken } from "./lib/api";
import { FilterProvider } from "./lib/filters";
import Login from "./pages/Login";
import Summary from "./pages/Summary";
import CreativeSearch from "./pages/CreativeSearch";
import Accounts from "./pages/Accounts";
import FunnelPage from "./pages/Funnel";
import Losers from "./pages/Losers";
import Geo from "./pages/Geo";
import ScaleQueue from "./pages/ScaleQueue";
import Settings from "./pages/Settings";

const NAV = [
  { to: "/", label: "Resumo", end: true },
  { to: "/criativos", label: "Buscar criativo" },
  { to: "/contas", label: "Contas no dia" },
  { to: "/funil", label: "Funil VTurb×RedTrack" },
  { to: "/prejuizo", label: "Prejuízo / sem escala" },
  { to: "/geo", label: "País & Estado" },
  { to: "/escala", label: "Fila de escala & GEO" },
  { to: "/config", label: "Configurações" },
];

function Shell() {
  const loc = useLocation();
  return (
    <FilterProvider>
      <div className="layout">
        <aside className="sidebar">
          <div className="brand">Nutra Ads IQ<small>performance intelligence</small></div>
          <nav className="nav">
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} end={(n as any).end} className={({ isActive }) => (isActive ? "active" : "")}>
                {n.label}
              </NavLink>
            ))}
            <a onClick={() => { clearToken(); location.href = "/login"; }} style={{ cursor: "pointer", marginTop: 12 }}>Sair</a>
          </nav>
        </aside>
        <main className="main">
          <Routes>
            <Route path="/" element={<Summary />} />
            <Route path="/criativos" element={<CreativeSearch />} />
            <Route path="/contas" element={<Accounts />} />
            <Route path="/funil" element={<FunnelPage />} />
            <Route path="/prejuizo" element={<Losers />} />
            <Route path="/geo" element={<Geo />} />
            <Route path="/escala" element={<ScaleQueue />} />
            <Route path="/config" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace state={{ from: loc }} />} />
          </Routes>
        </main>
      </div>
    </FilterProvider>
  );
}

export default function App() {
  const authed = !!getToken();
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/*" element={authed ? <Shell /> : <Navigate to="/login" replace />} />
    </Routes>
  );
}
