import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowLeft,
  ArrowUpRight,
  Compass,
  GitCompareArrows,
  LineChart as LineChartIcon,
} from "lucide-react";
import { reports, type ReportFacts } from "../data/reports";
import {
  formatCurrency,
  formatDecimal,
  formatNumber,
  formatSigned,
} from "../data/reportEngine";

type OpportunitiesPageProps = {
  onOpenReport: (report: ReportFacts) => void;
  onCompareIds: (ids: string[]) => void;
  onBack: () => void;
  onRequest: (city?: string, sector?: string) => void;
};

const ALL_SECTORS = [...new Set(reports.map((item) => item.sector))];
const ALL_STATES = ["Todos os estados", ...new Set(reports.map((item) => item.stateName))];

export default function OpportunitiesPage({
  onOpenReport,
  onCompareIds,
  onBack,
  onRequest,
}: OpportunitiesPageProps) {
  const [sector, setSector] = useState(ALL_SECTORS[0] ?? "Padarias");
  const [stateFilter, setStateFilter] = useState("Todos os estados");

  const ranked = useMemo(() => {
    const items = reports
      .filter(
        (item) =>
          item.sector === sector &&
          !item.suppressed &&
          item.perThousand !== null &&
          (stateFilter === "Todos os estados" || item.stateName === stateFilter),
      )
      .map((item) => {
        const density = item.perThousand ?? 0;
        const benchmark = item.stateAvgPerThousand || 1;
        const gapPct = Number((((benchmark - density) / benchmark) * 100).toFixed(1));
        const gdpPerCapita = Math.round((item.municipalGdpThousands * 1000) / item.population);
        return { report: item, density, benchmark, gapPct, gdpPerCapita };
      })
      .sort((a, b) => a.density - b.density);

    return items;
  }, [sector, stateFilter]);

  const benchmarkDensity = ranked[0]?.benchmark ?? 0;
  const chartData = ranked.map((entry) => ({
    name: `${entry.report.city} (${entry.report.state})`,
    densidade: entry.density,
    belowAvg: entry.density < benchmarkDensity,
  }));

  const top3UnderservedIds = ranked.slice(0, 3).map((item) => item.report.id);

  return (
    <main className="report-page">
      <header className="topbar report-topbar">
        <div className="topbar-left">
          <button className="brand" onClick={onBack}>
            <span className="brand-mark">
              <LineChartIcon size={18} />
            </span>
            <span>Mercado Local</span>
          </button>
          <button className="back-link" onClick={onBack}>
            <ArrowLeft size={16} /> Voltar ao catálogo
          </button>
        </div>
        <div className="topbar-actions">
          {top3UnderservedIds.length >= 2 && (
            <button
              className="button button-outline"
              onClick={() => onCompareIds(top3UnderservedIds)}
            >
              <GitCompareArrows size={15} /> Comparar top 3 lacunas
            </button>
          )}
          <button className="button button-dark" onClick={() => onRequest("", sector)}>
            Solicitar outra cidade
          </button>
        </div>
      </header>

      <article className="report-content">
        <div className="report-hero">
          <div>
            <span className="eyebrow">RADAR DE LACUNAS DE OFERTA · {ranked.length} PRAÇAS OFICIAIS</span>
            <h1>Onde há menor densidade relativa?</h1>
            <p>
              Compare municípios brasileiros em um mesmo CNAE para identificar praças abaixo da
              densidade média (unidades por mil habitantes), cruzando porte populacional e PIB per capita.
            </p>
          </div>
          <div className="opportunities-controls">
            <label>
              Setor (CNAE)
              <select value={sector} onChange={(e) => setSector(e.target.value)} aria-label="Setor">
                {ALL_SECTORS.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Estado
              <select
                value={stateFilter}
                onChange={(e) => setStateFilter(e.target.value)}
                aria-label="Estado"
              >
                {ALL_STATES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <section className="chart-card" style={{ marginBottom: 14 }}>
          <div className="chart-header">
            <div>
              <span>DENSIDADE SETORIAL COMPARADA (UNIDADES / MIL HABITANTES)</span>
              <h3>
                {sector} — linha tracejada = média dos mercados analisados ({formatDecimal(benchmarkDensity)} / mil hab.)
              </h3>
            </div>
            <span className="trend-badge positive">
              <Compass size={13} /> Verde = abaixo da densidade média
            </span>
          </div>
          <div className="chart" style={{ height: 260 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid stroke="#e6ebe8" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" axisLine={false} tickLine={false} fontSize={11} />
                <YAxis axisLine={false} tickLine={false} fontSize={11} />
                <ReferenceLine y={benchmarkDensity} stroke="#17312b" strokeDasharray="4 4" />
                <Tooltip
                  formatter={(value) => [
                    `${formatDecimal(Number(value))} / mil hab.`,
                    "Densidade local",
                  ]}
                />
                <Bar dataKey="densidade" radius={[5, 5, 0, 0]}>
                  {chartData.map((entry) => (
                    <Cell
                      key={entry.name}
                      fill={entry.belowAvg ? "#138a72" : "#d69a62"}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="compare-table-wrap">
          <table className="compare-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Município / UF</th>
                <th>População</th>
                <th>PIB per capita</th>
                <th>Densidade (/mil hab.)</th>
                <th>Lacuna vs média</th>
                <th>Var. unidades</th>
                <th>Salário médio</th>
                <th>Ação</th>
              </tr>
            </thead>
            <tbody>
              {ranked.map((entry, idx) => (
                <tr key={entry.report.id}>
                  <td>{idx + 1}</td>
                  <td>
                    <strong>{entry.report.city}</strong>, {entry.report.state}
                  </td>
                  <td>{formatNumber(entry.report.population)}</td>
                  <td>{formatCurrency(entry.gdpPerCapita)}</td>
                  <td>{formatDecimal(entry.density)}</td>
                  <td>
                    <span className={`gap-badge ${entry.gapPct > 0 ? "gap-positive" : "gap-neutral"}`}>
                      {entry.gapPct > 0
                        ? `-${formatDecimal(entry.gapPct)}% (abaixo da média)`
                        : `+${formatDecimal(Math.abs(entry.gapPct))}% (acima)`}
                    </span>
                  </td>
                  <td
                    className={
                      (entry.report.balanceYoY ?? 0) >= 0 ? "positive" : "negative"
                    }
                  >
                    {entry.report.balanceYoY !== null
                      ? formatSigned(entry.report.balanceYoY)
                      : "—"}
                  </td>
                  <td>
                    {entry.report.averageSalary
                      ? formatCurrency(entry.report.averageSalary)
                      : "N/D"}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="inline-link"
                      onClick={() => onOpenReport(entry.report)}
                    >
                      Abrir <ArrowUpRight size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </article>
    </main>
  );
}
