import type { ReportFacts } from "../data/reports";
import { isReportSuppressed, MIN_STATISTICAL_CELL } from "../data/reportEngine";

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? "" : String(value);
  if (/[;"\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildReportCsv(report: ReportFacts): string {
  const suppressed = isReportSuppressed(report);
  const rows: Array<Array<string | number | null>> = [
    ["Secao", "Indicador", "Valor", "Referencia"],
    ["Identificacao", "Municipio", `${report.city} - ${report.state}`, `IBGE ${report.ibgeCode}`],
    ["Identificacao", "Setor", report.sector, report.cnae],
    ["Identificacao", "Populacao", report.population, `IBGE ${report.populationYear}`],
    ["Identificacao", "PIB Municipal (R$ mil)", report.municipalGdpThousands, `IBGE ${report.gdpYear}`],
    ["Conformidade", "Sigilo estatistico (< 5)", suppressed ? "Sim" : "Nao", `Limite ${MIN_STATISTICAL_CELL}`],
  ];

  if (suppressed) {
    rows.push(
      ["Indicadores", "Unidades locais ativas", `< ${MIN_STATISTICAL_CELL} (suprimido)`, String(report.latestYear)],
      ["Indicadores", "Empregos assalariados", "Suprimido", String(report.latestYear)],
      ["Indicadores", "Salario medio mensal estimado (R$)", "Suprimido", String(report.latestYear)],
    );
  } else {
    rows.push(
      ["Indicadores", "Unidades locais ativas", report.establishments, String(report.latestYear)],
      ["Indicadores", "Variacao anual unidades", report.balanceYoY, `${report.previousYear}->${report.latestYear}`],
      ["Indicadores", "Densidade por mil habitantes", report.perThousand, String(report.latestYear)],
      ["Indicadores", "Empregos assalariados", report.formalJobs, String(report.latestYear)],
      ["Indicadores", "Variacao anual empregos", report.jobsBalanceYoY, `${report.previousYear}->${report.latestYear}`],
      ["Indicadores", "Salario medio mensal estimado (R$)", report.averageSalary, String(report.latestYear)],
    );
  }

  rows.push(
    ["Benchmark", "Media estadual densidade (/mil hab.)", report.stateAvgPerThousand, report.stateName],
    ["Benchmark", "Media estadual salario (R$)", report.stateAvgSalary, report.stateName],
  );

  if (!suppressed) {
    for (const point of report.annualSeries) {
      rows.push(
        ["Serie anual", `Unidades locais (${point.ano})`, point.unidades, "IBGE CEMPRE 9528"],
        ["Serie anual", `Empregos assalariados (${point.ano})`, point.empregos, "IBGE CEMPRE 9528"],
      );
    }
  }

  for (const src of report.sources) {
    rows.push(["Fonte", src.name, src.referenceDate, src.attribution]);
  }

  const body = rows.map((row) => row.map(escapeCsvCell).join(";")).join("\r\n");
  return `\ufeff${body}\r\n`;
}

export function buildReportJson(report: ReportFacts): string {
  return JSON.stringify(report, null, 2);
}

function triggerDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function downloadReportCsv(report: ReportFacts): void {
  triggerDownload(buildReportCsv(report), `${report.id}.csv`, "text/csv;charset=utf-8;");
}

export function downloadReportJson(report: ReportFacts): void {
  triggerDownload(buildReportJson(report), `${report.id}.json`, "application/json;charset=utf-8;");
}
