import { useEffect, useState } from "react";
import { Check, Send } from "lucide-react";
import { submitLeadRequest, type LeadPlan, type LeadRequest } from "../lib/leads";

type RequestModalProps = {
  initialCity?: string;
  initialSector?: string;
  initialPlan?: LeadPlan;
  onClose: () => void;
};

const planLabels: Record<LeadPlan, string> = {
  avulso: "Relatório avulso (decisão pontual)",
  assinatura: "Assinatura com alertas mensais",
  "marca-branca": "Marca branca para contadores",
  api: "API ou planilha para integração",
};

export function RequestModal({
  initialCity = "",
  initialSector = "",
  initialPlan = "avulso",
  onClose,
}: RequestModalProps) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [city, setCity] = useState(initialCity);
  const [sector, setSector] = useState(initialSector);
  const [plan, setPlan] = useState<LeadPlan>(initialPlan);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [savedRecord, setSavedRecord] = useState<LeadRequest | null>(null);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    try {
      const record = await submitLeadRequest({
        name: name.trim(),
        email: email.trim(),
        company: company.trim(),
        city: city.trim(),
        sector: sector.trim(),
        plan,
        notes: notes.trim(),
      });
      setSavedRecord(record);
    } finally {
      setSubmitting(false);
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
      <section className="modal" role="dialog" aria-modal="true" aria-label="Solicitar relatório sob demanda">
        {savedRecord ? (
          <div className="success-state">
            <span className="success-icon">
              <Check size={24} />
            </span>
            <h2>Solicitação registrada</h2>
            <p>
              Recebemos seu pedido para <strong>{savedRecord.sector}</strong> em{" "}
              <strong>{savedRecord.city}</strong> ({planLabels[savedRecord.plan]}).
            </p>
            <div className="receipt-box">
              <div>
                <span>Protocolo</span>
                <strong>{savedRecord.id}</strong>
              </div>
              <div>
                <span>Registro</span>
                <strong>
                  {savedRecord.deliveryMode === "api"
                    ? "Salvo na API FastAPI (SQLite)"
                    : savedRecord.deliveryMode === "webhook"
                      ? "Enviado ao atendimento"
                      : "Salvo localmente no navegador"}
                </strong>
              </div>
            </div>
            <button className="button button-dark" onClick={onClose}>
              Concluir
            </button>
          </div>
        ) : (
          <>
            <button className="modal-close" onClick={onClose} aria-label="Fechar">
              ×
            </button>
            <span className="section-kicker">RELATÓRIO SOB DEMANDA</span>
            <h2>Quero este relatório para minha cidade</h2>
            <p className="modal-subtitle">
              Informe o município e o setor desejado para receber uma amostra personalizada com prazo e valor.
            </p>
            <form onSubmit={handleSubmit}>
              <div className="form-row">
                <label>
                  Nome *
                  <input
                    required
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Seu nome"
                  />
                </label>
                <label>
                  E-mail profissional *
                  <input
                    required
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="nome@empresa.com"
                  />
                </label>
              </div>
              <div className="form-row">
                <label>
                  Cidade / UF *
                  <input
                    required
                    value={city}
                    onChange={(event) => setCity(event.target.value)}
                    placeholder="Ex.: Campina Grande - PB"
                  />
                </label>
                <label>
                  Setor ou CNAE *
                  <input
                    required
                    value={sector}
                    onChange={(event) => setSector(event.target.value)}
                    placeholder="Ex.: Padarias"
                  />
                </label>
              </div>
              <div className="form-row">
                <label>
                  Formato de interesse
                  <select value={plan} onChange={(event) => setPlan(event.target.value as LeadPlan)}>
                    {Object.entries(planLabels).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Escritório / Empresa (opcional)
                  <input
                    value={company}
                    onChange={(event) => setCompany(event.target.value)}
                    placeholder="Ex.: Contabilidade Silva"
                  />
                </label>
              </div>
              <label>
                Objetivo da análise (opcional)
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Ex.: avaliar abertura de nova unidade ou entregar para cliente MEI"
                />
              </label>
              <button className="button button-accent" type="submit" disabled={submitting}>
                <Send size={15} />
                {submitting ? "Registrando..." : "Solicitar proposta"}
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
}
