import type { ReportFacts } from "../data/reports";
import { isReportSuppressed } from "../data/reportEngine";
import { getApiBaseUrl } from "./api";

export type PlanTier = "free" | "assinatura" | "marca-branca" | "api";
export type CheckoutPlan = "avulso" | "assinatura" | "marca-branca" | "api";

export type TrendAlert = {
  alertId: string;
  email: string;
  reportId: string;
  city: string;
  sector: string;
  baselineSign: "positive" | "negative" | "stable" | "suppressed";
  createdAt: string;
};

export type AccountState = {
  email: string;
  name: string;
  company: string;
  planTier: PlanTier;
  apiKeyPreview: string | null;
  unlockedReportIds: string[];
  alerts: TrendAlert[];
};

export const FREE_SHOWCASE_IDS = new Set<string>([
  "campina-grande-padarias",
  "joao-pessoa-farmacias",
  "cabaceiras-padarias",
]);

export const PLAN_OPTIONS: Record<
  CheckoutPlan,
  { id: CheckoutPlan; name: string; priceLabel: string; billingLabel: string; description: string }
> = {
  avulso: {
    id: "avulso",
    name: "Relatório Avulso",
    priceLabel: "R$ 49",
    billingLabel: "pagamento único",
    description: "Libera imediatamente este relatório completo com séries anuais, CSV/JSON e PDF.",
  },
  assinatura: {
    id: "assinatura",
    name: "Assinatura + Alertas",
    priceLabel: "R$ 149",
    billingLabel: "por mês",
    description: "Desbloqueia todos os 50 relatórios oficiais, exportações e alertas de tendência.",
  },
  "marca-branca": {
    id: "marca-branca",
    name: "Marca Branca Contadores",
    priceLabel: "R$ 299",
    billingLabel: "por mês",
    description: "Catálogo completo + personalização com logo e CRC do escritório na tela e no PDF.",
  },
  api: {
    id: "api",
    name: "API + Planilha B2B",
    priceLabel: "R$ 490",
    billingLabel: "por mês",
    description: "Catálogo completo + chave de API REST + exportações estruturadas para equipes.",
  },
};

const ACCOUNT_KEY = "mercado_local_account_v1";

export const EMPTY_ACCOUNT: AccountState = {
  email: "",
  name: "",
  company: "",
  planTier: "free",
  apiKeyPreview: null,
  unlockedReportIds: [],
  alerts: [],
};

export function loadAccountState(): AccountState {
  try {
    const raw = window.localStorage.getItem(ACCOUNT_KEY);
    if (!raw) return EMPTY_ACCOUNT;
    return { ...EMPTY_ACCOUNT, ...JSON.parse(raw) };
  } catch {
    return EMPTY_ACCOUNT;
  }
}

export function saveAccountState(state: AccountState): void {
  try {
    window.localStorage.setItem(ACCOUNT_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors
  }
}

export function isFreeShowcase(reportId: string): boolean {
  return FREE_SHOWCASE_IDS.has(reportId);
}

export function hasFullReportAccess(account: AccountState, reportId: string): boolean {
  if (FREE_SHOWCASE_IDS.has(reportId)) return true;
  if (account.planTier !== "free") return true;
  return account.unlockedReportIds.includes(reportId);
}

export function getTrendSign(report: ReportFacts): TrendAlert["baselineSign"] {
  if (isReportSuppressed(report)) return "suppressed";
  if (report.balanceYoY === null || report.balanceYoY === 0) return "stable";
  return report.balanceYoY > 0 ? "positive" : "negative";
}

export async function completeCheckout(params: {
  email: string;
  name: string;
  company: string;
  plan: CheckoutPlan;
  reportId?: string;
  currentAccount: AccountState;
}): Promise<{ account: AccountState; mode: "stripe" | "api-sandbox" | "local-sandbox"; checkoutUrl?: string }> {
  const apiBase = getApiBaseUrl();
  const normalizedEmail = params.email.trim().toLowerCase();

  if (apiBase) {
    try {
      const createRes = await fetch(`${apiBase}/api/checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: normalizedEmail,
          name: params.name.trim(),
          company: params.company.trim(),
          plan: params.plan,
          reportId: params.reportId ?? null,
        }),
      });
      if (createRes.ok) {
        const order = (await createRes.json()) as {
          orderId: string;
          provider: string;
          checkoutUrl?: string | null;
        };
        if (order.provider === "stripe" && order.checkoutUrl) {
          return {
            account: params.currentAccount,
            mode: "stripe",
            checkoutUrl: order.checkoutUrl,
          };
        }

        const confirmRes = await fetch(`${apiBase}/api/checkout/${order.orderId}/confirm`, {
          method: "POST",
        });
        if (confirmRes.ok) {
          const confirmed = (await confirmRes.json()) as { entitlements: AccountState };
          const synced: AccountState = {
            ...EMPTY_ACCOUNT,
            ...confirmed.entitlements,
          };
          saveAccountState(synced);
          return { account: synced, mode: "api-sandbox" };
        }
      }
    } catch {
      // Fall back to local sandbox
    }
  }

  const next: AccountState = {
    ...params.currentAccount,
    email: normalizedEmail,
    name: params.name.trim() || params.currentAccount.name,
    company: params.company.trim() || params.currentAccount.company,
    planTier: params.plan === "avulso" ? params.currentAccount.planTier : params.plan,
    apiKeyPreview:
      params.plan === "avulso"
        ? params.currentAccount.apiKeyPreview
        : `ml_demo_${Math.random().toString(16).slice(2, 10)}...demo`,
    unlockedReportIds:
      params.plan === "avulso" && params.reportId
        ? [...new Set([params.reportId, ...params.currentAccount.unlockedReportIds])]
        : params.currentAccount.unlockedReportIds,
  };
  saveAccountState(next);
  return { account: next, mode: "local-sandbox" };
}

export async function addTrendAlert(
  account: AccountState,
  report: ReportFacts,
  emailOverride?: string,
): Promise<AccountState> {
  const email = (emailOverride || account.email || "assinante@demonstracao.local").trim().toLowerCase();
  const apiBase = getApiBaseUrl();

  if (apiBase) {
    try {
      const res = await fetch(`${apiBase}/api/alerts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, reportId: report.id }),
      });
      if (res.ok) {
        const created = (await res.json()) as TrendAlert;
        const next: AccountState = {
          ...account,
          email,
          alerts: [created, ...account.alerts.filter((a) => a.reportId !== report.id)],
        };
        saveAccountState(next);
        return next;
      }
    } catch {
      // Fall back to local storage
    }
  }

  const localAlert: TrendAlert = {
    alertId: `alt-${Date.now().toString(36)}`,
    email,
    reportId: report.id,
    city: report.city,
    sector: report.sector,
    baselineSign: getTrendSign(report),
    createdAt: new Date().toISOString(),
  };

  const next: AccountState = {
    ...account,
    email,
    alerts: [localAlert, ...account.alerts.filter((a) => a.reportId !== report.id)],
  };
  saveAccountState(next);
  return next;
}

export async function removeTrendAlert(
  account: AccountState,
  alertId: string,
): Promise<AccountState> {
  const apiBase = getApiBaseUrl();
  if (apiBase) {
    try {
      await fetch(`${apiBase}/api/alerts/${encodeURIComponent(alertId)}`, { method: "DELETE" });
    } catch {
      // Ignore network error and remove locally
    }
  }
  const next: AccountState = {
    ...account,
    alerts: account.alerts.filter((item) => item.alertId !== alertId),
  };
  saveAccountState(next);
  return next;
}
