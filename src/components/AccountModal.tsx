import { useEffect } from "react";
import { ArrowUpRight, Bell, KeyRound, ShieldCheck, Trash2 } from "lucide-react";
import {
  EMPTY_ACCOUNT,
  saveAccountState,
  type AccountState,
  type CheckoutPlan,
} from "../lib/entitlements";

type AccountModalProps = {
  account: AccountState;
  onRemoveAlert: (alertId: string) => void;
  onOpenReportById: (reportId: string) => void;
  onUpgrade: (plan: CheckoutPlan) => void;
  onResetAccount: (empty: AccountState) => void;
  onClose: () => void;
};

const TIER_LABELS: Record<AccountState["planTier"], string> = {
  free: "Camada Gratuita (Vitrine)",
  assinatura: "Assinatura + Alertas Mensais",
  "marca-branca": "Marca Branca para Contadores",
  api: "API + Planilha B2B",
};

export function AccountModal({
  account,
  onRemoveAlert,
  onOpenReportById,
  onUpgrade,
  onResetAccount,
  onClose,
}: AccountModalProps) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="modal" role="dialog" aria-modal="true" aria-label="Minha conta e alertas">
        <button className="modal-close" onClick={onClose} aria-label="Fechar">
          ×
        </button>
        <span className="section-kicker">MINHA CONTA · MICRO-SAAS</span>
        <h2>{TIER_LABELS[account.planTier]}</h2>
        <p className="modal-subtitle">
          {account.email
            ? `${account.name ? `${account.name} · ` : ""}${account.email}`
            : "Você está navegando na camada gratuita (3 relatórios completos de vitrine + resumos em todo o catálogo)."}
        </p>

        <div className="account-summary-grid">
          <div className="account-stat">
            <ShieldCheck size={16} />
            <div>
              <strong>
                {account.planTier === "free"
                  ? `${account.unlockedReportIds.length} avulso(s)`
                  : "Todos (50)"}
              </strong>
              <span>relatórios liberados</span>
            </div>
          </div>
          <div className="account-stat">
            <Bell size={16} />
            <div>
              <strong>{account.alerts.length}</strong>
              <span>alertas de tendência</span>
            </div>
          </div>
        </div>

        {account.apiKeyPreview && (
          <div className="apikey-box">
            <KeyRound size={15} />
            <span>
              Chave API ativa: <code>{account.apiKeyPreview}</code>
            </span>
          </div>
        )}

        <div className="alerts-section">
          <h4>Alertas de mudança de tendência ({account.alerts.length})</h4>
          {account.alerts.length === 0 ? (
            <p className="muted-meta">
              Nenhum alerta cadastrado ainda. Abra qualquer relatório e clique em “Criar alerta” para
              monitorar mudanças de tendência no município e setor.
            </p>
          ) : (
            <ul className="alerts-list">
              {account.alerts.map((alert) => (
                <li key={alert.alertId}>
                  <div>
                    <strong>
                      {alert.sector} — {alert.city}
                    </strong>
                    <span>Tendência monitorada: {alert.baselineSign}</span>
                  </div>
                  <div className="alert-row-actions">
                    <button
                      type="button"
                      className="inline-link"
                      onClick={() => {
                        onOpenReportById(alert.reportId);
                        onClose();
                      }}
                    >
                      Abrir <ArrowUpRight size={13} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => onRemoveAlert(alert.alertId)}
                      aria-label={`Remover alerta de ${alert.sector}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="account-footer-actions">
          {account.planTier === "free" ? (
            <button
              type="button"
              className="button button-accent"
              onClick={() => {
                onClose();
                onUpgrade("marca-branca");
              }}
            >
              Ativar Marca Branca ou Assinatura
            </button>
          ) : (
            <button
              type="button"
              className="button button-outline"
              onClick={() => {
                saveAccountState(EMPTY_ACCOUNT);
                onResetAccount(EMPTY_ACCOUNT);
              }}
            >
              Voltar para camada gratuita (demo)
            </button>
          )}
          <button type="button" className="button button-dark" onClick={onClose}>
            Fechar
          </button>
        </div>
      </section>
    </div>
  );
}
