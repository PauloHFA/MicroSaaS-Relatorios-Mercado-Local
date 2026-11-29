"""Verificador determinístico de números e coerência semântica (Fase 3).

Implementa as etapas 5 e 6 do plano do produto:
- Extrai todos os números do texto gerado e confere cada um contra o JSON determinístico de fatos.
- Executa passada de qualidade semântica (coerência direcional, sigilo < 5, prudência interpretativa).
- Gera instruções objetivas de correção caso alguma regra falhe.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
import hashlib
import json
import re
from typing import Any

MIN_STATISTICAL_CELL = 5
NUMBER_PATTERN = re.compile(r"\d[\d.,]*")


@dataclass
class VerifiedNumberCheck:
    raw: str
    normalized: float
    matchedField: str | None
    valid: bool


@dataclass
class SemanticCheck:
    rule: str
    passed: bool
    message: str


@dataclass
class VerificationResult:
    status: str  # "approved" | "blocked"
    suppressed: bool
    invalidNumbers: list[str]
    verifiedNumbers: list[VerifiedNumberCheck]
    semanticChecks: list[SemanticCheck]
    correctionFeedback: str | None

    def to_dict(self) -> dict[str, Any]:
        return {
            "status": self.status,
            "suppressed": self.suppressed,
            "invalidNumbers": self.invalidNumbers,
            "verifiedNumbers": [asdict(item) for item in self.verifiedNumbers],
            "semanticChecks": [asdict(item) for item in self.semanticChecks],
            "correctionFeedback": self.correctionFeedback,
        }


def compute_facts_hash(facts: dict[str, Any]) -> str:
    """Hash estável dos indicadores quantitativos — usado para cache e regeneração incremental."""
    relevant = {
        "id": facts.get("id"),
        "latestYear": facts.get("latestYear"),
        "previousYear": facts.get("previousYear"),
        "population": facts.get("population"),
        "populationYear": facts.get("populationYear"),
        "suppressed": facts.get("suppressed"),
        "establishments": facts.get("establishments"),
        "previousEstablishments": facts.get("previousEstablishments"),
        "balanceYoY": facts.get("balanceYoY"),
        "perThousand": facts.get("perThousand"),
        "formalJobs": facts.get("formalJobs"),
        "jobsBalanceYoY": facts.get("jobsBalanceYoY"),
        "averageSalary": facts.get("averageSalary"),
        "stateAvgPerThousand": facts.get("stateAvgPerThousand"),
        "stateAvgSalary": facts.get("stateAvgSalary"),
    }
    canonical = json.dumps(relevant, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:16]


def parse_localized_number(raw: str) -> float | None:
    cleaned = raw.strip().rstrip(".,").replace(".", "").replace(",", ".")
    try:
        return float(cleaned)
    except ValueError:
        return None


def is_suppressed(facts: dict[str, Any]) -> bool:
    est = facts.get("establishments")
    return bool(facts.get("suppressed")) or est is None or est < MIN_STATISTICAL_CELL


def build_fact_map(facts: dict[str, Any], suppressed: bool) -> dict[str, float]:
    base: dict[str, float] = {
        "Ano-base mais recente (CEMPRE)": float(facts["latestYear"]),
        "Ano anterior de comparação": float(facts["previousYear"]),
        "População estimada (IBGE)": float(facts["population"]),
        "Ano da estimativa populacional": float(facts["populationYear"]),
        "Densidade média estadual (/mil hab.)": float(facts["stateAvgPerThousand"]),
        "Salário médio estadual do setor (R$)": float(facts["stateAvgSalary"]),
    }
    if suppressed:
        base["Limite de sigilo estatístico"] = float(MIN_STATISTICAL_CELL)
        return base

    base.update(
        {
            "Unidades locais ativas": float(facts["establishments"] or 0),
            "Unidades locais no ano anterior": float(facts["previousEstablishments"] or 0),
            "Variação anual de unidades locais": float(abs(facts["balanceYoY"] or 0)),
            "Densidade por mil habitantes": float(facts["perThousand"] or 0),
            "Empregos assalariados (CEMPRE)": float(facts["formalJobs"] or 0),
            "Variação anual de empregos assalariados": float(abs(facts["jobsBalanceYoY"] or 0)),
            "Salário médio mensal estimado (R$)": float(facts["averageSalary"] or 0),
        }
    )
    return base


def verify_narrative(text: str, facts: dict[str, Any]) -> VerificationResult:
    suppressed = is_suppressed(facts)
    fact_map = build_fact_map(facts, suppressed)
    fact_entries = list(fact_map.items())

    verified_numbers: list[VerifiedNumberCheck] = []
    for match in NUMBER_PATTERN.finditer(text):
        raw = match.group(0).rstrip(".,")
        normalized = parse_localized_number(raw)
        matched_field: str | None = None
        if normalized is not None:
            for field_name, expected in fact_entries:
                if abs(expected - normalized) < 1e-6:
                    matched_field = field_name
                    break
        verified_numbers.append(
            VerifiedNumberCheck(
                raw=raw,
                normalized=normalized if normalized is not None else float("nan"),
                matchedField=matched_field,
                valid=matched_field is not None,
            )
        )

    invalid_numbers = list(dict.fromkeys(item.raw for item in verified_numbers if not item.valid))
    lower = text.lower()
    semantic_checks: list[SemanticCheck] = []

    # 1. Sigilo estatístico
    if suppressed:
        leaks_small = any(
            0 < item.normalized < MIN_STATISTICAL_CELL and not item.valid
            for item in verified_numbers
        )
        semantic_checks.append(
            SemanticCheck(
                rule="Sigilo estatístico (< 5 estabelecimentos)",
                passed=not leaks_small,
                message=(
                    f"Célula abaixo de {MIN_STATISTICAL_CELL} estabelecimentos protegida corretamente."
                    if not leaks_small
                    else "Contagem sensível abaixo do limite de sigilo vazou na narrativa."
                ),
            )
        )
    else:
        semantic_checks.append(
            SemanticCheck(
                rule="Sigilo estatístico (>= 5 estabelecimentos)",
                passed=True,
                message=f"Célula agregada acima do limite mínimo de {MIN_STATISTICAL_CELL} estabelecimentos.",
            )
        )

    # 2. Coerência direcional (Unidades locais)
    balance_yoy = facts.get("balanceYoY")
    if not suppressed and balance_yoy is not None:
        units_ok = (
            (balance_yoy < 0 and not re.search(r"(saldo líquido positivo|expansão líquida|crescimento líquido)", lower))
            or (balance_yoy > 0 and not re.search(r"(saldo líquido negativo|retração líquida|redução líquida de unidades)", lower))
            or balance_yoy == 0
        )
        semantic_checks.append(
            SemanticCheck(
                rule="Coerência direcional (Unidades locais)",
                passed=bool(units_ok),
                message=(
                    "Tendência descrita para unidades locais corresponde ao saldo anual calculado."
                    if units_ok
                    else f"Narrativa contradiz o sinal de balanceYoY ({balance_yoy})."
                ),
            )
        )

    # 3. Coerência direcional (Empregos assalariados)
    jobs_yoy = facts.get("jobsBalanceYoY")
    if not suppressed and jobs_yoy is not None:
        jobs_ok = (
            (jobs_yoy < 0 and not re.search(r"(ganho líquido de|expansão de empregos|aumento líquido de)", lower))
            or (jobs_yoy > 0 and not re.search(r"(queda líquida de|redução líquida de)", lower))
            or jobs_yoy == 0
        )
        semantic_checks.append(
            SemanticCheck(
                rule="Coerência direcional (Empregos formais)",
                passed=bool(jobs_ok),
                message=(
                    "Leitura de emprego assalariado está coerente com a variação anual oficial."
                    if jobs_ok
                    else f"Narrativa contradiz o sinal de jobsBalanceYoY ({jobs_yoy})."
                ),
            )
        )

    # 4. Prudência interpretativa e aviso de responsabilidade
    avoids_overclaim = not bool(
        re.search(r"\b(mercado saturado|recomendação de investimento|garantia de retorno)\b", lower)
    )
    semantic_checks.append(
        SemanticCheck(
            rule="Prudência interpretativa",
            passed=avoids_overclaim,
            message=(
                "Sem afirmações categóricas de saturação ou consultoria de investimento."
                if avoids_overclaim
                else "Texto contém afirmação proibida ('mercado saturado' ou recomendação de investimento)."
            ),
        )
    )

    failed_semantic = [check for check in semantic_checks if not check.passed]
    approved = len(invalid_numbers) == 0 and len(failed_semantic) == 0

    feedback_parts: list[str] = []
    if invalid_numbers:
        feedback_parts.append(
            f"Remova ou substitua os números que não existem no JSON de fatos: {', '.join(invalid_numbers)}."
        )
    for check in failed_semantic:
        feedback_parts.append(f"Corrija a regra '{check.rule}': {check.message}")

    return VerificationResult(
        status="approved" if approved else "blocked",
        suppressed=suppressed,
        invalidNumbers=invalid_numbers,
        verifiedNumbers=verified_numbers,
        semanticChecks=semantic_checks,
        correctionFeedback=" ".join(feedback_parts) if feedback_parts else None,
    )
