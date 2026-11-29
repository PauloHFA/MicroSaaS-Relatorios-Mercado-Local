import { buildApiUrl, isBackendConfigured } from "./api";

export type LeadPlan = "avulso" | "assinatura" | "marca-branca" | "api";

export type LeadRequest = {
  id: string;
  name: string;
  email: string;
  company: string;
  city: string;
  sector: string;
  plan: LeadPlan;
  notes: string;
  createdAt: string;
  deliveryMode: "api" | "webhook" | "local";
};

export type LeadRequestInput = Omit<LeadRequest, "id" | "createdAt" | "deliveryMode">;

export type AnalyticsEvent = {
  type: "view_report" | "export_pdf" | "open_compare" | "submit_lead" | "toggle_whitelabel";
  label: string;
  timestamp: string;
};

const LEADS_KEY = "mercado_local_requests_v1";
const EVENTS_KEY = "mercado_local_events_v1";

export function loadSavedLeads(): LeadRequest[] {
  try {
    const raw = window.localStorage.getItem(LEADS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function trackEvent(type: AnalyticsEvent["type"], label: string): void {
  try {
    const raw = window.localStorage.getItem(EVENTS_KEY);
    const existing: AnalyticsEvent[] = raw ? JSON.parse(raw) : [];
    const next = [...existing.slice(-99), { type, label, timestamp: new Date().toISOString() }];
    window.localStorage.setItem(EVENTS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or private mode failures
  }
}

export async function submitLeadRequest(input: LeadRequestInput): Promise<LeadRequest> {
  const webhookUrl = import.meta.env.VITE_LEADS_WEBHOOK_URL as string | undefined;

  let deliveryMode: "api" | "webhook" | "local" = "local";
  let serverId: string | null = null;
  let serverCreatedAt: string | null = null;

  if (isBackendConfigured()) {
    try {
      const response = await fetch(buildApiUrl("/api/leads"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (response.ok) {
        const data = (await response.json()) as { id: string; createdAt: string };
        deliveryMode = "api";
        serverId = data.id;
        serverCreatedAt = data.createdAt;
      }
    } catch {
      // Fallback to webhook or local persistence
    }
  }

  if (deliveryMode === "local" && webhookUrl && webhookUrl.trim().length > 0) {
    try {
      const response = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...input, source: "mercado-local-mvp" }),
      });
      if (response.ok) {
        deliveryMode = "webhook";
      }
    } catch {
      // Fallback to local persistence
    }
  }

  const record: LeadRequest = {
    ...input,
    id: serverId ?? `req-${Date.now()}`,
    createdAt: serverCreatedAt ?? new Date().toISOString(),
    deliveryMode,
  };

  try {
    const existing = loadSavedLeads();
    window.localStorage.setItem(LEADS_KEY, JSON.stringify([record, ...existing].slice(0, 50)));
  } catch {
    // Ignore storage failures
  }

  trackEvent("submit_lead", `${input.city} | ${input.sector} | ${input.plan}`);
  return record;
}
