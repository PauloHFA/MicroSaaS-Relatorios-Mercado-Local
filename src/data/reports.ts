export type TrendPoint = {
  mes: string;
  saldo: number;
};

export type SourceCitation = {
  name: string;
  referenceDate: string;
  scope: string;
  attribution: string;
};

export type ReportFacts = {
  id: string;
  citySlug: string;
  sectorSlug: string;
  city: string;
  state: string;
  stateName: string;
  sector: string;
  cnae: string;
  sample: boolean;
  windowMonths: number;
  population: number;
  establishments: number;
  perThousand: number;
  formalJobs: number;
  averageSalary: number;
  openings12m: number;
  closings12m: number;
  balance12m: number;
  cagedBalance12m: number;
  cagedTrend: TrendPoint[];
  stateAvgPerThousand: number;
  stateAvgSalary: number;
  updatedAt: string;
  sources: SourceCitation[];
};

export function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

const cities = [
  { name: "Campina Grande", population: 443275, factor: 1.0, salaryOffset: 90 },
  { name: "João Pessoa", population: 833932, factor: 1.62, salaryOffset: 240 },
  { name: "Patos", population: 103165, factor: 0.42, salaryOffset: -60 },
];

const sectors = [
  { name: "Padarias", cnae: "CNAE 4721-1", base: 92, openRate: 0.145, closeRate: 0.082, cagedMonthly: 3.1, baseSalary: 1920, jobsPerEst: 4.2 },
  { name: "Farmácias", cnae: "CNAE 4771-7", base: 108, openRate: 0.132, closeRate: 0.071, cagedMonthly: 2.6, baseSalary: 2340, jobsPerEst: 4.8 },
  { name: "Academias", cnae: "CNAE 9313-1", base: 64, openRate: 0.185, closeRate: 0.078, cagedMonthly: 3.8, baseSalary: 2150, jobsPerEst: 3.6 },
  { name: "Pet shops", cnae: "CNAE 4774-1", base: 72, openRate: 0.174, closeRate: 0.084, cagedMonthly: 2.9, baseSalary: 1980, jobsPerEst: 2.9 },
  { name: "Barbearias", cnae: "CNAE 9602-5", base: 86, openRate: 0.156, closeRate: 0.105, cagedMonthly: 1.4, baseSalary: 1860, jobsPerEst: 1.8 },
  { name: "Restaurantes", cnae: "CNAE 5611-2", base: 148, openRate: 0.162, closeRate: 0.118, cagedMonthly: 4.2, baseSalary: 2040, jobsPerEst: 5.4 },
  { name: "Mercadinhos", cnae: "CNAE 4711-3", base: 118, openRate: 0.088, closeRate: 0.126, cagedMonthly: -1.8, baseSalary: 1890, jobsPerEst: 3.5 },
  { name: "Clínicas médicas", cnae: "CNAE 8630-5", base: 78, openRate: 0.142, closeRate: 0.064, cagedMonthly: 3.5, baseSalary: 3280, jobsPerEst: 4.9 },
  { name: "Salões de beleza", cnae: "CNAE 9602-5", base: 104, openRate: 0.112, closeRate: 0.116, cagedMonthly: -0.4, baseSalary: 1840, jobsPerEst: 2.1 },
  { name: "Lojas de roupa", cnae: "CNAE 4781-4", base: 132, openRate: 0.094, closeRate: 0.141, cagedMonthly: -2.4, baseSalary: 1950, jobsPerEst: 3.2 },
];

const months = [
  "Nov/24",
  "Dez/24",
  "Jan/25",
  "Fev/25",
  "Mar/25",
  "Abr/25",
  "Mai/25",
  "Jun/25",
  "Jul/25",
  "Ago/25",
  "Set/25",
  "Out/25",
];

const seasonalWave = [1.25, 1.45, 0.55, 0.72, 0.95, 0.9, 1.05, 1.15, 0.85, 1.0, 1.1, 1.2];

const defaultSources: SourceCitation[] = [
  {
    name: "CNPJ Aberto — Receita Federal",
    referenceDate: "Outubro/2025",
    scope: "Estabelecimentos ativos, aberturas e baixas agregadas por CNAE (sem dados de sócios)",
    attribution: "Dados Públicos RFB",
  },
  {
    name: "Novo CAGED — Ministério do Trabalho (PDET)",
    referenceDate: "Outubro/2025 (série de 12 meses)",
    scope: "Admissões, desligamentos e saldo mensal de empregos formais CLT",
    attribution: "MTE / PDET",
  },
  {
    name: "RAIS — Ministério do Trabalho (PDET)",
    referenceDate: "Ano-base 2024",
    scope: "Vínculos formais e remuneração média nominal do emprego formal",
    attribution: "MTE / PDET",
  },
  {
    name: "IBGE — Censo 2022 e Estimativas Populacionais",
    referenceDate: "Referência 2024",
    scope: "População residente para cálculo de densidade por mil habitantes",
    attribution: "IBGE / SIDRA",
  },
];

type RawReport = Omit<ReportFacts, "stateAvgPerThousand" | "stateAvgSalary">;

const rawReports: RawReport[] = cities.flatMap((city, cityIndex) =>
  sectors.map((sector, sectorIndex) => {
    const variance = 0.92 + ((cityIndex * 5 + sectorIndex * 3) % 7) * 0.03;
    const establishments = Math.round(sector.base * city.factor * variance);
    const openings12m = Math.max(1, Math.round(establishments * sector.openRate));
    const closings12m = Math.max(1, Math.round(establishments * sector.closeRate));
    const balance12m = openings12m - closings12m;
    const formalJobs = Math.round(establishments * sector.jobsPerEst);
    const averageSalary = Math.round(sector.baseSalary + city.salaryOffset + ((sectorIndex * 37) % 90));
    const perThousand = Number(((establishments / city.population) * 1000).toFixed(2));

    const cagedTrend: TrendPoint[] = months.map((mes, monthIdx) => {
      const wave = seasonalWave[monthIdx];
      const baseMonth = sector.cagedMonthly * city.factor;
      const oscillation = Math.sin((monthIdx + cityIndex + sectorIndex) * 0.85) * 1.4;
      const saldo = Math.round(baseMonth * wave + oscillation);
      return { mes, saldo };
    });

    const cagedBalance12m = cagedTrend.reduce((acc, point) => acc + point.saldo, 0);
    const citySlug = slugify(city.name);
    const sectorSlug = slugify(sector.name);

    return {
      id: `${citySlug}-${sectorSlug}`,
      citySlug,
      sectorSlug,
      city: city.name,
      state: "PB",
      stateName: "Paraíba",
      sector: sector.name,
      cnae: sector.cnae,
      sample: true,
      windowMonths: 12,
      population: city.population,
      establishments,
      perThousand,
      formalJobs,
      averageSalary,
      openings12m,
      closings12m,
      balance12m,
      cagedBalance12m,
      cagedTrend,
      updatedAt: "30 de outubro de 2025",
      sources: defaultSources,
    };
  }),
);

export const reports: ReportFacts[] = rawReports.map((report) => {
  const peers = rawReports.filter((item) => item.sector === report.sector);
  const avgPerThousand =
    peers.reduce((sum, item) => sum + item.perThousand, 0) / peers.length;
  const avgSalary =
    peers.reduce((sum, item) => sum + item.averageSalary, 0) / peers.length;

  return {
    ...report,
    stateAvgPerThousand: Number(avgPerThousand.toFixed(2)),
    stateAvgSalary: Math.round(avgSalary),
  };
});

export function findReportBySlug(citySlug: string, sectorSlug: string): ReportFacts | undefined {
  return reports.find((item) => item.citySlug === citySlug && item.sectorSlug === sectorSlug);
}

export function findReportById(id: string): ReportFacts | undefined {
  return reports.find((item) => item.id === id);
}
