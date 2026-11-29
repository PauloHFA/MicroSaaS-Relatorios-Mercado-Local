import factsPayload from "./facts.generated.json";

export type AnnualPoint = {
  ano: string;
  unidades: number;
  empregos: number;
  salarioMedio: number;
};

export type SourceCitation = {
  name: string;
  referenceDate: string;
  scope: string;
  attribution: string;
  official?: boolean;
};

export type PipelineMeta = {
  generatedAt: string;
  engine: string;
  mode: string;
  minStatisticalCell: number;
  totalReports: number;
  suppressedReports: number;
  municipalitiesCount: number;
  sectorsCount: number;
};

export type ReportFacts = {
  id: string;
  ibgeCode: string;
  citySlug: string;
  sectorSlug: string;
  city: string;
  state: string;
  stateName: string;
  sector: string;
  cnae: string;
  cnaeOfficialName: string;
  sample: boolean;
  dataOrigin: string;
  suppressed: boolean;
  latestYear: number;
  previousYear: number;
  population: number;
  populationYear: string;
  census2022Population: number;
  municipalGdpThousands: number;
  gdpYear: string;
  establishments: number | null;
  previousEstablishments: number | null;
  balanceYoY: number | null;
  perThousand: number | null;
  formalJobs: number | null;
  jobsBalanceYoY: number | null;
  averageSalary: number | null;
  stateAvgPerThousand: number;
  stateAvgSalary: number;
  annualSeries: AnnualPoint[];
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

export const pipelineMeta: PipelineMeta = factsPayload.pipelineMeta as PipelineMeta;
export const reports: ReportFacts[] = factsPayload.reports as ReportFacts[];

export function findReportBySlug(citySlug: string, sectorSlug: string): ReportFacts | undefined {
  return reports.find((item) => item.citySlug === citySlug && item.sectorSlug === sectorSlug);
}

export function findReportById(id: string): ReportFacts | undefined {
  return reports.find((item) => item.id === id);
}
