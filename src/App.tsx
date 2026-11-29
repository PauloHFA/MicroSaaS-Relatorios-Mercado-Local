import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  GitCompareArrows,
  LineChart,
  MapPin,
  Search,
  X,
} from "lucide-react";
import { findReportBySlug, reports, slugify, type ReportFacts } from "./data/reports";
import { formatDecimal, formatNumber, formatSigned } from "./data/reportEngine";
import { buildComparePath, buildReportPath, useRoute } from "./lib/router";
import type { LeadPlan } from "./lib/leads";
import { RequestModal } from "./components/RequestModal";
import { AccountantsSection, HowItWorksSection } from "./components/CatalogSections";

const ReportPage = lazy(() => import("./components/ReportPage"));
const ComparePage = lazy(() => import("./components/ComparePage"));

type SortOption = "default" | "establishments" | "perThousand" | "balance12m" | "averageSalary";
type TrendFilter = "all" | "positive" | "negative";

type ModalContext = {
  city?: string;
  sector?: string;
  plan?: LeadPlan;
};

const states = ["Paraíba"];
const sectors = [...new Set(reports.map((report) => report.sector))];

function App() {
  const { route, navigate } = useRoute();

  const [query, setQuery] = useState("");
  const [city, setCity] = useState("Todas as cidades");
  const [sector, setSector] = useState("Todos os setores");
  const [trendFilter, setTrendFilter] = useState<TrendFilter>("all");
  const [sortBy, setSortBy] = useState<SortOption>("default");
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [modalContext, setModalContext] = useState<ModalContext | null>(null);

  const cities = useMemo(
    () => ["Todas as cidades", ...new Set(reports.map((report) => report.city))],
    [],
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
    } else {
      document.title = "Mercado Local — Inteligência econômica por município";
    }
  }, [route, selectedReport]);

  const filtered = useMemo(() => {
    const normalizedQuery = slugify(query);

    const list = reports.filter((report) => {
      const searchable = slugify(`${report.city} ${report.sector} ${report.cnae}`);
      const matchesQuery = !normalizedQuery || searchable.includes(normalizedQuery);
      const matchesCity = city === "Todas as cidades" || report.city === city;
      const matchesSector = sector === "Todos os setores" || report.sector === sector;
      const matchesTrend =
        trendFilter === "all" ||
        (trendFilter === "positive" && report.balance12m > 0) ||
        (trendFilter === "negative" && report.balance12m < 0);

      return matchesQuery && matchesCity && matchesSector && matchesTrend;
    });

    if (sortBy === "default") return list;

    return [...list].sort((a, b) => {
      if (sortBy === "establishments") return b.establishments - a.establishments;
      if (sortBy === "perThousand") return b.perThousand - a.perThousand;
      if (sortBy === "balance12m") return b.balance12m - a.balance12m;
      if (sortBy === "averageSalary") return b.averageSalary - a.averageSalary;
      return 0;
    });
  }, [query, city, sector, trendFilter, sortBy]);

  function openReport(report: ReportFacts) {
    navigate(buildReportPath(report.citySlug, report.sectorSlug));
  }

  function openCompareWith(report: ReportFacts) {
    const peer = reports.find(
      (item) => item.id !== report.id && item.sector === report.sector,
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

  const compareSelection = compareIds
    .map((id) => reports.find((r) => r.id === id))
    .filter((item): item is ReportFacts => Boolean(item));

  let content: React.ReactNode;

  if (route.page === "report") {
    content = selectedReport ? (
      <Suspense fallback={<div className="route-loading">Carregando relatório e gráficos...</div>}>
        <ReportPage
          report={selectedReport}
          onBack={() => navigate("/")}
          onCompare={openCompareWith}
          onRequest={(reqCity, reqSector) => openModal({ city: reqCity, sector: reqSector })}
        />
      </Suspense>
    ) : (
      <main className="not-found-page">
        <div className="empty-state">
          <Search size={28} />
          <h3>Relatório ainda não disponível no piloto</h3>
          <p>
            Esta combinação de município e setor não faz parte das 30 amostras iniciais, mas você
            pode solicitá-la sob demanda.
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
            <button onClick={() => scrollToSection("como-funciona")}>Como funciona</button>
            <button onClick={() => scrollToSection("para-contadores")}>Para contadores</button>
            <button onClick={() => navigate(buildComparePath(compareIds))}>Comparar</button>
          </nav>
          <button className="button button-dark" onClick={() => openModal()}>
            Solicitar relatório
          </button>
        </header>

        <section className="hero">
          <div className="hero-copy">
            <span className="eyebrow">INTELIGÊNCIA ECONÔMICA LOCAL · VERIFICAÇÃO AUTOMÁTICA</span>
            <h1>Decida onde abrir, investir ou atender.</h1>
            <p>
              Relatórios prontos por município e setor com indicadores determinísticos, gráficos
              de tendência e narrativa auditada número a número — feitos para contadores, franquias
              e imobiliárias.
            </p>
            <div className="hero-cta-row">
              <button className="button button-accent" onClick={() => scrollToSection("catalog")}>
                Explorar 30 amostras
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
              <strong>5.570</strong>
              <span>municípios mapeáveis</span>
            </div>
            <div>
              <strong>30</strong>
              <span>relatórios piloto</span>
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
              <span className="section-kicker">CATÁLOGO PILOTO · PARAÍBA</span>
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
                placeholder="Buscar cidade, setor ou CNAE"
              />
            </label>
            <label className="select-field">
              <span>Estado</span>
              <select defaultValue={states[0]} aria-label="Estado">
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
                Todas as tendências
              </button>
              <button
                className={`filter-pill ${trendFilter === "positive" ? "active" : ""}`}
                onClick={() => setTrendFilter("positive")}
              >
                Em expansão (saldo &gt; 0)
              </button>
              <button
                className={`filter-pill ${trendFilter === "negative" ? "active" : ""}`}
                onClick={() => setTrendFilter("negative")}
              >
                Em retração (saldo &lt; 0)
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
                <option value="establishments">Mais estabelecimentos</option>
                <option value="perThousand">Maior densidade (/mil hab.)</option>
                <option value="balance12m">Maior saldo 12 meses</option>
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
                      <span className="sample-badge">AMOSTRA SINTÉTICA</span>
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
                        {report.cnae} · {formatDecimal(report.perThousand)} / mil hab.
                      </p>
                      <div className="card-metrics">
                        <div>
                          <strong>{formatNumber(report.establishments)}</strong>
                          <span>estabelecimentos</span>
                        </div>
                        <div className={report.balance12m >= 0 ? "positive" : "negative"}>
                          <strong>{formatSigned(report.balance12m)}</strong>
                          <span>saldo CNPJ em 12m</span>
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
        <AccountantsSection onSelectPlan={(plan) => openModal({ plan })} />

        <footer className="site-footer">
          <div className="section-container footer-inner">
            <div>
              <strong>Mercado Local</strong>
              <p>
                Protótipo MVP com dados sintéticos de demonstração. Relatórios de caráter informativo;
                não constituem consultoria de investimento.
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
    </>
  );
}

export default App;
