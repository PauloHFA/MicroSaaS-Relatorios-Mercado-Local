import { useEffect, useMemo, useState, type CSSProperties } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  BellRing,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  Download,
  FileJson,
  FileSpreadsheet,
  GitCompareArrows,
  LineChart,
  Lock,
  MapPin,
  Palette,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  Upload,
  X,
} from "lucide-react";
import type { ReportFacts } from "../data/reports";
import {
  buildNarrative,
  formatCurrency,
  formatDecimal,
  formatGdp,
  formatNumber,
  formatSigned,
  MIN_STATISTICAL_CELL,
} from "../data/reportEngine";
import {
  buildApiUrl,
  generateNarrativeViaApi,
  isBackendConfigured,
  type ApiNarrativeResult,
} from "../lib/api";
import {
  hasFullReportAccess,
  isFreeShowcase,
  type AccountState,
  type CheckoutPlan,
} from "../lib/entitlements";
import { downloadReportCsv, downloadReportJson } from "../lib/export";
import { trackEvent } from "../lib/leads";

type WhiteLabelConfig = {
  enabled: boolean;
  officeName: string;
  subtitle: string;
  accentColor: string;
  logoDataUrl: string;
};

const WHITELABEL_KEY = "mercado_local_whitelabel_v1";

const DEFAULT_WHITELABEL: WhiteLabelConfig = {
  enabled: false,
  officeName: "Contabilidade Exemplo & Associados",
  subtitle: "CRC-PB 000000/O · Inteligência para MEI e PMEs",
  accentColor: "#0f4c42",
  logoDataUrl: "",
};

const ACCENT_PRESETS = [
  { label: "Verde Petróleo", value: "#0f4c42" },
  { label: "Azul Executivo", value: "#1d3557" },
  { label: "Grafite", value: "#2b2d42" },
  { label: "Vinho Editorial", value: "#6b2737" },
];

function loadWhiteLabel(): WhiteLabelConfig {
  try {
    const raw = window.localStorage.getItem(WHITELABEL_KEY);
    if (!raw) return DEFAULT_WHITELABEL;
    return { ...DEFAULT_WHITELABEL, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_WHITELABEL;
  }
}

type ReportPageProps = {
  report: ReportFacts;
  account: AccountState;
  onBack: () => void;
  onCompare: (report: ReportFacts) => void;
  onRequest: (city: string, sector: string) => void;
  onOpenCheckout: (plan: CheckoutPlan, report: ReportFacts) => void;
  onToggleAlert: (report: ReportFacts) => void;
};

export default function ReportPage({
  report,
  account,
  onBack,
  onCompare,
  onRequest,
  onOpenCheckout,
  onToggleAlert,
}: ReportPageProps) {
  const localNarrative = useMemo(() => buildNarrative(report), [report]);
  const [apiResult, setApiResult] = useState<ApiNarrativeResult | null>(null);
  const [apiLoading, setApiLoading] = useState(false);
  const [apiError, setApiError] = useState("");
  const [auditOpen, setAuditOpen] = useState(false);
  const [brandDrawerOpen, setBrandDrawerOpen] = useState(false);
  const [whiteLabel, setWhiteLabel] = useState<WhiteLabelConfig>(loadWhiteLabel);
  const [logoError, setLogoError] = useState("");
  const [copied, setCopied] = useState(false);

  const narrative = apiResult
    ? {
        ...localNarrative,
        text: apiResult.text,
        paragraphs: apiResult.paragraphs,
        status: apiResult.status,
        suppressed: apiResult.verification.suppressed,
        invalidNumbers: apiResult.verification.invalidNumbers,
        verifiedNumbers: apiResult.verification.verifiedNumbers,
        semanticChecks: apiResult.verification.semanticChecks,
      }
    : localNarrative;

  useEffect(() => {
    setApiResult(null);
    setApiError("");
  }, [report.id]);

  async function handleGenerateViaApi(forceRefresh = false) {
    setApiLoading(true);
    setApiError("");
    try {
      const result = await generateNarrativeViaApi(report.id, forceRefresh);
      setApiResult(result);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : "Falha ao consultar API.");
    } finally {
      setApiLoading(false);
    }
  }

  useEffect(() => {
    trackEvent("view_report", report.id);
  }, [report.id]);

  useEffect(() => {
    try {
      window.localStorage.setItem(WHITELABEL_KEY, JSON.stringify(whiteLabel));
    } catch {
      // Ignore storage failures
    }
  }, [whiteLabel]);

  function handleLogoUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 512 * 1024) {
      setLogoError("A imagem deve ter no máximo 512 KB.");
      return;
    }
    setLogoError("");
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setWhiteLabel((prev) => ({ ...prev, enabled: true, logoDataUrl: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  }

  function handleExportPdf() {
    trackEvent("export_pdf", report.id);
    if (isBackendConfigured()) {
      const params = new URLSearchParams();
      if (whiteLabel.enabled) {
        params.set("officeName", whiteLabel.officeName);
        params.set("subtitle", whiteLabel.subtitle);
        params.set("accentColor", whiteLabel.accentColor);
      }
      const query = params.toString();
      const url = buildApiUrl(`/api/reports/${encodeURIComponent(report.id)}/pdf${query ? `?${query}` : ""}`);
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }
    window.print();
  }

  const fullAccess = hasFullReportAccess(account, report.id);
  const freeShowcase = isFreeShowcase(report.id);
  const hasAlert = account.alerts.some((item) => item.reportId === report.id);

  const brandStyle = {
    "--brand-accent": whiteLabel.enabled ? whiteLabel.accentColor : "#138a72",
  } as CSSProperties;

  const densityDiff =
    report.perThousand !== null
      ? Number((report.perThousand - report.stateAvgPerThousand).toFixed(2))
      : null;
  const salaryDiff =
    report.averageSalary !== null && report.averageSalary > 0
      ? report.averageSalary - report.stateAvgSalary
      : null;

  return (
    <main className="report-page" style={brandStyle}>
      <header className="topbar report-topbar">
        <div className="topbar-left">
          <button className="brand" onClick={onBack}>
            <span className="brand-mark">
              <LineChart size={18} />
            </span>
            <span>Mercado Local</span>
          </button>
          <button className="back-link" onClick={onBack}>
            <ArrowLeft size={16} /> Voltar ao catálogo
          </button>
        </div>

        <div className="topbar-actions">
          <button
            className={`button button-outline hide-sm ${hasAlert ? "button-active-pill" : ""}`}
            onClick={() => onToggleAlert(report)}
            title="Monitorar mudança de tendência deste setor"
          >
            {hasAlert ? <BellRing size={15} /> : <Bell size={15} />}
            <span>{hasAlert ? "Alerta ativo" : "Criar alerta"}</span>
          </button>
          <button
            className={`button button-outline ${whiteLabel.enabled ? "button-active-pill" : ""}`}
            onClick={() => {
              setBrandDrawerOpen((open) => !open);
              trackEvent("toggle_whitelabel", report.id);
            }}
          >
            <Palette size={15} />
            <span>Marca branca</span>
          </button>
          <button className="button button-outline hide-xs" onClick={() => onCompare(report)}>
            <GitCompareArrows size={15} />
            <span>Comparar</span>
          </button>
          <button className="button button-outline hide-sm" onClick={handleCopyLink}>
            {copied ? <Check size={15} /> : <Copy size={15} />}
            <span>{copied ? "Copiado" : "Link"}</span>
          </button>
          <button className="button button-dark" onClick={handleExportPdf}>
            <Download size={15} />
            <span>Exportar PDF</span>
          </button>
        </div>
      </header>

      {brandDrawerOpen && (
        <section className="whitelabel-drawer" aria-label="Configuração de marca branca">
          <div className="whitelabel-inner">
            <div className="whitelabel-header">
              <div>
                <strong>Modo Marca Branca (Preview e PDF)</strong>
                <span>Personalize o cabeçalho e o rodapé com a identidade do seu escritório ou consultoria.</span>
              </div>
              <div className="whitelabel-controls-top">
                <label className="switch-label">
                  <input
                    type="checkbox"
                    checked={whiteLabel.enabled}
                    onChange={(event) =>
                      setWhiteLabel((prev) => ({ ...prev, enabled: event.target.checked }))
                    }
                  />
                  <span>{whiteLabel.enabled ? "Ativado" : "Desativado"}</span>
                </label>
                <button className="icon-btn" onClick={() => setBrandDrawerOpen(false)} aria-label="Fechar painel">
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="whitelabel-grid">
              <label>
                Nome do escritório / empresa
                <input
                  value={whiteLabel.officeName}
                  onChange={(event) =>
                    setWhiteLabel((prev) => ({ ...prev, enabled: true, officeName: event.target.value }))
                  }
                  placeholder="Ex.: Contabilidade Exemplo"
                />
              </label>
              <label>
                Subtítulo / CRC / contato
                <input
                  value={whiteLabel.subtitle}
                  onChange={(event) =>
                    setWhiteLabel((prev) => ({ ...prev, enabled: true, subtitle: event.target.value }))
                  }
                  placeholder="Ex.: CRC-PB 000000/O · contato@escritorio.com.br"
                />
              </label>
              <div>
                <span className="field-caption">Cor principal</span>
                <div className="swatch-row">
                  {ACCENT_PRESETS.map((preset) => (
                    <button
                      key={preset.value}
                      type="button"
                      className={`swatch ${whiteLabel.accentColor === preset.value ? "active" : ""}`}
                      style={{ background: preset.value }}
                      title={preset.label}
                      onClick={() =>
                        setWhiteLabel((prev) => ({ ...prev, enabled: true, accentColor: preset.value }))
                      }
                    />
                  ))}
                </div>
              </div>
              <div>
                <span className="field-caption">Logotipo (local, máx. 512 KB)</span>
                <div className="logo-upload-row">
                  <label className="upload-btn">
                    <Upload size={14} />
                    <span>Enviar imagem</span>
                    <input type="file" accept="image/*" onChange={handleLogoUpload} hidden />
                  </label>
                  {whiteLabel.logoDataUrl && (
                    <button
                      type="button"
                      className="inline-link"
                      onClick={() => setWhiteLabel((prev) => ({ ...prev, logoDataUrl: "" }))}
                    >
                      Remover logo
                    </button>
                  )}
                </div>
                {logoError && <span className="upload-error">{logoError}</span>}
              </div>
            </div>
          </div>
        </section>
      )}

      <article className="report-content">
        {whiteLabel.enabled && (
          <div className="whitelabel-banner" style={{ borderColor: whiteLabel.accentColor }}>
            <div className="whitelabel-brand-info">
              {whiteLabel.logoDataUrl ? (
                <img src={whiteLabel.logoDataUrl} alt={whiteLabel.officeName} className="whitelabel-logo" />
              ) : (
                <span className="whitelabel-monogram" style={{ background: whiteLabel.accentColor }}>
                  {whiteLabel.officeName.slice(0, 2).toUpperCase() || "ML"}
                </span>
              )}
              <div>
                <strong>{whiteLabel.officeName || "Seu Escritório"}</strong>
                <span>{whiteLabel.subtitle}</span>
              </div>
            </div>
            <span className="whitelabel-tag">ESTUDO PREPARADO SOB MEDIDA</span>
          </div>
        )}

        {report.sample ? (
          <div className="sample-notice">
            <AlertTriangle size={16} />
            <span>
              <strong>Amostra sintética de demonstração:</strong> números simulados para validar o formato e o motor de auditoria.
            </span>
          </div>
        ) : (
          <div className="provenance-bar">
            <Database size={15} />
            <span>
              <strong>Dados oficiais IBGE SIDRA</strong> (Cód. IBGE {report.ibgeCode}) · PIB Municipal{" "}
              {report.gdpYear}: <strong>{formatGdp(report.municipalGdpThousands)}</strong> ·
              Processado via DuckDB SQL determinístico
            </span>
            <span className={`tier-pill ${fullAccess ? "tier-unlocked" : "tier-preview"}`}>
              {freeShowcase
                ? "VITRINE GRATUITA"
                : fullAccess
                  ? "ACESSO COMPLETO"
                  : "RESUMO GRATUITO"}
            </span>
          </div>
        )}

        <div className="report-hero">
          <div>
            <span className="eyebrow">RELATÓRIO DE MERCADO LOCAL · {report.cnae}</span>
            <h1>
              {report.sector} em {report.city}
            </h1>
            <p>
              <MapPin size={16} /> {report.city}, {report.stateName} · População ({report.populationYear}):{" "}
              {formatNumber(report.population)} hab. · Gerado em {report.updatedAt}
            </p>
            <small className="cnae-subtitle">{report.cnaeOfficialName}</small>
          </div>

          <button
            type="button"
            className={`quality-seal ${narrative.status === "approved" ? "seal-approved" : "seal-blocked"}`}
            onClick={() => setAuditOpen((open) => !open)}
            aria-expanded={auditOpen}
          >
            {narrative.status === "approved" ? <ShieldCheck size={22} /> : <ShieldAlert size={22} />}
            <div>
              <strong>
                {narrative.status === "approved" ? "Números verificados" : "Publicação bloqueada"}
              </strong>
              <span>
                {narrative.status === "approved"
                  ? `${narrative.verifiedNumbers.length} números conferidos · Ver auditoria`
                  : `${narrative.invalidNumbers.length} divergência(s) detectada(s)`}
              </span>
            </div>
            {auditOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
        </div>

        {auditOpen && (
          <section className="audit-panel" aria-label="Auditoria automática do relatório">
            <div className="audit-columns">
              <div>
                <h4>Números verificados contra o JSON de fatos ({narrative.verifiedNumbers.length})</h4>
                <div className="audit-chips">
                  {narrative.verifiedNumbers.map((item, idx) => (
                    <span
                      key={`${item.raw}-${idx}`}
                      className={`audit-chip ${item.valid ? "chip-ok" : "chip-fail"}`}
                    >
                      <strong>{item.raw}</strong>
                      <small>{item.matchedField ?? "Não encontrado nos fatos"}</small>
                    </span>
                  ))}
                </div>
              </div>
              <div>
                <h4>Checagens semânticas e de conformidade</h4>
                <ul className="audit-checks">
                  {narrative.semanticChecks.map((check) => (
                    <li key={check.rule} className={check.passed ? "check-ok" : "check-fail"}>
                      {check.passed ? <Check size={15} /> : <ShieldAlert size={15} />}
                      <div>
                        <strong>{check.rule}</strong>
                        <span>{check.message}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="api-audit-bar">
              {isBackendConfigured() ? (
                <>
                  <div className="api-audit-meta">
                    {apiResult ? (
                      <span>
                        <strong>API Fase 3:</strong> {apiResult.provider} ({apiResult.model}) ·{" "}
                        {apiResult.cacheHit ? "Cache hit (0 tokens)" : `${apiResult.attempts} tentativa(s), ${apiResult.correctionsTriggered} correção(ões), ${apiResult.totalTokens} tokens`} ·{" "}
                        Hash <code>{apiResult.factsHash}</code>
                      </span>
                    ) : (
                      <span>
                        <strong>API Fase 3 conectada:</strong> gere ou reaudite a narrativa sob demanda usando cache, fila e orçamento diário de tokens.
                      </span>
                    )}
                    {apiError && <span className="upload-error">{apiError}</span>}
                  </div>
                  <div className="api-audit-actions">
                    <button
                      type="button"
                      className="button button-outline"
                      disabled={apiLoading}
                      onClick={() => handleGenerateViaApi(false)}
                    >
                      <RefreshCw size={14} />
                      <span>{apiLoading ? "Auditando..." : "Consultar cache / API"}</span>
                    </button>
                    <button
                      type="button"
                      className="button button-dark"
                      disabled={apiLoading}
                      onClick={() => handleGenerateViaApi(true)}
                    >
                      <span>Regenerar sob demanda</span>
                    </button>
                  </div>
                </>
              ) : (
                <span className="api-hint">
                  Verificação executada localmente no navegador. Para ativar geração via LLM, cache SQLite e telemetria de tokens, inicie <code>uvicorn backend.main:app --port 8000</code> e defina <code>VITE_API_BASE_URL=http://localhost:8000</code>.
                </span>
              )}
            </div>
          </section>
        )}

        <section className="metric-grid">
          <div className="metric-card">
            <span>Unidades locais ({report.latestYear})</span>
            <strong>
              {narrative.suppressed || report.establishments === null
                ? `< ${MIN_STATISTICAL_CELL}`
                : formatNumber(report.establishments)}
            </strong>
            <small
              className={
                narrative.suppressed || report.balanceYoY === null
                  ? ""
                  : report.balanceYoY >= 0
                    ? "positive"
                    : "negative"
              }
            >
              {narrative.suppressed || report.balanceYoY === null
                ? "suprimido por sigilo estatístico"
                : `${formatSigned(report.balanceYoY)} vs ${report.previousYear}`}
            </small>
          </div>
          <div className="metric-card">
            <span>Por mil habitantes</span>
            <strong>
              {narrative.suppressed || report.perThousand === null
                ? "Suprimido"
                : formatDecimal(report.perThousand)}
            </strong>
            <small>
              média PB: {formatDecimal(report.stateAvgPerThousand)}{" "}
              {!narrative.suppressed &&
                densityDiff !== null &&
                `(${densityDiff >= 0 ? "+" : ""}${formatDecimal(densityDiff)})`}
            </small>
          </div>
          <div className="metric-card">
            <span>Empregos assalariados</span>
            <strong>
              {narrative.suppressed || report.formalJobs === null
                ? "Suprimido"
                : formatNumber(report.formalJobs)}
            </strong>
            <small
              className={
                narrative.suppressed || report.jobsBalanceYoY === null
                  ? ""
                  : report.jobsBalanceYoY >= 0
                    ? "positive"
                    : "negative"
              }
            >
              {narrative.suppressed || report.jobsBalanceYoY === null
                ? "proteção de célula pequena"
                : `${formatSigned(report.jobsBalanceYoY)} vagas vs ${report.previousYear}`}
            </small>
          </div>
          <div className="metric-card">
            <span>Salário médio estimado</span>
            <strong>
              {narrative.suppressed || report.averageSalary === null
                ? "Suprimido"
                : report.averageSalary > 0
                  ? formatCurrency(report.averageSalary)
                  : "N/D"}
            </strong>
            <small>
              média PB: {formatCurrency(report.stateAvgSalary)}{" "}
              {!narrative.suppressed && salaryDiff !== null && `(${formatSigned(salaryDiff)})`}
            </small>
          </div>
        </section>

        <div className="report-layout">
          <section className="narrative-panel">
            <span className="section-kicker">VISÃO EXECUTIVA VERIFICADA</span>
            {narrative.status === "blocked" ? (
              <div className="blocked-banner">
                <ShieldAlert size={22} />
                <div>
                  <h3>Publicação da narrativa bloqueada pelo verificador</h3>
                  <p>
                    Foram encontradas inconsistências entre o texto gerado e o JSON determinístico de fatos.
                    Corrija antes de liberar para clientes.
                  </p>
                  {narrative.invalidNumbers.length > 0 && (
                    <p>
                      <strong>Números não reconhecidos:</strong> {narrative.invalidNumbers.join(", ")}
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div className="narrative-body">
                {(fullAccess ? narrative.paragraphs : narrative.paragraphs.slice(0, 1)).map(
                  (paragraph, index) => (
                    <p className={index === 0 ? "narrative" : "narrative-secondary"} key={index}>
                      {paragraph}
                    </p>
                  ),
                )}
              </div>
            )}

            {!fullAccess && (
              <div className="paywall-card">
                <div className="paywall-copy">
                  <span className="section-kicker">CAMADA PAGA · RELATÓRIO COMPLETO</span>
                  <h3>Desbloqueie a análise completa, séries 2022–2024 e exportação CSV/JSON</h3>
                  <p>
                    Você está visualizando o resumo gratuito (vitrine). Libere este relatório avulso
                    ou ative uma assinatura com marca branca e alertas mensais.
                  </p>
                </div>
                <div className="paywall-actions">
                  <button
                    className="button button-accent"
                    onClick={() => onOpenCheckout("avulso", report)}
                  >
                    <Unlock size={15} /> Desbloquear avulso — R$ 49
                  </button>
                  <button
                    className="button button-dark"
                    onClick={() => onOpenCheckout("assinatura", report)}
                  >
                    Assinar catálogo completo — R$ 149/mês
                  </button>
                </div>
              </div>
            )}

            {fullAccess && (
              <div className="export-row">
                <span>Exportar dados estruturados:</span>
                <button
                  type="button"
                  className="button button-outline"
                  onClick={() => downloadReportCsv(report)}
                >
                  <FileSpreadsheet size={14} /> Baixar CSV (Excel)
                </button>
                <button
                  type="button"
                  className="button button-outline"
                  onClick={() => downloadReportJson(report)}
                >
                  <FileJson size={14} /> Baixar JSON de fatos
                </button>
              </div>
            )}

            <div className="insight">
              <ShieldCheck size={18} />
              <span>
                <strong>Como interpretar com cautela:</strong> o CEMPRE/IBGE cobre organizações formais
                registradas no CNPJ, excluindo a economia informal e MEIs sem vínculos assalariados
                retratados na folha. CNPJ ativo não equivale necessariamente a estabelecimento em
                plena operação; use estes números como diagnóstico inicial.
              </span>
            </div>
          </section>

          <aside className="report-action">
            <span>RELATÓRIO SOB DEMANDA</span>
            <h3>Quer este estudo para outra cidade?</h3>
            <p>
              Solicite uma análise atualizada com dados oficiais ou ative a entrega em marca branca para seus clientes.
            </p>
            <button
              className="button button-accent"
              onClick={() => onRequest(`${report.city} - ${report.state}`, report.sector)}
            >
              Solicitar sob demanda
            </button>
            <button
              className="button button-ghost-light"
              onClick={() => onCompare(report)}
            >
              <GitCompareArrows size={15} /> Comparar com outras cidades
            </button>
          </aside>
        </div>

        {!fullAccess ? null : narrative.suppressed ? (
          <section className="suppressed-charts-notice">
            <Lock size={20} />
            <div>
              <h3>Gráficos suprimidos por sigilo estatístico</h3>
              <p>
                Como este recorte reúne menos de {MIN_STATISTICAL_CELL} unidades locais ativas no
                CEMPRE {report.latestYear}, as séries anuais de unidades e empregos foram omitidas
                diretamente na consulta SQL do DuckDB para impedir identificação indireta.
              </p>
            </div>
          </section>
        ) : (
          <section className="charts-grid">
            <div className="chart-card">
              <div className="chart-header">
                <div>
                  <span>MERCADO FORMAL (IBGE CEMPRE)</span>
                  <h3>Evolução de empregos assalariados (2022–{report.latestYear})</h3>
                </div>
                {report.jobsBalanceYoY !== null && (
                  <span className={report.jobsBalanceYoY >= 0 ? "trend-badge positive" : "trend-badge negative"}>
                    {formatSigned(report.jobsBalanceYoY)} vs {report.previousYear}
                  </span>
                )}
              </div>
              <div className="chart">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={report.annualSeries}>
                    <CartesianGrid stroke="#e6ebe8" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="ano" axisLine={false} tickLine={false} fontSize={12} />
                    <YAxis axisLine={false} tickLine={false} fontSize={11} />
                    <Tooltip
                      formatter={(value) => [formatNumber(Number(value)), "Assalariados"]}
                    />
                    <Bar dataKey="empregos" name="Assalariados" fill="#138a72" radius={[5, 5, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="chart-card">
              <div className="chart-header">
                <div>
                  <span>PRESENÇA EMPRESARIAL (IBGE CEMPRE)</span>
                  <h3>Unidades locais ativas (2022–{report.latestYear})</h3>
                </div>
                {report.balanceYoY !== null && (
                  <span className={report.balanceYoY >= 0 ? "trend-badge positive" : "trend-badge negative"}>
                    {formatSigned(report.balanceYoY)} vs {report.previousYear}
                  </span>
                )}
              </div>
              <div className="chart">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={report.annualSeries}>
                    <CartesianGrid stroke="#e6ebe8" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="ano" axisLine={false} tickLine={false} fontSize={12} />
                    <YAxis axisLine={false} tickLine={false} fontSize={11} />
                    <Tooltip
                      formatter={(value) => [formatNumber(Number(value)), "Unidades locais"]}
                    />
                    <Bar dataKey="unidades" name="Unidades locais" fill="#d69a62" radius={[5, 5, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </section>
        )}

        <section className="methodology">
          <h3>Metodologia, fontes oficiais e datas de referência</h3>
          <div className="source-cards">
            {report.sources.map((source) => (
              <div className="source-item" key={source.name}>
                <div className="source-title">
                  <Check size={15} />
                  <strong>{source.name}</strong>
                </div>
                <span className="source-date">Referência: {source.referenceDate} · {source.attribution}</span>
                <small>{source.scope}</small>
              </div>
            ))}
          </div>

          <div className="legal-box">
            <Lock size={16} />
            <div>
              <p>
                <strong>Privacidade e sigilo estatístico:</strong> o pipeline DuckDB processa
                exclusivamente agregados oficiais por município e classe CNAE, sem nomes de sócios
                (LGPD). Células com menos de {MIN_STATISTICAL_CELL} unidades locais são suprimidas
                na própria camada SQL antes da exportação.
              </p>
              <p>
                <strong>Limitações e aviso de responsabilidade:</strong> as séries anuais do CEMPRE
                e do PIB municipal possuem defasagem oficial de divulgação e não refletem a economia
                informal ou MEIs sem assalariados. Este relatório tem caráter estritamente
                informativo e não constitui consultoria jurídica, contábil ou recomendação de investimento.
              </p>
            </div>
          </div>

          {whiteLabel.enabled && (
            <div className="whitelabel-footer">
              Preparado por <strong>{whiteLabel.officeName}</strong>
              {whiteLabel.subtitle ? ` · ${whiteLabel.subtitle}` : ""} · Base metodológica Mercado Local
            </div>
          )}
        </section>
      </article>
    </main>
  );
}
