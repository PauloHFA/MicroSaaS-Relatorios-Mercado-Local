import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ArrowLeft, ArrowUpRight, Check, Copy, LineChart as LineChartIcon, Plus, X } from "lucide-react";
import { reports, type ReportFacts } from "../data/reports";
import {
  formatCurrency,
  formatDecimal,
  formatNumber,
  formatSigned,
  MIN_STATISTICAL_CELL,
} from "../data/reportEngine";
import { trackEvent } from "../lib/leads";

type ComparePageProps = {
  selectedIds: string[];
  onChangeIds: (ids: string[]) => void;
  onOpenReport: (report: ReportFacts) => void;
  onBack: () => void;
  onRequest: (city?: string, sector?: string) => void;
};

const SERIES_COLORS = ["#138a72", "#d69a62", "#2b5b84"];

function maxNonNull(values: Array<number | null>): number | null {
  const nums = values.filter((v): v is number => v !== null);
  return nums.length > 0 ? Math.max(...nums) : null;
}

export default function ComparePage({
  selectedIds,
  onChangeIds,
  onOpenReport,
  onBack,
  onRequest,
}: ComparePageProps) {
  const [pickerId, setPickerId] = useState("");
  const [copied, setCopied] = useState(false);

  const selectedReports = useMemo(() => {
    const resolved = selectedIds
      .map((id) => reports.find((item) => item.id === id))
      .filter((item): item is ReportFacts => Boolean(item));

    if (resolved.length >= 2) return resolved.slice(0, 3);
    if (resolved.length === 1) {
      const peer = reports.find(
        (item) => item.id !== resolved[0].id && item.sector === resolved[0].sector && !item.suppressed,
      );
      return peer ? [resolved[0], peer] : resolved;
    }

    const defaultPadarias = reports
      .filter((item) => item.sector === "Padarias" && !item.suppressed)
      .slice(0, 3);
    return defaultPadarias.length >= 2 ? defaultPadarias : reports.slice(0, 3);
  }, [selectedIds]);

  const availableToAdd = useMemo(
    () => reports.filter((item) => !selectedReports.some((sel) => sel.id === item.id)),
    [selectedReports],
  );

  const barData = useMemo(
    () =>
      selectedReports.map((item) => ({
        name: item.city,
        fullLabel: `${item.city} · ${item.sector}`,
        densidade: item.perThousand ?? 0,
        salario: item.averageSalary ?? 0,
        estabelecimentos: item.establishments ?? 0,
      })),
    [selectedReports],
  );

  const jobsOverlayData = useMemo(() => {
    const years = ["2022", "2023", "2024"];
    return years.map((ano) => {
      const row: Record<string, string | number> = { ano };
      selectedReports.forEach((rep) => {
        const pt = rep.annualSeries.find((p) => p.ano === ano);
        if (pt) row[rep.id] = pt.empregos;
      });
      return row;
    });
  }, [selectedReports]);

  function handleAddReport() {
    if (!pickerId || selectedReports.length >= 3) return;
    const nextIds = [...selectedReports.map((item) => item.id), pickerId];
    onChangeIds(nextIds);
    setPickerId("");
  }

  function handleRemoveReport(id: string) {
    if (selectedReports.length <= 2) return;
    onChangeIds(selectedReports.filter((item) => item.id !== id).map((item) => item.id));
  }

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      trackEvent("open_compare", selectedReports.map((r) => r.id).join(","));
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be unavailable
    }
  }

  const maxEstablishments = maxNonNull(selectedReports.map((r) => r.establishments));
  const maxPerThousand = maxNonNull(selectedReports.map((r) => r.perThousand));
  const maxBalance = maxNonNull(selectedReports.map((r) => r.balanceYoY));
  const maxSalary = maxNonNull(selectedReports.map((r) => r.averageSalary));
  const maxJobsYoY = maxNonNull(selectedReports.map((r) => r.jobsBalanceYoY));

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
          <button className="button button-outline" onClick={handleCopyLink}>
            {copied ? <Check size={15} /> : <Copy size={15} />}
            <span>{copied ? "Link copiado" : "Compartilhar"}</span>
          </button>
          <button
            className="button button-dark"
            onClick={() => onRequest(selectedReports[0]?.city, selectedReports[0]?.sector)}
          >
            Solicitar outra praça
          </button>
        </div>
      </header>

      <article className="report-content">
        <div className="report-hero">
          <div>
            <span className="eyebrow">COMPARADOR DE MERCADOS · DADOS OFICIAIS IBGE</span>
            <h1>Análise lado a lado</h1>
            <p>
              Compare até 3 combinações de município e classe CNAE da Paraíba para priorizar expansão ou atendimento.
            </p>
          </div>
          {selectedReports.length < 3 && (
            <div className="compare-picker">
              <select
                value={pickerId}
                onChange={(event) => setPickerId(event.target.value)}
                aria-label="Adicionar relatório à comparação"
              >
                <option value="">Adicionar mercado...</option>
                {availableToAdd.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.city} — {item.sector}
                  </option>
                ))}
              </select>
              <button className="button button-dark" onClick={handleAddReport} disabled={!pickerId}>
                <Plus size={15} /> Adicionar
              </button>
            </div>
          )}
        </div>

        <section className="compare-cards">
          {selectedReports.map((report, index) => (
            <div className="compare-header-card" key={report.id}>
              <div className="compare-card-top">
                <span className="series-dot" style={{ background: SERIES_COLORS[index] }} />
                <span className={report.suppressed ? "suppressed-badge" : "official-badge"}>
                  {report.suppressed ? `SIGILO < ${MIN_STATISTICAL_CELL}` : "IBGE OFICIAL"}
                </span>
                {selectedReports.length > 2 && (
                  <button
                    className="icon-btn"
                    onClick={() => handleRemoveReport(report.id)}
                    aria-label={`Remover ${report.sector} em ${report.city}`}
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
              <small>{report.city}, {report.state}</small>
              <h3>{report.sector}</h3>
              <p className="muted-meta">
                {report.cnae} · Pop. {formatNumber(report.population)} ({report.populationYear})
              </p>
              <button className="inline-link" onClick={() => onOpenReport(report)}>
                Abrir relatório completo <ArrowUpRight size={14} />
              </button>
            </div>
          ))}
        </section>

        <section className="compare-table-wrap">
          <table className="compare-table">
            <thead>
              <tr>
                <th>Indicador (IBGE CEMPRE 2024)</th>
                {selectedReports.map((report) => (
                  <th key={report.id}>
                    {report.city} · {report.sector}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Unidades locais ativas</td>
                {selectedReports.map((r) => (
                  <td
                    key={r.id}
                    className={
                      r.establishments !== null && r.establishments === maxEstablishments
                        ? "cell-leader"
                        : ""
                    }
                  >
                    {r.suppressed || r.establishments === null
                      ? `< ${MIN_STATISTICAL_CELL} (sigilo)`
                      : formatNumber(r.establishments)}
                  </td>
                ))}
              </tr>
              <tr>
                <td>Densidade (por mil hab.)</td>
                {selectedReports.map((r) => (
                  <td
                    key={r.id}
                    className={
                      r.perThousand !== null && r.perThousand === maxPerThousand
                        ? "cell-leader"
                        : ""
                    }
                  >
                    {r.suppressed || r.perThousand === null ? "Suprimido" : formatDecimal(r.perThousand)}
                  </td>
                ))}
              </tr>
              <tr>
                <td>Variação de unidades (2023→2024)</td>
                {selectedReports.map((r) => (
                  <td
                    key={r.id}
                    className={`${
                      r.balanceYoY === null ? "" : r.balanceYoY >= 0 ? "positive" : "negative"
                    } ${r.balanceYoY !== null && r.balanceYoY === maxBalance ? "cell-leader" : ""}`}
                  >
                    {r.suppressed || r.balanceYoY === null
                      ? "Suprimido"
                      : `${formatSigned(r.balanceYoY)} unid.`}
                  </td>
                ))}
              </tr>
              <tr>
                <td>Empregos assalariados</td>
                {selectedReports.map((r) => (
                  <td key={r.id}>
                    {r.suppressed || r.formalJobs === null ? "Suprimido" : formatNumber(r.formalJobs)}
                  </td>
                ))}
              </tr>
              <tr>
                <td>Variação de empregos (2023→2024)</td>
                {selectedReports.map((r) => (
                  <td
                    key={r.id}
                    className={`${
                      r.jobsBalanceYoY === null ? "" : r.jobsBalanceYoY >= 0 ? "positive" : "negative"
                    } ${r.jobsBalanceYoY !== null && r.jobsBalanceYoY === maxJobsYoY ? "cell-leader" : ""}`}
                  >
                    {r.suppressed || r.jobsBalanceYoY === null
                      ? "Suprimido"
                      : `${formatSigned(r.jobsBalanceYoY)} vagas`}
                  </td>
                ))}
              </tr>
              <tr>
                <td>Salário médio mensal estimado</td>
                {selectedReports.map((r) => (
                  <td
                    key={r.id}
                    className={
                      r.averageSalary !== null && r.averageSalary === maxSalary ? "cell-leader" : ""
                    }
                  >
                    {r.suppressed || r.averageSalary === null
                      ? "Suprimido"
                      : formatCurrency(r.averageSalary)}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </section>

        <section className="charts-grid">
          <div className="chart-card">
            <div className="chart-header">
              <div>
                <span>EMPREGO ASSALARIADO (IBGE CEMPRE)</span>
                <h3>Evolução anual de vínculos (2022–2024)</h3>
              </div>
            </div>
            <div className="chart">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={jobsOverlayData}>
                  <CartesianGrid stroke="#e6ebe8" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="ano" axisLine={false} tickLine={false} fontSize={12} />
                  <YAxis axisLine={false} tickLine={false} fontSize={11} />
                  <Tooltip formatter={(value) => formatNumber(Number(value))} />
                  <Legend />
                  {selectedReports.map((rep, index) => (
                    <Line
                      key={rep.id}
                      type="monotone"
                      dataKey={rep.id}
                      name={`${rep.city} · ${rep.sector}`}
                      stroke={SERIES_COLORS[index]}
                      strokeWidth={2.5}
                      dot={{ r: 4 }}
                      connectNulls={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="chart-card">
            <div className="chart-header">
              <div>
                <span>REMUNERAÇÃO ESTIMADA</span>
                <h3>Salário médio formal (R$)</h3>
              </div>
            </div>
            <div className="chart">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={barData}>
                  <CartesianGrid stroke="#e6ebe8" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" axisLine={false} tickLine={false} fontSize={11} />
                  <YAxis axisLine={false} tickLine={false} fontSize={11} />
                  <Tooltip formatter={(value) => formatCurrency(Number(value))} />
                  <Bar dataKey="salario" name="Salário médio" fill="#138a72" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </section>
      </article>
    </main>
  );
}
