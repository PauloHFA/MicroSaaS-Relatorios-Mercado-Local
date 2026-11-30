import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Database,
  GitCompareArrows,
  LineChart,
  Lock,
  MapPin,
  Search,
  UserCheck,
  X,
} from "lucide-react";
import {
  findReportById,
  findReportBySlug,
  pipelineMeta,
  reports,
  slugify,
  type ReportFacts,
} from "./data/reports";
import {
  formatDecimal,
  formatNumber,
  formatSigned,
  MIN_STATISTICAL_CELL,
} from "./data/reportEngine";
import { buildComparePath, buildReportPath, useRoute } from "./lib/router";
import type { LeadPlan } from "./lib/leads";
import {
  addTrendAlert,
  isFreeShowcase,
  loadAccountState,
  removeTrendAlert,
  type AccountState,
  type CheckoutPlan,
} from "./lib/entitlements";
import { RequestModal } from "./components/RequestModal";
import { CheckoutModal } from "./components/CheckoutModal";
import { AccountModal } from "./components/AccountModal";
import { AccountantsSection, HowItWorksSection } from "./components/CatalogSections";

const ReportPage = lazy(() => import("./components/ReportPage"));
const ComparePage = lazy(() => import("./components/ComparePage"));
const OpportunitiesPage = lazy(() => import("./components/OpportunitiesPage"));

type SortOption = "default" | "establishments" | "perThousand" | "balanceYoY" | "averageSalary";
type TrendFilter = "all" | "positive" | "negative" | "suppressed";

type ModalContext = {
  city?: string;
  sector?: string;
  plan?: LeadPlan;
};

type CheckoutContext = {
  plan: CheckoutPlan;
  reportId?: string;
  reportTitle?: string;
};

const states = ["Todos os estados", ...new Set(reports.map((report) => report.stateName))];
const sectors = [...new Set(reports.map((report) => report.sector))];

function App() {
  const { route, navigate } = useRoute();

  const [query, setQuery] = useState("");
  const [stateFilter, setStateFilter] = useState("Todos os estados");
  const [city, setCity] = useState("Todas as cidades");
  const [sector, setSector] = useState("Todos os setores");
  const [trendFilter, setTrendFilter] = useState<TrendFilter>("all");
  const [sortBy, setSortBy] = useState<SortOption>("default");
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [modalContext, setModalContext] = useState<ModalContext | null>(null);
  const [account, setAccount] = useState<AccountState>(loadAccountState);
  const [checkoutContext, setCheckoutContext] = useState<CheckoutContext | null>(null);
  const [accountModalOpen, setAccountModalOpen] = useState(false);

  const cities = useMemo(
    () => [
      "Todas as cidades",
      ...new Set(
        reports
          .filter((r) => stateFilter === "Todos os estados" || r.stateName === stateFilter)
          .map((report) => report.city),
      ),
    ],
    [stateFilter],
  );

  const selectedReport = useMemo(() => {
    if (route.page !== "report") return null;
    return findReportBySlug(route.citySlug, route.sectorSlug) ?? null;
  }, [route]);

  useEffect(() => {
    if (route.page === "report" && selectedReport) {
      document.title = `${selectedReport.sector} em ${selectedReport.city} — Mercado Local`;
    } else if (route.page === "compare") {
      document.title = "Comparador de Mercados — Mercado Local";
    } else if (route.page === "opportunities") {
      document.title = "Radar de Oportunidades — Mercado Local";
    } else {
      document.title = "Mercado Local — Inteligência econômica por município";
    }
  }, [route, selectedReport]);

  const filtered = useMemo(() => {
    const normalizedQuery = slugify(query);

    const list = reports.filter((report) => {
      const searchable = slugify(
        `${report.city} ${report.stateName} ${report.state} ${report.sector} ${report.cnae} ${report.cnaeOfficialName}`,
      );
      const matchesQuery = !normalizedQuery || searchable.includes(normalizedQuery);
      const matchesState = stateFilter === "Todos os estados" || report.stateName === stateFilter;
      const matchesCity = city === "Todas as cidades" || report.city === city;
      const matchesSector = sector === "Todos os setores" || report.sector === sector;
      const matchesTrend =
        trendFilter === "all" ||
        (trendFilter === "positive" && !report.suppressed && (report.balanceYoY ?? 0) > 0) ||
        (trendFilter === "negative" && !report.suppressed && (report.balanceYoY ?? 0) < 0) ||
        (trendFilter === "suppressed" && report.suppressed);

      return matchesQuery && matchesState && matchesCity && matchesSector && matchesTrend;
    });

    if (sortBy === "default") return list;

    return [...list].sort((a, b) => {
      const valA = a[sortBy] ?? Number.NEGATIVE_INFINITY;
      const valB = b[sortBy] ?? Number.NEGATIVE_INFINITY;
      return valB - valA;
    });
  }, [query, stateFilter, city, sector, trendFilter, sortBy]);

  function openReport(report: ReportFacts) {
    navigate(buildReportPath(report.citySlug, report.sectorSlug));
  }

  function openCompareWith(report: ReportFacts) {
    const peer = reports.find(
      (item) =>
        item.id !== report.id &&
        item.sector === report.sector &&
        !item.suppressed,
    );
    const nextIds = peer ? [report.id, peer.id] : [report.id];
    setCompareIds(nextIds);
    navigate(buildComparePath(nextIds));
  }

  function toggleCompareId(id: string) {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= 3) return [...prev.slice(1), id];
      return [...prev, id];
    });
  }

  function scrollToSection(sectionId: string) {
    if (route.page !== "home") {
      navigate("/", { scrollTop: false });
      setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: "smooth" });
      }, 60);
      return;
    }
    document.getElementById(sectionId)?.scrollIntoView({ behavior: "smooth" });
  }

  function openModal(ctx: ModalContext = {}) {
    setModalContext(ctx);
  }

  async function handleToggleAlert(report: ReportFacts) {
    const existing = account.alerts.find((item) => item.reportId === report.id);
    if (existing) {
      const next = await removeTrendAlert(account, existing.alertId);
      setAccount(next);
    } else {
      const next = await addTrendAlert(account, report);
      setAccount(next);
    }
  }

  const compareSelection = compareIds
    .map((id) => reports.find((r) => r.id === id))
    .filter((item): item is ReportFacts => Boolean(item));

  let content: React.ReactNode;

  if (route.page === "report") {
    content = selectedReport ? (
      <Suspense fallback={<div className="route-loading">Carregando relatório e gráficos...</div>}>
        <ReportPage
          report={selectedReport}
          account={account}
          onBack={() => navigate("/")}
          onCompare={openCompareWith}
          onRequest={(reqCity, reqSector) => openModal({ city: reqCity, sector: reqSector })}
          onOpenCheckout={(plan, rep) =>
            setCheckoutContext({
              plan,
              reportId: rep.id,
              reportTitle: `${rep.sector} em ${rep.city}`,
            })
          }
          onToggleAlert={handleToggleAlert}
        />
      </Suspense>
    ) : (
      <main className="not-found-page">
        <div className="empty-state">
          <Search size={28} />
          <h3>Relatório ainda não disponível no catálogo piloto</h3>
          <p>
            Esta combinação de município e setor não faz parte dos {pipelineMeta.totalReports}{" "}
            relatórios atuais, mas você pode solicitá-la sob demanda.
          </p>
          <div className="not-found-actions">
            <button className="button button-outline" onClick={() => navigate("/")}>
              Voltar ao catálogo
            </button>
            <button
              className="button button-accent"
              onClick={() => openModal({ city: route.citySlug, sector: route.sectorSlug })}
            >
              Solicitar sob demanda
            </button>
          </div>
        </div>
      </main>
    );
  } else if (route.page === "compare") {
    const activeIds = route.ids.length > 0 ? route.ids : compareIds;
    content = (
      <Suspense fallback={<div className="route-loading">Carregando comparador...</div>}>
        <ComparePage
          selectedIds={activeIds}
          onChangeIds={(nextIds) => {
            setCompareIds(nextIds);
            navigate(buildComparePath(nextIds), { replace: true, scrollTop: false });
          }}
          onOpenReport={openReport}
          onBack={() => navigate("/")}
          onRequest={(reqCity, reqSector) => openModal({ city: reqCity, sector: reqSector })}
        />
      </Suspense>
    );
  } else if (route.page === "opportunities") {
    content = (
      <Suspense fallback={<div className="route-loading">Carregando radar de oportunidades...</div>}>
        <OpportunitiesPage
          onOpenReport={openReport}
          onCompareIds={(ids) => {
            setCompareIds(ids);
            navigate(buildComparePath(ids));
          }}
          onBack={() => navigate("/")}
          onRequest={(reqCity, reqSector) => openModal({ city: reqCity, sector: reqSector })}
        />
      </Suspense>
    );
  } else {
    content = (
      <main>
        <header className="topbar">
          <button
            className="brand"
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          >
            <span className="brand-mark">
              <LineChart size={18} />
            </span>
            <span>Mercado Local</span>
          </button>
          <nav aria-label="Navegação principal">
            <button onClick={() => scrollToSection("catalog")}>Relatórios</button>
            <button onClick={() => navigate("/oportunidades")}>Oportunidades</button>
            <button onClick={() => navigate(buildComparePath(compareIds))}>Comparar</button>
            <button onClick={() => scrollToSection("como-funciona")}>Como funciona</button>
            <button onClick={() => scrollToSection("para-contadores")}>Planos</button>
          </nav>
          <div className="topbar-actions">
            <button
              className={`button button-outline hide-sm ${account.planTier !== "free" ? "button-active-pill" : ""}`}
              onClick={() => setAccountModalOpen(true)}
            >
              <UserCheck size={15} />
              <span>
                {account.planTier === "free"
                  ? account.alerts.length > 0
                    ? `Conta (${account.alerts.length})`
                    : "Minha conta"
                  : `Plano ${account.planTier}`}
              </span>
            </button>
            <button className="button button-dark" onClick={() => openModal()}>
              Solicitar relatório
            </button>
          </div>
        </header>

        <section className="hero">
          <div className="hero-copy">
            <span className="eyebrow">DADOS OFICIAIS IBGE SIDRA · PIPELINE DUCKDB + PARQUET</span>
            <h1>Decida onde abrir, investir ou atender.</h1>
            <p>
              Relatórios prontos por município e classe CNAE 2.0 com indicadores calculados em SQL
              determinístico, sigilo estatístico automático e narrativa auditada número a número.
            </p>
            <div className="hero-cta-row">
              <button className="button button-accent" onClick={() => scrollToSection("catalog")}>
                Explorar {pipelineMeta.totalReports} relatórios oficiais
              </button>
              <button
                className="button button-ghost-light"
                onClick={() => navigate("/oportunidades")}
              >
                Radar de oportunidades
              </button>
              <button
                className="button button-ghost-light"
                onClick={() => navigate(buildComparePath(compareIds))}
              >
                <GitCompareArrows size={16} /> Comparar cidades
              </button>
            </div>
          </div>
          <div className="hero-stats">
            <div>
              <strong>{pipelineMeta.totalReports}</strong>
              <span>relatórios oficiais</span>
            </div>
            <div>
              <strong>{states.length - 1} UFs</strong>
              <span>{pipelineMeta.municipalitiesCount} municípios (IBGE)</span>
            </div>
            <div>
              <strong>100%</strong>
              <span>números auditados</span>
            </div>
          </div>
        </section>

        <section className="catalog" id="catalog">
          <div className="catalog-heading">
            <div>
              <span className="section-kicker">CATÁLOGO OFICIAL · IBGE CEMPRE 2022–2024</span>
              <h2>Explore os relatórios disponíveis</h2>
            </div>
            <span className="result-count">{filtered.length} relatórios encontrados</span>
          </div>

          <div className="filters">
            <label className="search-field">
              <Search size={18} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Buscar cidade, estado, setor ou código CNAE"
              />
            </label>
            <label className="select-field">
              <span>Estado</span>
              <select
                value={stateFilter}
                onChange={(event) => {
                  setStateFilter(event.target.value);
                  setCity("Todas as cidades");
                }}
                aria-label="Estado"
              >
                {states.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
              <ChevronDown size={16} />
            </label>
            <label className="select-field">
              <span>Cidade</span>
              <select value={city} onChange={(event) => setCity(event.target.value)} aria-label="Cidade">
                {cities.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
              <ChevronDown size={16} />
            </label>
            <label className="select-field">
              <span>Setor</span>
              <select
                value={sector}
                onChange={(event) => setSector(event.target.value)}
                aria-label="Setor"
              >
                <option>Todos os setores</option>
                {sectors.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
              <ChevronDown size={16} />
            </label>
          </div>

          <div className="catalog-toolbar">
            <div className="pill-group" role="group" aria-label="Filtrar por tendência">
              <button
                className={`filter-pill ${trendFilter === "all" ? "active" : ""}`}
                onClick={() => setTrendFilter("all")}
              >
                Todos ({reports.length})
              </button>
              <button
                className={`filter-pill ${trendFilter === "positive" ? "active" : ""}`}
                onClick={() => setTrendFilter("positive")}
              >
                Em expansão
              </button>
              <button
                className={`filter-pill ${trendFilter === "negative" ? "active" : ""}`}
                onClick={() => setTrendFilter("negative")}
              >
                Em retração
              </button>
              <button
                className={`filter-pill ${trendFilter === "suppressed" ? "active" : ""}`}
                onClick={() => setTrendFilter("suppressed")}
              >
                Sigilo (&lt; {MIN_STATISTICAL_CELL})
              </button>
            </div>

            <label className="sort-control">
              <span>Ordenar por</span>
              <select
                value={sortBy}
                onChange={(event) => setSortBy(event.target.value as SortOption)}
                aria-label="Ordenar relatórios"
              >
                <option value="default">Padrão</option>
                <option value="establishments">Mais unidades locais</option>
                <option value="perThousand">Maior densidade (/mil hab.)</option>
                <option value="balanceYoY">Maior variação anual</option>
                <option value="averageSalary">Maior salário médio</option>
              </select>
            </label>
          </div>

          {filtered.length > 0 ? (
            <div className="report-grid">
              {filtered.map((report) => {
                const isSelectedForCompare = compareIds.includes(report.id);
                return (
                  <article className="report-card" key={report.id}>
                    <div className="card-top">
                      <div className="badge-pair">
                        {report.suppressed ? (
                          <span className="suppressed-badge">
                            <Lock size={11} /> SIGILO &lt; {MIN_STATISTICAL_CELL}
                          </span>
                        ) : (
                          <span className="official-badge">
                            <Database size={11} /> IBGE OFICIAL
                          </span>
                        )}
                        {isFreeShowcase(report.id) && (
                          <span className="free-tag">GRÁTIS</span>
                        )}
                      </div>
                      <button
                        type="button"
                        className={`compare-toggle ${isSelectedForCompare ? "selected" : ""}`}
                        onClick={() => toggleCompareId(report.id)}
                      >
                        {isSelectedForCompare ? <Check size={13} /> : <GitCompareArrows size={13} />}
                        <span>{isSelectedForCompare ? "Selecionado" : "Comparar"}</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      className="card-body-trigger"
                      onClick={() => openReport(report)}
                    >
                      <span className="card-location">
                        <MapPin size={15} /> {report.city}, {report.state}
                      </span>
                      <div className="card-title-row">
                        <h3>{report.sector}</h3>
                        <ArrowRight size={18} />
                      </div>
                      <p>
                        {report.cnae}
                        {!report.suppressed && report.perThousand !== null
                          ? ` · ${formatDecimal(report.perThousand)} / mil hab.`
                          : " · Protegido por sigilo estatístico"}
                      </p>
                      <div className="card-metrics">
                        <div>
                          <strong>
                            {report.suppressed || report.establishments === null
                              ? `< ${MIN_STATISTICAL_CELL}`
                              : formatNumber(report.establishments)}
                          </strong>
                          <span>unidades locais ({report.latestYear})</span>
                        </div>
                        <div
                          className={
                            report.suppressed || report.balanceYoY === null
                              ? ""
                              : report.balanceYoY >= 0
                                ? "positive"
                                : "negative"
                          }
                        >
                          <strong>
                            {report.suppressed || report.balanceYoY === null
                              ? "Suprimido"
                              : formatSigned(report.balanceYoY)}
                          </strong>
                          <span>variação vs {report.previousYear}</span>
                        </div>
                      </div>
                    </button>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="empty-state">
              <Search size={28} />
              <h3>Nenhum relatório encontrado</h3>
              <p>Tente ajustar a busca ou limpar os filtros selecionados.</p>
              <button
                className="button button-outline"
                onClick={() => {
                  setQuery("");
                  setStateFilter("Todos os estados");
                  setCity("Todas as cidades");
                  setSector("Todos os setores");
                  setTrendFilter("all");
                  setSortBy("default");
                }}
              >
                Limpar filtros
              </button>
            </div>
          )}
        </section>

        <HowItWorksSection />
        <AccountantsSection
          onCheckoutPlan={(plan) => setCheckoutContext({ plan })}
          onSelectPlan={(plan) => openModal({ plan })}
        />

        <footer className="site-footer">
          <div className="section-container footer-inner">
            <div>
              <strong>Mercado Local</strong>
              <p>
                Pipeline determinístico ({pipelineMeta.engine}) com dados públicos oficiais do IBGE
                (SIDRA: CEMPRE 9528, População 6579/4714 e PIB 5938). Relatórios de caráter
                informativo; não constituem consultoria de investimento.
              </p>
            </div>
            <button className="button button-accent" onClick={() => openModal()}>
              Quero para minha cidade
            </button>
          </div>
        </footer>

        {compareSelection.length > 0 && (
          <div className="compare-tray" role="region" aria-label="Seleção para comparação">
            <div className="compare-tray-items">
              <strong>Comparar ({compareSelection.length}/3):</strong>
              {compareSelection.map((item) => (
                <span className="tray-chip" key={item.id}>
                  {item.city} · {item.sector}
                  <button
                    type="button"
                    onClick={() => toggleCompareId(item.id)}
                    aria-label={`Remover ${item.sector} em ${item.city}`}
                  >
                    <X size={13} />
                  </button>
                </span>
              ))}
            </div>
            <div className="compare-tray-actions">
              <button className="inline-link-light" onClick={() => setCompareIds([])}>
                Limpar
              </button>
              <button
                className="button button-accent"
                onClick={() => navigate(buildComparePath(compareIds))}
              >
                <GitCompareArrows size={15} /> Comparar agora
              </button>
            </div>
          </div>
        )}
      </main>
    );
  }

  return (
    <>
      {content}
      {modalContext && (
        <RequestModal
          initialCity={modalContext.city}
          initialSector={modalContext.sector}
          initialPlan={modalContext.plan}
          onClose={() => setModalContext(null)}
        />
      )}
      {checkoutContext && (
        <CheckoutModal
          account={account}
          initialPlan={checkoutContext.plan}
          reportId={checkoutContext.reportId}
          reportTitle={checkoutContext.reportTitle}
          onSuccess={(nextAccount) => setAccount(nextAccount)}
          onClose={() => setCheckoutContext(null)}
        />
      )}
      {accountModalOpen && (
        <AccountModal
          account={account}
          onRemoveAlert={async (alertId) => {
            const next = await removeTrendAlert(account, alertId);
            setAccount(next);
          }}
          onOpenReportById={(reportId) => {
            const target = findReportById(reportId);
            if (target) openReport(target);
          }}
          onUpgrade={(plan) => setCheckoutContext({ plan })}
          onResetAccount={(empty) => setAccount(empty)}
          onClose={() => setAccountModalOpen(false)}
        />
      )}
    </>
  );
}

export default App;
