import { useEffect, useState } from "react";
import {
  Activity,
  Building2,
  Check,
  Database,
  FileCheck2,
  FileSpreadsheet,
  Lock,
  Palette,
  TrendingUp,
} from "lucide-react";
import type { LeadPlan } from "../lib/leads";
import type { CheckoutPlan } from "../lib/entitlements";
import { fetchApiMetrics, isBackendConfigured, type ApiMetrics } from "../lib/api";

type CommercialSectionProps = {
  onCheckoutPlan: (plan: CheckoutPlan) => void;
  onSelectPlan: (plan: LeadPlan) => void;
};

export function HowItWorksSection() {
  const [metrics, setMetrics] = useState<ApiMetrics | null>(null);

  useEffect(() => {
    if (!isBackendConfigured()) return;
    let active = true;
    fetchApiMetrics().then((data) => {
      if (active && data) setMetrics(data);
    });
    return () => {
      active = false;
    };
  }, []);
  return (
    <section className="info-section" id="como-funciona">
      <div className="section-container">
        <div className="section-header">
          <span className="section-kicker">METODOLOGIA DETERMINÍSTICA</span>
          <h2>O código calcula. A narrativa só explica o que foi verificado.</h2>
          <p>
            Ninguém confia em relatório de mercado com número errado. Nossa arquitetura separa
            o cálculo estatístico da redação executiva para garantir rastreabilidade total.
          </p>
        </div>

        <div className="steps-grid">
          <article className="step-card">
            <div className="step-icon">
              <Database size={20} />
            </div>
            <span className="step-number">01 · INGESTÃO E AGREGADO</span>
            <h3>Bases oficiais sem dados pessoais</h3>
            <p>
              Cruzamento de CNPJ Aberto (RFB), Novo CAGED, RAIS e IBGE exclusivamente em nível
              agregado por município e CNAE, respeitando a LGPD e o sigilo estatístico para células
              menores que 5 estabelecimentos.
            </p>
          </article>

          <article className="step-card">
            <div className="step-icon">
              <TrendingUp size={20} />
            </div>
            <span className="step-number">02 · CÁLCULO DETERMINÍSTICO</span>
            <h3>JSON de fatos e gráficos por código</h3>
            <p>
              Densidade por mil habitantes, aberturas, baixas, saldo de empregos e remuneração média
              são calculados via código determinístico e versionados com a data de carga de cada fonte.
            </p>
          </article>

          <article className="step-card">
            <div className="step-icon">
              <FileCheck2 size={20} />
            </div>
            <span className="step-number">03 · DUPLA VERIFICAÇÃO</span>
            <h3>Auditoria numérica e coerência semântica</h3>
            <p>
              Um verificador extrai cada número da narrativa e confere contra o JSON de fatos.
              Também valida a direção das conclusões — impedindo a publicação se houver qualquer divergência.
            </p>
          </article>
        </div>

        <div className="compliance-strip">
          <div>
            <Lock size={16} />
            <span>Zero exposição de nomes de sócios (LGPD)</span>
          </div>
          <div>
            <Check size={16} />
            <span>Supressão automática para células &lt; 5 empresas</span>
          </div>
          <div>
            <Check size={16} />
            <span>Fonte e período de referência explícitos no rodapé</span>
          </div>
        </div>

        {metrics && (
          <div className="telemetry-strip" aria-label="Telemetria em tempo real da API">
            <div className="telemetry-title">
              <Activity size={16} />
              <strong>Telemetria da API (Fase 3)</strong>
            </div>
            <div className="telemetry-stats">
              <div>
                <strong>{metrics.verifierCorrectionRate}%</strong>
                <span>taxa de correção do verificador</span>
              </div>
              <div>
                <strong>{metrics.cacheHitRate}%</strong>
                <span>cache hit ({metrics.cachedReports} em cache)</span>
              </div>
              <div>
                <strong>US$ {metrics.avgCostPerFreshReportUsd.toFixed(4)}</strong>
                <span>custo médio / relatório</span>
              </div>
              <div>
                <strong>
                  {metrics.dailyBudget.tokensUsed.toLocaleString("pt-BR")} /{" "}
                  {metrics.dailyBudget.limitTokens.toLocaleString("pt-BR")}
                </strong>
                <span>tokens hoje (orçamento diário)</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

export function AccountantsSection({ onCheckoutPlan, onSelectPlan }: CommercialSectionProps) {
  return (
    <section className="commercial-section" id="para-contadores">
      <div className="section-container">
        <div className="section-header">
          <span className="section-kicker">MODELO COMERCIAL</span>
          <h2>Feito para contadores, franquias e decisões de expansão</h2>
          <p>
            Use relatórios prontos como serviço consultivo para clientes MEI e pequenas empresas,
            ou compare cidades antes de abrir sua próxima unidade.
          </p>
        </div>

        <div className="audience-grid">
          <div className="audience-card">
            <Palette size={20} />
            <h3>Contadores (Marca Branca)</h3>
            <p>
              Entregue análises locais com a marca e o CRC do seu escritório como diferencial
              recorrente para clientes em abertura ou revisão tributária.
            </p>
          </div>
          <div className="audience-card">
            <Building2 size={20} />
            <h3>Franquias e Imobiliárias</h3>
            <p>
              Compare densidade setorial, massa salarial e saldo do CAGED entre municípios antes
              de escolher ponto comercial ou nova praça.
            </p>
          </div>
          <div className="audience-card">
            <FileSpreadsheet size={20} />
            <h3>Consultorias e Prefeituras</h3>
            <p>
              Diagnósticos rápidos com metodologia transparente, exportação em PDF e acesso
              estruturado via planilha ou API.
            </p>
          </div>
        </div>

        <div className="plans-grid">
          <article className="plan-card">
            <span className="plan-tag">DECISÃO PONTUAL</span>
            <h3>Relatório Avulso</h3>
            <div className="plan-price"><strong>R$ 49</strong><span>/ relatório</span></div>
            <p className="plan-desc">
              Ideal para empreendedores ou consultores avaliando um município e setor específico.
            </p>
            <ul>
              <li><Check size={15} /> Relatório completo sob demanda (Web + PDF)</li>
              <li><Check size={15} /> Exportação CSV (Excel) e JSON de fatos</li>
              <li><Check size={15} /> Auditoria numérica e fontes datadas</li>
            </ul>
            <button className="button button-outline" onClick={() => onSelectPlan("avulso")}>
              Solicitar para minha cidade
            </button>
          </article>

          <article className="plan-card plan-featured">
            <span className="plan-tag">MELHOR RETORNO PARA ESCRITÓRIOS</span>
            <h3>Marca Branca para Contadores</h3>
            <div className="plan-price"><strong>R$ 299</strong><span>/ mês</span></div>
            <p className="plan-desc">
              Personalize relatórios com seu logotipo e cores para entregar análises de mercado aos seus clientes.
            </p>
            <ul>
              <li><Check size={15} /> Cabeçalho, logo e rodapé com a marca do escritório</li>
              <li><Check size={15} /> Acesso completo a todos os relatórios e CSV/JSON</li>
              <li><Check size={15} /> Comparador entre municípios e PDF pronto para envio</li>
            </ul>
            <button className="button button-accent" onClick={() => onCheckoutPlan("marca-branca")}>
              Ativar Marca Branca
            </button>
          </article>

          <article className="plan-card">
            <span className="plan-tag">MONITORAMENTO CONTÍNUO</span>
            <h3>Assinatura + Alertas</h3>
            <div className="plan-price"><strong>R$ 149</strong><span>/ mês</span></div>
            <p className="plan-desc">
              Para redes de franquias e equipes de expansão que acompanham múltiplas praças.
            </p>
            <ul>
              <li><Check size={15} /> Acesso completo ao catálogo oficial</li>
              <li><Check size={15} /> Alertas de mudança de tendência por cidade/setor</li>
              <li><Check size={15} /> Opção de upgrade para API B2B (R$ 490/mês)</li>
            </ul>
            <button className="button button-dark" onClick={() => onCheckoutPlan("assinatura")}>
              Ativar Assinatura
            </button>
          </article>
        </div>
      </div>
    </section>
  );
}
