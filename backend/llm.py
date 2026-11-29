"""Adaptadores de geração de narrativa (determinístico local, OpenAI e Gemini).

Regra inviolável: o modelo recebe EXCLUSIVAMENTE o JSON de fatos calculados em SQL.
"""

from __future__ import annotations

from dataclasses import dataclass
import json
from typing import Any, Protocol

import httpx

from backend.config import Settings
from backend.verifier import MIN_STATISTICAL_CELL, is_suppressed

SYSTEM_PROMPT = (
    "Você é um analista econômico redigindo um resumo executivo curto (3 parágrafos em português do Brasil) "
    "para um relatório de mercado local. REGRAS ESTRITAS:\n"
    "1. Cite APENAS números que aparecem literalmente no JSON de fatos fornecido. Não faça contas, não arredonde, "
    "não invente percentuais nem cite códigos CNAE dentro do texto.\n"
    "2. Nunca chame um saldo negativo de crescimento ou expansão.\n"
    "3. Nunca use a expressão 'mercado saturado' nem dê recomendação de investimento.\n"
    "4. Se suppressed=true, informe que há menos de 5 unidades locais e não cite contagens exatas.\n"
    "5. Responda apenas com os parágrafos separados por linha em branco."
)


@dataclass
class LLMCallResult:
    paragraphs: list[str]
    text: str
    input_tokens: int
    output_tokens: int
    estimated_cost_usd: float
    provider: str
    model: str


class NarrativeProvider(Protocol):
    def generate(
        self, facts: dict[str, Any], correction_feedback: str | None = None
    ) -> LLMCallResult: ...


def _fmt_int(value: int) -> str:
    return f"{value:,}".replace(",", ".")


def _fmt_dec(value: float) -> str:
    return f"{value:,.2f}".replace(",", "_").replace(".", ",").replace("_", ".")


def _extract_prompt_facts(facts: dict[str, Any]) -> dict[str, Any]:
    """Filtra apenas o subconjunto estrito de fatos determinísticos enviado ao LLM."""
    return {
        "city": facts["city"],
        "state": facts["state"],
        "sector": facts["sector"],
        "suppressed": is_suppressed(facts),
        "latestYear": facts["latestYear"],
        "previousYear": facts["previousYear"],
        "population": facts["population"],
        "populationYear": facts["populationYear"],
        "establishments": facts.get("establishments"),
        "previousEstablishments": facts.get("previousEstablishments"),
        "balanceYoY": facts.get("balanceYoY"),
        "perThousand": facts.get("perThousand"),
        "formalJobs": facts.get("formalJobs"),
        "jobsBalanceYoY": facts.get("jobsBalanceYoY"),
        "averageSalary": facts.get("averageSalary"),
        "stateAvgPerThousand": facts["stateAvgPerThousand"],
        "stateAvgSalary": facts["stateAvgSalary"],
    }


def _estimate_cost(settings: Settings, input_tokens: int, output_tokens: int) -> float:
    cost = (
        (input_tokens / 1_000_000) * settings.input_cost_per_1m_usd
        + (output_tokens / 1_000_000) * settings.output_cost_per_1m_usd
    )
    return round(cost, 6)


class DeterministicProvider:
    """Provedor local determinístico (custo zero) para operação sem chave de API externa."""

    def generate(
        self, facts: dict[str, Any], correction_feedback: str | None = None
    ) -> LLMCallResult:
        del correction_feedback
        suppressed = is_suppressed(facts)
        city = facts["city"]
        sector_lower = str(facts["sector"]).lower()
        pop = _fmt_int(int(facts["population"]))
        pop_year = str(facts["populationYear"])
        latest_year = int(facts["latestYear"])
        prev_year = int(facts["previousYear"])
        state_density = _fmt_dec(float(facts["stateAvgPerThousand"]))
        state_salary = f"R$ {_fmt_int(int(facts['stateAvgSalary']))}"

        if suppressed:
            paragraphs = [
                (
                    f"Em {city} (população estimada pelo IBGE em {pop} habitantes em {pop_year}), "
                    f"o recorte de {sector_lower} reúne menos de {MIN_STATISTICAL_CELL} unidades locais ativas "
                    f"no CEMPRE {latest_year}."
                ),
                (
                    f"Por política de sigilo estatístico aplicada na camada SQL, contagens exatas de "
                    f"estabelecimentos, empregos assalariados e salários são suprimidas. Como referência "
                    f"estadual dos municípios não suprimidos, o setor apresenta densidade média de {state_density} "
                    f"unidades por mil habitantes e salário médio estimado de {state_salary}."
                ),
            ]
        else:
            est = int(facts["establishments"])
            prev_est = int(facts["previousEstablishments"] or est)
            balance = int(facts["balanceYoY"] or 0)
            per_thousand = float(facts["perThousand"] or 0.0)
            jobs = int(facts["formalJobs"] or 0)
            jobs_yoy = int(facts["jobsBalanceYoY"] or 0)
            salary = int(facts["averageSalary"] or 0)

            density_cmp = (
                "acima da média estadual dos municípios analisados"
                if per_thousand > float(facts["stateAvgPerThousand"])
                else "abaixo da média estadual dos municípios analisados"
                if per_thousand < float(facts["stateAvgPerThousand"])
                else "em linha com a média estadual"
            )
            units_dir = (
                f"saldo líquido positivo de {_fmt_int(balance)} unidades"
                if balance > 0
                else f"saldo líquido negativo de {_fmt_int(abs(balance))} unidades"
                if balance < 0
                else "estabilidade no total de unidades"
            )
            jobs_dir = (
                f"ganho líquido de {_fmt_int(jobs_yoy)} vínculos assalariados"
                if jobs_yoy > 0
                else f"queda líquida de {_fmt_int(abs(jobs_yoy))} vínculos assalariados"
                if jobs_yoy < 0
                else "estabilidade no total de vínculos assalariados"
            )
            salary_cmp = (
                "acima da referência estadual"
                if salary > int(facts["stateAvgSalary"])
                else "abaixo da referência estadual"
                if salary < int(facts["stateAvgSalary"])
                else "igual à referência estadual"
            )
            salary_clause = (
                f"com salário médio mensal estimado em R$ {_fmt_int(salary)} ({salary_cmp} de {state_salary})"
                if salary > 0
                else f"com referência estadual de salário médio estimado em {state_salary}"
            )

            paragraphs = [
                (
                    f"Em {city} (população estimada pelo IBGE em {pop} habitantes em {pop_year}), "
                    f"o setor de {sector_lower} contabiliza {_fmt_int(est)} unidades locais ativas no CEMPRE {latest_year}, "
                    f"equivalentes a {_fmt_dec(per_thousand)} por mil habitantes — patamar {density_cmp} "
                    f"({state_density} por mil habitantes)."
                ),
                (
                    f"Na comparação anual entre {prev_year} ({_fmt_int(prev_est)} unidades) e "
                    f"{latest_year} ({_fmt_int(est)} unidades), o segmento registrou {units_dir}."
                ),
                (
                    f"No mercado de trabalho formal, o setor soma {_fmt_int(jobs)} pessoas ocupadas "
                    f"assalariadas ({jobs_dir} frente a {prev_year}), {salary_clause}."
                ),
            ]

        text = " ".join(paragraphs)
        return LLMCallResult(
            paragraphs=paragraphs,
            text=text,
            input_tokens=0,
            output_tokens=0,
            estimated_cost_usd=0.0,
            provider="deterministic-local",
            model="template-v1",
        )


class OpenAIProvider:
    """Adaptador HTTP para OpenAI / APIs compatíveis com Chat Completions."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def generate(
        self, facts: dict[str, Any], correction_feedback: str | None = None
    ) -> LLMCallResult:
        if not self.settings.openai_api_key:
            raise RuntimeError("OPENAI_API_KEY não configurada para LLM_PROVIDER=openai.")

        prompt_facts = json.dumps(_extract_prompt_facts(facts), ensure_ascii=False)
        user_msg = f"JSON de fatos determinísticos:\n{prompt_facts}"
        if correction_feedback:
            user_msg += f"\n\nCORREÇÃO OBRIGATÓRIA DA TENTATIVA ANTERIOR:\n{correction_feedback}"

        response = httpx.post(
            f"{self.settings.openai_base_url}/chat/completions",
            headers={
                "Authorization": f"Bearer {self.settings.openai_api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": self.settings.llm_model,
                "temperature": 0.2,
                "messages": [
                    {"role": "system", "content": SYSTEM_PROMPT},
                    {"role": "user", "content": user_msg},
                ],
            },
            timeout=30.0,
        )
        response.raise_for_status()
        body = response.json()
        content = body["choices"][0]["message"]["content"].strip()
        usage = body.get("usage", {})
        in_tok = int(usage.get("prompt_tokens", 0))
        out_tok = int(usage.get("completion_tokens", 0))
        paragraphs = [p.strip() for p in content.split("\n\n") if p.strip()]
        return LLMCallResult(
            paragraphs=paragraphs,
            text=" ".join(paragraphs),
            input_tokens=in_tok,
            output_tokens=out_tok,
            estimated_cost_usd=_estimate_cost(self.settings, in_tok, out_tok),
            provider="openai",
            model=self.settings.llm_model,
        )


class GeminiProvider:
    """Adaptador HTTP para Google Gemini API (generateContent)."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def generate(
        self, facts: dict[str, Any], correction_feedback: str | None = None
    ) -> LLMCallResult:
        if not self.settings.gemini_api_key:
            raise RuntimeError("GEMINI_API_KEY não configurada para LLM_PROVIDER=gemini.")

        model = self.settings.llm_model or "gemini-2.5-flash"
        prompt_facts = json.dumps(_extract_prompt_facts(facts), ensure_ascii=False)
        user_msg = f"{SYSTEM_PROMPT}\n\nJSON de fatos determinísticos:\n{prompt_facts}"
        if correction_feedback:
            user_msg += f"\n\nCORREÇÃO OBRIGATÓRIA DA TENTATIVA ANTERIOR:\n{correction_feedback}"

        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
            f"?key={self.settings.gemini_api_key}"
        )
        response = httpx.post(
            url,
            json={
                "contents": [{"parts": [{"text": user_msg}]}],
                "generationConfig": {"temperature": 0.2},
            },
            timeout=30.0,
        )
        response.raise_for_status()
        body = response.json()
        content = body["candidates"][0]["content"]["parts"][0]["text"].strip()
        usage = body.get("usageMetadata", {})
        in_tok = int(usage.get("promptTokenCount", 0))
        out_tok = int(usage.get("candidatesTokenCount", 0))
        paragraphs = [p.strip() for p in content.split("\n\n") if p.strip()]
        return LLMCallResult(
            paragraphs=paragraphs,
            text=" ".join(paragraphs),
            input_tokens=in_tok,
            output_tokens=out_tok,
            estimated_cost_usd=_estimate_cost(self.settings, in_tok, out_tok),
            provider="gemini",
            model=model,
        )


def create_provider(settings: Settings) -> NarrativeProvider:
    if settings.llm_provider == "openai":
        return OpenAIProvider(settings)
    if settings.llm_provider == "gemini":
        return GeminiProvider(settings)
    return DeterministicProvider()
