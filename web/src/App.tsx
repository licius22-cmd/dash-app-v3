import { Navigate, Route, Routes } from "react-router-dom";
import { getToken } from "./lib/api";
import { FilterProvider } from "./lib/filters";
import { Sidebar } from "./components/Sidebar";
import Login from "./pages/Login";
import Summary from "./pages/Summary";
import CreativeSearch from "./pages/CreativeSearch";
import Accounts from "./pages/Accounts";
import FunnelPage from "./pages/Funnel";
import Losers from "./pages/Losers";
import Geo from "./pages/Geo";
import ScaleQueue from "./pages/ScaleQueue";
import Settings from "./pages/Settings";

function Shell() {
  return (
    <FilterProvider>
      <div className="layout">
        <Sidebar />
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
            <Route path="*" element={<Navigate to="/" replace />} />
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
