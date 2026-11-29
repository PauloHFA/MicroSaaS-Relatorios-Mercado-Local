"""Exportador determinístico do DuckDB para src/data/facts.generated.json."""

from __future__ import annotations

from datetime import datetime, timezone
import json
from pathlib import Path
from typing import Any

import duckdb

from pipeline.config import (
    DB_PATH,
    FRONTEND_FACTS_PATH,
    MANIFEST_PATH,
    MIN_STATISTICAL_CELL,
    slugify,
)

MONTHS_PT = [
    "janeiro",
    "fevereiro",
    "março",
    "abril",
    "maio",
    "junho",
    "julho",
    "agosto",
    "setembro",
    "outubro",
    "novembro",
    "dezembro",
]


def _format_pt_date(dt: datetime) -> str:
    return f"{dt.day} de {MONTHS_PT[dt.month - 1]} de {dt.year}"


def export_facts(
    db_path: Path = DB_PATH,
    output_path: Path = FRONTEND_FACTS_PATH,
    manifest_path: Path = MANIFEST_PATH,
    ibge_meta: dict[str, Any] | None = None,
    rfb_meta: dict[str, Any] | None = None,
    caged_meta: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Lê as views SQL do DuckDB e grava JSON estruturado pronto para o frontend React."""
    con = duckdb.connect(str(db_path), read_only=True)

    fact_rows = con.execute("SELECT * FROM v_latest_and_prev").fetchall()
    fact_cols = [desc[0] for desc in con.description]

    series_rows = con.execute("SELECT * FROM v_annual_series").fetchall()
    series_cols = [desc[0] for desc in con.description]
    con.close()

    series_by_key: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for row in series_rows:
        rec = dict(zip(series_cols, row))
        key = (rec["ibge_code"], rec["cnae_code"])
        series_by_key.setdefault(key, []).append(
            {
                "ano": str(rec["ano"]),
                "unidades": int(rec["unidades"]),
                "empregos": int(rec["empregos"]),
                "salarioMedio": int(rec["salario_medio"]),
            }
        )

    now = datetime.now(tz=timezone.utc)
    updated_label = _format_pt_date(now)

    reports: list[dict[str, Any]] = []
    for row in fact_rows:
        rec = dict(zip(fact_cols, row))
        city_slug = slugify(rec["city"])
        sector_slug = slugify(rec["sector"])
        key = (rec["ibge_code"], rec["cnae_code"])
        latest_year = int(rec["latest_year"])
        prev_year = int(rec["prev_year"])
        pop_year = str(rec["population_year"])
        gdp_year = str(rec["gdp_year"])

        sources = [
            {
                "name": "IBGE — Cadastro Central de Empresas (CEMPRE, Tabela 9528)",
                "referenceDate": f"Série anual 2022–{latest_year}",
                "scope": "Unidades locais ativas, pessoal ocupado assalariado e massa salarial anual por classe CNAE 2.0 (salário médio = massa salarial / assalariados / 13)",
                "attribution": "IBGE / SIDRA",
                "official": True,
            },
            {
                "name": "IBGE — Estimativas Populacionais (Tabela 6579) e Censo 2022 (Tabela 4714)",
                "referenceDate": f"Estimativa {pop_year} / Censo 2022",
                "scope": "População residente municipal para cálculo da densidade por mil habitantes",
                "attribution": "IBGE / SIDRA",
                "official": True,
            },
            {
                "name": "IBGE — Produto Interno Bruto dos Municípios (Tabela 5938)",
                "referenceDate": f"Ano-base {gdp_year}",
                "scope": "PIB municipal a preços correntes (R$ mil) para contextualização do porte econômico local",
                "attribution": "IBGE / SIDRA",
                "official": True,
            },
        ]

        reports.append(
            {
                "id": f"{city_slug}-{sector_slug}",
                "ibgeCode": rec["ibge_code"],
                "citySlug": city_slug,
                "sectorSlug": sector_slug,
                "city": rec["city"],
                "state": rec["state"],
                "stateName": rec["state_name"],
                "sector": rec["sector"],
                "cnae": rec["cnae_label"],
                "cnaeOfficialName": rec["cnae_official_name"],
                "sample": False,
                "dataOrigin": "official-ibge",
                "suppressed": bool(rec["is_suppressed"]),
                "latestYear": latest_year,
                "previousYear": prev_year,
                "population": int(rec["population"]),
                "populationYear": pop_year,
                "census2022Population": int(rec["census_2022_population"]),
                "municipalGdpThousands": int(rec["gdp_thousands"]),
                "gdpYear": gdp_year,
                "establishments": None if rec["establishments"] is None else int(rec["establishments"]),
                "previousEstablishments": (
                    None if rec["previous_establishments"] is None else int(rec["previous_establishments"])
                ),
                "balanceYoY": None if rec["balance_yoy"] is None else int(rec["balance_yoy"]),
                "perThousand": None if rec["per_thousand"] is None else float(rec["per_thousand"]),
                "formalJobs": None if rec["formal_jobs"] is None else int(rec["formal_jobs"]),
                "jobsBalanceYoY": None if rec["jobs_balance_yoy"] is None else int(rec["jobs_balance_yoy"]),
                "averageSalary": None if rec["average_salary"] is None else int(rec["average_salary"]),
                "stateAvgPerThousand": float(rec["state_avg_per_thousand"]),
                "stateAvgSalary": int(rec["state_avg_salary"]),
                "annualSeries": [] if rec["is_suppressed"] else series_by_key.get(key, []),
                "updatedAt": updated_label,
                "sources": sources,
            }
        )

    payload = {
        "pipelineMeta": {
            "generatedAt": now.isoformat(),
            "engine": "Python + DuckDB + Parquet",
            "mode": "official-ibge-sidra",
            "minStatisticalCell": MIN_STATISTICAL_CELL,
            "totalReports": len(reports),
            "suppressedReports": sum(1 for r in reports if r["suppressed"]),
            "municipalitiesCount": len({r["ibgeCode"] for r in reports}),
            "sectorsCount": len({r["cnae"] for r in reports}),
        },
        "reports": reports,
    }

    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    manifest = {
        "generatedAt": now.isoformat(),
        "frontendOutput": str(output_path.name),
        "totalReports": len(reports),
        "suppressedReports": payload["pipelineMeta"]["suppressedReports"],
        "sources": {
            "ibge": ibge_meta or {"status": "loaded"},
            "cnpj_rfb": rfb_meta or {"status": "not_loaded"},
            "caged_pdet": caged_meta or {"status": "not_loaded"},
        },
    }
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    return payload["pipelineMeta"]
