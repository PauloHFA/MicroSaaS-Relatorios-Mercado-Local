"""Camada comercial da Fase 4: planos, checkout (Stripe/sandbox), alertas de tendência e exportação."""

from __future__ import annotations

import csv
import html
import io
import secrets
from typing import Any

import httpx

from backend.config import Settings
from backend.engine import FactsRepository
from backend.storage import BackendStorage
from backend.verifier import MIN_STATISTICAL_CELL, is_suppressed

PLAN_CATALOG: dict[str, dict[str, Any]] = {
    "avulso": {
        "id": "avulso",
        "name": "Relatório Avulso",
        "priceBrl": 49.0,
        "billing": "one_time",
        "description": "Desbloqueia 1 relatório completo (narrativa auditada, séries históricas, CSV/JSON e PDF).",
    },
    "assinatura": {
        "id": "assinatura",
        "name": "Assinatura + Alertas",
        "priceBrl": 149.0,
        "billing": "monthly",
        "description": "Acesso completo a todos os relatórios, exportação CSV/JSON e alertas de mudança de tendência.",
    },
    "marca-branca": {
        "id": "marca-branca",
        "name": "Marca Branca para Contadores",
        "priceBrl": 299.0,
        "billing": "monthly",
        "description": "Catálogo completo + personalização com logo/CRC do escritório em tela e PDF editorial.",
    },
    "api": {
        "id": "api",
        "name": "API + Planilha B2B",
        "priceBrl": 490.0,
        "billing": "monthly",
        "description": "Acesso completo + chave de API REST + exportações em lote para franquias e consultorias.",
    },
}


def trend_sign_for_report(facts: dict[str, Any]) -> str:
    if is_suppressed(facts):
        return "suppressed"
    val = facts.get("balanceYoY")
    if val is None or val == 0:
        return "stable"
    return "positive" if val > 0 else "negative"


def create_checkout_order(
    settings: Settings,
    storage: BackendStorage,
    email: str,
    plan: str,
    name: str = "",
    company: str = "",
    report_id: str | None = None,
) -> dict[str, Any]:
    if plan not in PLAN_CATALOG:
        raise ValueError(f"Plano inválido: {plan}")
    if plan == "avulso" and not report_id:
        raise ValueError("Plano 'avulso' exige o campo reportId.")

    plan_info = PLAN_CATALOG[plan]
    amount_brl = float(plan_info["priceBrl"])
    storage.upsert_account(email=email, name=name, company=company)

    checkout_url: str | None = None
    provider = "sandbox"

    if settings.stripe_secret_key:
        provider = "stripe"
        mode = "payment" if plan_info["billing"] == "one_time" else "subscription"
        form_data = {
            "mode": mode,
            "customer_email": email,
            "success_url": f"{settings.public_app_url}/?checkout=success",
            "cancel_url": f"{settings.public_app_url}/?checkout=cancelled",
            "line_items[0][price_data][currency]": "brl",
            "line_items[0][price_data][unit_amount]": str(int(round(amount_brl * 100))),
            "line_items[0][price_data][product_data][name]": f"Mercado Local — {plan_info['name']}",
            "line_items[0][quantity]": "1",
        }
        if mode == "subscription":
            form_data["line_items[0][price_data][recurring][interval]"] = "month"

        response = httpx.post(
            "https://api.stripe.com/v1/checkout/sessions",
            headers={"Authorization": f"Bearer {settings.stripe_secret_key}"},
            data=form_data,
            timeout=20.0,
        )
        response.raise_for_status()
        checkout_url = response.json().get("url")

    order = storage.create_order(
        email=email,
        plan=plan,
        amount_brl=amount_brl,
        provider=provider,
        report_id=report_id,
        checkout_url=checkout_url,
    )
    return order


def confirm_order(
    storage: BackendStorage,
    order_id: str,
    allow_stripe_manual: bool = False,
) -> dict[str, Any]:
    order = storage.get_order(order_id)
    if not order:
        raise KeyError(f"Pedido '{order_id}' não encontrado.")
    if order["provider"] == "stripe" and not allow_stripe_manual:
        raise PermissionError("Pedidos Stripe só podem ser confirmados via webhook assinado.")

    paid_order = storage.mark_order_paid(order_id)
    assert paid_order is not None

    plan = paid_order["plan"]
    email = paid_order["email"]

    if plan == "avulso" and paid_order["reportId"]:
        storage.unlock_report(email=email, report_id=paid_order["reportId"], order_id=order_id)
    else:
        api_key = f"ml_live_{secrets.token_hex(12)}" if plan in {"api", "assinatura", "marca-branca"} else None
        storage.upsert_account(email=email, plan_tier=plan, api_key=api_key)

    entitlements = storage.get_account_entitlements(email)
    return {"order": paid_order, "entitlements": entitlements}


def evaluate_trend_alerts(storage: BackendStorage, facts_repo: FactsRepository) -> list[dict[str, Any]]:
    """Compara a tendência atual de cada alerta com a linha de base registrada."""
    triggered: list[dict[str, Any]] = []
    for alert in storage.list_alerts():
        try:
            facts = facts_repo.get_report(alert["reportId"])
        except KeyError:
            continue
        current_sign = trend_sign_for_report(facts)
        if current_sign != alert["baselineSign"]:
            triggered.append(
                {
                    **alert,
                    "currentSign": current_sign,
                    "message": (
                        f"O setor {alert['sector']} em {alert['city']} mudou de tendência: "
                        f"{alert['baselineSign']} -> {current_sign}."
                    ),
                }
            )
    return triggered


def export_report_csv(facts: dict[str, Any]) -> str:
    """Exporta fatos do relatório em CSV (UTF-8 BOM, separador ';' para Excel PT-BR), respeitando sigilo < 5."""
    suppressed = is_suppressed(facts)
    buffer = io.StringIO()
    writer = csv.writer(buffer, delimiter=";", lineterminator="\r\n")

    writer.writerow(["Secao", "Indicador", "Valor", "Referencia"])
    writer.writerow(["Identificacao", "Municipio", f"{facts['city']} - {facts['state']}", f"IBGE {facts['ibgeCode']}"])
    writer.writerow(["Identificacao", "Setor", facts["sector"], facts["cnae"]])
    writer.writerow(["Identificacao", "Populacao", facts["population"], f"IBGE {facts['populationYear']}"])
    writer.writerow(["Identificacao", "PIB Municipal (R$ mil)", facts["municipalGdpThousands"], f"IBGE {facts['gdpYear']}"])
    writer.writerow(["Conformidade", "Sigilo estatistico (< 5)", "Sim" if suppressed else "Nao", f"Limite {MIN_STATISTICAL_CELL}"])

    if suppressed:
        writer.writerow(["Indicadores", "Unidades locais ativas", f"< {MIN_STATISTICAL_CELL} (suprimido)", str(facts["latestYear"])])
        writer.writerow(["Indicadores", "Empregos assalariados", "Suprimido", str(facts["latestYear"])])
        writer.writerow(["Indicadores", "Salario medio mensal estimado (R$)", "Suprimido", str(facts["latestYear"])])
    else:
        writer.writerow(["Indicadores", "Unidades locais ativas", facts["establishments"], str(facts["latestYear"])])
        writer.writerow(["Indicadores", "Variacao anual unidades", facts["balanceYoY"], f"{facts['previousYear']}->{facts['latestYear']}"])
        writer.writerow(["Indicadores", "Densidade por mil habitantes", facts["perThousand"], str(facts["latestYear"])])
        writer.writerow(["Indicadores", "Empregos assalariados", facts["formalJobs"], str(facts["latestYear"])])
        writer.writerow(["Indicadores", "Variacao anual empregos", facts["jobsBalanceYoY"], f"{facts['previousYear']}->{facts['latestYear']}"])
        writer.writerow(["Indicadores", "Salario medio mensal estimado (R$)", facts["averageSalary"], str(facts["latestYear"])])

    writer.writerow(["Benchmark", "Media estadual densidade (/mil hab.)", facts["stateAvgPerThousand"], facts["stateName"]])
    writer.writerow(["Benchmark", "Media estadual salario (R$)", facts["stateAvgSalary"], facts["stateName"]])

    if not suppressed and facts.get("annualSeries"):
        for point in facts["annualSeries"]:
            writer.writerow(["Serie anual", f"Unidades locais ({point['ano']})", point["unidades"], "IBGE CEMPRE 9528"])
            writer.writerow(["Serie anual", f"Empregos assalariados ({point['ano']})", point["empregos"], "IBGE CEMPRE 9528"])

    for src in facts.get("sources", []):
        writer.writerow(["Fonte", src["name"], src["referenceDate"], src["attribution"]])

    return "\ufeff" + buffer.getvalue()


def render_editorial_html(
    facts: dict[str, Any],
    narrative: dict[str, Any],
    office_name: str = "",
    subtitle: str = "",
    accent_color: str = "#0f4c42",
) -> str:
    """Renderiza documento HTML editorial pronto para PDF (com rodapé de fontes e marca branca opcional)."""
    suppressed = is_suppressed(facts)
    safe_color = accent_color if accent_color.startswith("#") and len(accent_color) in {4, 7} else "#0f4c42"

    brand_html = ""
    if office_name.strip():
        brand_html = (
            f"<div class='brand-bar' style='border-left: 5px solid {html.escape(safe_color)}'>"
            f"<strong>{html.escape(office_name.strip())}</strong>"
            f"<span>{html.escape(subtitle.strip())}</span>"
            f"</div>"
        )

    paragraphs_html = "".join(
        f"<p>{html.escape(p)}</p>" for p in narrative.get("paragraphs", [narrative.get("text", "")])
    )
    sources_html = "".join(
        f"<li><strong>{html.escape(s['name'])}</strong> — Referência: {html.escape(s['referenceDate'])} ({html.escape(s['attribution'])})</li>"
        for s in facts.get("sources", [])
    )

    est_display = f"&lt; {MIN_STATISTICAL_CELL} (suprimido)" if suppressed else str(facts["establishments"])
    jobs_display = "Suprimido" if suppressed else str(facts["formalJobs"])
    sal_display = "Suprimido" if suppressed else f"R$ {facts['averageSalary']}"
    dens_display = "Suprimido" if suppressed else str(facts["perThousand"])

    return f"""<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>{html.escape(facts['sector'])} em {html.escape(facts['city'])} — Relatório Editorial</title>
  <style>
    body {{ font-family: Georgia, serif; color: #17312b; max-width: 820px; margin: 32px auto; padding: 0 24px; line-height: 1.6; }}
    .brand-bar {{ background: #f7f8f5; padding: 14px 18px; margin-bottom: 24px; display: flex; flex-direction: column; gap: 4px; font-family: Arial, sans-serif; }}
    .kicker {{ font-family: Arial, sans-serif; font-size: 11px; letter-spacing: .14em; font-weight: 700; color: {html.escape(safe_color)}; text-transform: uppercase; }}
    h1 {{ margin: 8px 0 6px; font-size: 34px; }}
    .meta {{ font-family: Arial, sans-serif; color: #5b6d66; font-size: 13px; margin-bottom: 24px; }}
    .kpis {{ display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin: 20px 0 24px; font-family: Arial, sans-serif; }}
    .kpi {{ border: 1px solid #d5deda; border-radius: 6px; padding: 12px; }}
    .kpi span {{ display: block; font-size: 11px; color: #677871; }}
    .kpi strong {{ display: block; font-size: 20px; margin-top: 4px; }}
    footer {{ margin-top: 32px; padding-top: 16px; border-top: 1px solid #d5deda; font-family: Arial, sans-serif; font-size: 11.5px; color: #5b6d66; }}
    ul {{ padding-left: 18px; }}
  </style>
</head>
<body>
  {brand_html}
  <div class="kicker">RELATÓRIO DE MERCADO LOCAL · {html.escape(facts['cnae'])}</div>
  <h1>{html.escape(facts['sector'])} em {html.escape(facts['city'])}</h1>
  <div class="meta">{html.escape(facts['city'])}, {html.escape(facts['stateName'])} · Cód. IBGE {html.escape(facts['ibgeCode'])} · Atualizado em {html.escape(facts['updatedAt'])}</div>
  <div class="kpis">
    <div class="kpi"><span>Unidades locais ({facts['latestYear']})</span><strong>{est_display}</strong></div>
    <div class="kpi"><span>Por mil habitantes</span><strong>{dens_display}</strong></div>
    <div class="kpi"><span>Assalariados</span><strong>{jobs_display}</strong></div>
    <div class="kpi"><span>Salário médio</span><strong>{sal_display}</strong></div>
  </div>
  <section>{paragraphs_html}</section>
  <footer>
    <strong>Fontes oficiais e datas de referência:</strong>
    <ul>{sources_html}</ul>
    <p>Relatório estritamente informativo, gerado a partir de dados agregados (LGPD, sem nomes de sócios, com sigilo estatístico para células &lt; {MIN_STATISTICAL_CELL}). Não constitui consultoria de investimento.</p>
  </footer>
</body>
</html>"""
