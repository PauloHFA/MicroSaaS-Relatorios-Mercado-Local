import { useEffect, useMemo, useState, type CSSProperties } from "react";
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
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  GitCompareArrows,
  LineChart,
  Lock,
  MapPin,
  Palette,
  ShieldAlert,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";
import type { ReportFacts } from "../data/reports";
import {
  buildNarrative,
  formatCurrency,
  formatDecimal,
  formatNumber,
  formatSigned,
  MIN_STATISTICAL_CELL,
} from "../data/reportEngine";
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
  onBack: () => void;
  onCompare: (report: ReportFacts) => void;
  onRequest: (city: string, sector: string) => void;
};

export default function ReportPage({
  report,
  onBack,
  onCompare,
  onRequest,
}: ReportPageProps) {
  const narrative = useMemo(() => buildNarrative(report), [report]);
  const [auditOpen, setAuditOpen] = useState(false);
  const [brandDrawerOpen, setBrandDrawerOpen] = useState(false);
  const [whiteLabel, setWhiteLabel] = useState<WhiteLabelConfig>(loadWhiteLabel);
  const [logoError, setLogoError] = useState("");
  const [copied, setCopied] = useState(false);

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
    window.print();
  }

  const brandStyle = {
    "--brand-accent": whiteLabel.enabled ? whiteLabel.accentColor : "#138a72",
  } as CSSProperties;

  const densityDiff = Number((report.perThousand - report.stateAvgPerThousand).toFixed(2));
  const salaryDiff = report.averageSalary - report.stateAvgSalary;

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

        {report.sample && (
          <div className="sample-notice">
            <AlertTriangle size={16} />
            <span>
              <strong>Amostra sintética de demonstração:</strong> números simulados para validar o formato e o motor de auditoria. Não utilize para decisões comerciais reais.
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
              <MapPin size={16} /> {report.city}, {report.stateName} · População:{" "}
              {formatNumber(report.population)} hab. · Atualizado em {report.updatedAt}
            </p>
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
          </section>
        )}

        <section className="metric-grid">
          <div className="metric-card">
            <span>Estabelecimentos ativos</span>
            <strong>
              {narrative.suppressed ? `< ${MIN_STATISTICAL_CELL}` : formatNumber(report.establishments)}
            </strong>
            <small className={report.balance12m >= 0 ? "positive" : "negative"}>
              {narrative.suppressed
                ? "suprimido por sigilo estatístico"
                : `${formatSigned(report.balance12m)} CNPJs em 12 meses`}
            </small>
          </div>
          <div className="metric-card">
            <span>Por mil habitantes</span>
            <strong>
              {narrative.suppressed ? "Suprimido" : formatDecimal(report.perThousand)}
            </strong>
            <small>
              média PB: {formatDecimal(report.stateAvgPerThousand)}{" "}
              {!narrative.suppressed && `(${densityDiff >= 0 ? "+" : ""}${formatDecimal(densityDiff)})`}
            </small>
          </div>
          <div className="metric-card">
            <span>Empregos formais (RAIS)</span>
            <strong>
              {narrative.suppressed ? "Suprimido" : formatNumber(report.formalJobs)}
            </strong>
            <small className={report.cagedBalance12m >= 0 ? "positive" : "negative"}>
              {narrative.suppressed
                ? "proteção de célula pequena"
                : `CAGED 12m: ${formatSigned(report.cagedBalance12m)} vagas`}
            </small>
          </div>
          <div className="metric-card">
            <span>Salário médio formal</span>
            <strong>
              {narrative.suppressed ? "Suprimido" : formatCurrency(report.averageSalary)}
            </strong>
            <small>
              média PB: {formatCurrency(report.stateAvgSalary)}{" "}
              {!narrative.suppressed && `(${formatSigned(salaryDiff)})`}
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
                {narrative.paragraphs.map((paragraph, index) => (
                  <p className={index === 0 ? "narrative" : "narrative-secondary"} key={index}>
                    {paragraph}
                  </p>
                ))}
              </div>
            )}

            <div className="insight">
              <ShieldCheck size={18} />
              <span>
                <strong>Como interpretar com cautela:</strong> CNPJ ativo não significa necessariamente empresa em operação regular, e o Novo CAGED cobre apenas emprego formal CLT (informalidade e MEI sem empregados ficam de fora). Use estes indicadores como sinal preliminar e valide em campo.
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

        {narrative.suppressed ? (
          <section className="suppressed-charts-notice">
            <Lock size={20} />
            <div>
              <h3>Gráficos suprimidos por sigilo estatístico</h3>
              <p>
                Como este recorte reúne menos de {MIN_STATISTICAL_CELL} estabelecimentos ativos,
                as séries mensais de emprego (CAGED) e a movimentação de CNPJs são ocultadas para
                impedir a identificação indireta de empresas individuais.
              </p>
            </div>
          </section>
        ) : (
          <section className="charts-grid">
            <div className="chart-card">
              <div className="chart-header">
                <div>
                  <span>EMPREGO FORMAL (NOVO CAGED)</span>
                  <h3>Saldo mensal de vagas em 12 meses</h3>
                </div>
                <span className={report.cagedBalance12m >= 0 ? "trend-badge positive" : "trend-badge negative"}>
                  {formatSigned(report.cagedBalance12m)} vagas em 12m
                </span>
              </div>
              <div className="chart">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={report.cagedTrend}>
                    <CartesianGrid stroke="#e6ebe8" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="mes" axisLine={false} tickLine={false} fontSize={11} />
                    <YAxis axisLine={false} tickLine={false} fontSize={11} />
                    <ReferenceLine y={0} stroke="#9fb0a9" />
                    <Tooltip formatter={(value) => [`${formatSigned(Number(value))} vagas`, "Saldo CAGED"]} />
                    <Bar dataKey="saldo" radius={[4, 4, 0, 0]}>
                      {report.cagedTrend.map((point) => (
                        <Cell
                          key={point.mes}
                          fill={point.saldo >= 0 ? "#138a72" : "#b46d50"}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="chart-card">
              <div className="chart-header">
                <div>
                  <span>MOVIMENTAÇÃO EMPRESARIAL (CNPJ)</span>
                  <h3>Aberturas e baixas em 12 meses</h3>
                </div>
                <span className={report.balance12m >= 0 ? "trend-badge positive" : "trend-badge negative"}>
                  {formatSigned(report.balance12m)} CNPJs
                </span>
              </div>
              <div className="chart">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={[
                      {
                        name: "Últimos 12 meses",
                        aberturas: report.openings12m,
                        baixas: report.closings12m,
                      },
                    ]}
                  >
                    <CartesianGrid stroke="#e6ebe8" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="name" axisLine={false} tickLine={false} />
                    <YAxis axisLine={false} tickLine={false} />
                    <Tooltip />
                    <Bar dataKey="aberturas" name="Aberturas" fill="#138a72" radius={[5, 5, 0, 0]} />
                    <Bar dataKey="baixas" name="Baixas" fill="#d69a62" radius={[5, 5, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </section>
        )}

        <section className="methodology">
          <h3>Metodologia, fontes e datas de referência</h3>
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
                <strong>Privacidade e sigilo estatístico:</strong> trabalhamos exclusivamente com dados agregados por município e CNAE, sem publicação de nomes de sócios (LGPD). Células com menos de {MIN_STATISTICAL_CELL} estabelecimentos têm contagens exatas suprimidas.
              </p>
              <p>
                <strong>Limitações e aviso de responsabilidade:</strong> a RAIS anual possui defasagem natural e o Novo CAGED cobre apenas vínculos formais CLT — informalidade e MEI sem empregados não são refletidos integralmente. Este relatório tem caráter estritamente informativo e não constitui consultoria jurídica, contábil ou recomendação de investimento.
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
