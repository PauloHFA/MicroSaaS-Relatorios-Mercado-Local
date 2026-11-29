import type { SemanticCheck, VerifiedNumberCheck } from "../data/reportEngine";

export type ApiNarrativeResult = {
  reportId: string;
  factsHash: string;
  status: "approved" | "blocked";
  provider: string;
  model: string;
  paragraphs: string[];
  text: string;
  verification: {
    status: "approved" | "blocked";
    suppressed: boolean;
    invalidNumbers: string[];
    verifiedNumbers: VerifiedNumberCheck[];
    semanticChecks: SemanticCheck[];
    correctionFeedback: string | null;
  };
  attempts: number;
  correctionsTriggered: number;
  totalTokens: number;
  estimatedCostUsd: number;
  createdAt: string;
  cacheHit: boolean;
};

export type ApiMetrics = {
  totalRuns: number;
  cacheHits: number;
  cacheHitRate: number;
  freshGenerations: number;
  verifierCorrectionRate: number;
  approvedRuns: number;
  blockedRuns: number;
  cachedReports: number;
  totalTokensAllTime: number;
  avgCostPerFreshReportUsd: number;
  avgLatencyMs: number;
  dailyBudget: {
    dayUtc: string;
    tokensUsed: number;
    costUsd: number;
    requestsCount: number;
    limitTokens: number;
    remainingTokens: number;
  };
  leadsCount: number;
  jobsCount: number;
};

export function isBackendConfigured(): boolean {
  const raw = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "").trim();
  return raw.length > 0;
}

export function getApiBaseUrl(): string {
  const raw = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "").trim();
  if (!raw || raw.toLowerCase() === "same-origin") return "";
  return raw.replace(/\/+$/, "");
}

export function buildApiUrl(path: string): string {
  const base = getApiBaseUrl();
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${base}${normalizedPath}`;
}

export async function generateNarrativeViaApi(
  reportId: string,
  forceRefresh = false,
): Promise<ApiNarrativeResult> {
  if (!isBackendConfigured()) {
    throw new Error("VITE_API_BASE_URL não configurada.");
  }

  const response = await fetch(
    buildApiUrl(`/api/reports/${encodeURIComponent(reportId)}/generate`),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ forceRefresh }),
    },
  );

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Erro na API (${response.status}): ${detail}`);
  }

  return (await response.json()) as ApiNarrativeResult;
}

export async function fetchApiMetrics(): Promise<ApiMetrics | null> {
  if (!isBackendConfigured()) return null;

  try {
    const response = await fetch(buildApiUrl("/api/metrics"));
    if (!response.ok) return null;
    return (await response.json()) as ApiMetrics;
  } catch {
    return null;
  }
}
