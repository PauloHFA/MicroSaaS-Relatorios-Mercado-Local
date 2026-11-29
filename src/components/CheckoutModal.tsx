import { useEffect, useState } from "react";
import { Check, CreditCard, ShieldCheck } from "lucide-react";
import {
  completeCheckout,
  PLAN_OPTIONS,
  type AccountState,
  type CheckoutPlan,
} from "../lib/entitlements";

type CheckoutModalProps = {
  account: AccountState;
  initialPlan: CheckoutPlan;
  reportId?: string;
  reportTitle?: string;
  onSuccess: (nextAccount: AccountState) => void;
  onClose: () => void;
};

export function CheckoutModal({
  account,
  initialPlan,
  reportId,
  reportTitle,
  onSuccess,
  onClose,
}: CheckoutModalProps) {
  const [plan, setPlan] = useState<CheckoutPlan>(initialPlan);
  const [name, setName] = useState(account.name);
  const [email, setEmail] = useState(account.email);
  const [company, setCompany] = useState(account.company);
  const [processing, setProcessing] = useState(false);
  const [completedMode, setCompletedMode] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const activePlan = PLAN_OPTIONS[plan];

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setProcessing(true);
    try {
      const result = await completeCheckout({
        email,
        name,
        company,
        plan,
        reportId: plan === "avulso" ? reportId : undefined,
        currentAccount: account,
      });

      if (result.mode === "stripe" && result.checkoutUrl) {
        window.location.href = result.checkoutUrl;
        return;
      }

      onSuccess(result.account);
      setCompletedMode(result.mode);
    } finally {
      setProcessing(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="modal" role="dialog" aria-modal="true" aria-label="Checkout e desbloqueio">
        {completedMode ? (
          <div className="success-state">
            <span className="success-icon">
              <Check size={24} />
            </span>
            <h2>Acesso liberado!</h2>
            <p>
              <strong>{activePlan.name}</strong> ativado para <strong>{email}</strong>.
              {plan === "avulso" && reportTitle
                ? ` O relatório ${reportTitle} já está disponível com séries históricas, CSV/JSON e PDF.`
                : " Todos os 50 relatórios oficiais, exportações e alertas já estão liberados."}
            </p>
            <button className="button button-dark" onClick={onClose}>
              Acessar relatório agora
            </button>
          </div>
        ) : (
          <>
            <button className="modal-close" onClick={onClose} aria-label="Fechar">
              ×
            </button>
            <span className="section-kicker">DESBLOQUEIO E ASSINATURA</span>
            <h2>{activePlan.name}</h2>
            <p className="modal-subtitle">
              {activePlan.priceLabel} ({activePlan.billingLabel}) · {activePlan.description}
            </p>

            <div className="plan-selector-row">
              {(Object.keys(PLAN_OPTIONS) as CheckoutPlan[])
                .filter((key) => key !== "avulso" || Boolean(reportId))
                .map((key) => {
                  const opt = PLAN_OPTIONS[key];
                  return (
                    <button
                      type="button"
                      key={key}
                      className={`plan-chip ${plan === key ? "active" : ""}`}
                      onClick={() => setPlan(key)}
                    >
                      <strong>{opt.name}</strong>
                      <span>{opt.priceLabel}</span>
                    </button>
                  );
                })}
            </div>

            <form onSubmit={handleSubmit}>
              <div className="form-row">
                <label>
                  Seu nome *
                  <input
                    required
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Nome completo"
                  />
                </label>
                <label>
                  E-mail da conta *
                  <input
                    required
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="voce@escritorio.com.br"
                  />
                </label>
              </div>
              <label>
                Escritório / Empresa (opcional)
                <input
                  value={company}
                  onChange={(event) => setCompany(event.target.value)}
                  placeholder="Ex.: Contabilidade Exemplo"
                />
              </label>

              <div className="sandbox-notice">
                <ShieldCheck size={16} />
                <span>
                  Ambiente de demonstração (sandbox): sem cobrança real no cartão — o desbloqueio é
                  simulado imediatamente (pronto para Stripe Checkout via <code>STRIPE_SECRET_KEY</code>).
                </span>
              </div>

              <button className="button button-accent" type="submit" disabled={processing}>
                <CreditCard size={15} />
                {processing
                  ? "Processando..."
                  : `Confirmar ${activePlan.name} (${activePlan.priceLabel})`}
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
}
