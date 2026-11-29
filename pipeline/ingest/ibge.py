"""Ingestão oficial da API SIDRA/IBGE (População, Censo 2022, PIB Municipal e CEMPRE 9528)."""

from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
from typing import Any

import duckdb
import requests

from pipeline.config import (
    CEMPRE_YEARS,
    PILOT_MUNICIPALITIES,
    PILOT_SECTORS,
    RAW_DIR,
    WAREHOUSE_DIR,
)

SIDRA_BASE = "https://apisidra.ibge.gov.br/values"


def _parse_int(value: str | None) -> int | None:
    if value is None:
        return None
    cleaned = value.strip()
    if cleaned in {"", "-", "...", "X", ".."}:
        return None
    try:
        return int(round(float(cleaned.replace(",", "."))))
    except ValueError:
        return None


def _fetch_json(url: str, cache_path: Path, skip_download: bool = False) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    if skip_download and cache_path.exists():
        raw_bytes = cache_path.read_bytes()
        data = json.loads(raw_bytes.decode("utf-8"))
        return data, {
            "url": url,
            "cache_file": str(cache_path.name),
            "sha256": hashlib.sha256(raw_bytes).hexdigest(),
            "loaded_at": datetime.fromtimestamp(cache_path.stat().st_mtime, tz=timezone.utc).isoformat(),
            "from_cache": True,
        }

    response = requests.get(url, timeout=30)
    response.raise_for_status()
    raw_bytes = response.content
    cache_path.write_bytes(raw_bytes)
    data = response.json()
    return data, {
        "url": url,
        "cache_file": str(cache_path.name),
        "sha256": hashlib.sha256(raw_bytes).hexdigest(),
        "loaded_at": datetime.now(tz=timezone.utc).isoformat(),
        "from_cache": False,
    }


def ingest_ibge(skip_download: bool = False) -> dict[str, Any]:
    """Baixa séries oficiais do IBGE SIDRA e persiste tabelas normalizadas em Parquet."""
    ibge_raw_dir = RAW_DIR / "ibge"
    WAREHOUSE_DIR.mkdir(parents=True, exist_ok=True)

    mun_codes = ",".join(m["ibge_code"] for m in PILOT_MUNICIPALITIES)
    cnae_codes = ",".join(s["sidra_c12762"] for s in PILOT_SECTORS)
    years = ",".join(CEMPRE_YEARS)

    endpoints = {
        "populacao_estimativa": f"{SIDRA_BASE}/t/6579/n6/{mun_codes}/v/9324/p/last%201",
        "populacao_censo2022": f"{SIDRA_BASE}/t/4714/n6/{mun_codes}/v/93/p/last%201",
        "pib_municipal": f"{SIDRA_BASE}/t/5938/n6/{mun_codes}/v/37/p/last%201",
        "cempre_9528": f"{SIDRA_BASE}/t/9528/n6/{mun_codes}/v/706,708,662/p/{years}/c12762/{cnae_codes}",
    }

    loads_meta: dict[str, Any] = {}
    payloads: dict[str, list[dict[str, Any]]] = {}

    for key, url in endpoints.items():
        data, meta = _fetch_json(url, ibge_raw_dir / f"{key}.json", skip_download=skip_download)
        payloads[key] = data[1:]  # primeira linha no SIDRA é o cabeçalho descritivo
        loads_meta[key] = meta

    # 1. Tabela de municípios (População estimada + Censo 2022 + PIB municipal em R$ mil)
    pop_est_map = {
        row["D1C"]: {"value": _parse_int(row["V"]), "year": row["D3N"]}
        for row in payloads["populacao_estimativa"]
    }
    pop_censo_map = {
        row["D1C"]: {"value": _parse_int(row["V"]), "year": row["D3N"]}
        for row in payloads["populacao_censo2022"]
    }
    pib_map = {
        row["D1C"]: {"value": _parse_int(row["V"]), "year": row["D3N"]}
        for row in payloads["pib_municipal"]
    }

    municipality_rows = []
    for mun in PILOT_MUNICIPALITIES:
        code = mun["ibge_code"]
        est = pop_est_map.get(code, {})
        censo = pop_censo_map.get(code, {})
        pib = pib_map.get(code, {})
        municipality_rows.append(
            {
                "ibge_code": code,
                "city": mun["name"],
                "state": mun["state"],
                "state_name": mun["state_name"],
                "population": est.get("value") or censo.get("value") or 0,
                "population_year": str(est.get("year") or censo.get("year") or ""),
                "census_2022_population": censo.get("value") or 0,
                "gdp_thousands": pib.get("value") or 0,
                "gdp_year": str(pib.get("year") or ""),
            }
        )

    # 2. Tabela CEMPRE 9528 (município × classe CNAE × ano)
    sector_by_sidra = {s["sidra_c12762"]: s for s in PILOT_SECTORS}
    cempre_index: dict[tuple[str, str, int], dict[str, Any]] = {}

    for row in payloads["cempre_9528"]:
        ibge_code = row["D1C"]
        var_code = row["D2C"]
        year = int(row["D3N"])
        sidra_cnae = row["D4C"]
        sector = sector_by_sidra.get(sidra_cnae)
        if not sector:
            continue

        key = (ibge_code, sector["cnae_code"], year)
        entry = cempre_index.setdefault(
            key,
            {
                "ibge_code": ibge_code,
                "cnae_code": sector["cnae_code"],
                "cnae_label": sector["cnae_label"],
                "cnae_official_name": sector["cnae_official_name"],
                "sector": sector["name"],
                "year": year,
                "local_units": None,
                "salaried_jobs": None,
                "payroll_thousands": None,
                "ibge_suppressed": False,
            },
        )

        raw_val = (row.get("V") or "").strip()
        if raw_val == "X":
            entry["ibge_suppressed"] = True
        parsed = _parse_int(raw_val)

        if var_code == "706":
            entry["local_units"] = parsed if parsed is not None else 0
        elif var_code == "708":
            entry["salaried_jobs"] = parsed if parsed is not None else 0
        elif var_code == "662":
            entry["payroll_thousands"] = parsed if parsed is not None else 0

    cempre_rows = sorted(cempre_index.values(), key=lambda r: (r["ibge_code"], r["cnae_code"], r["year"]))

    # Escreve Parquets diretamente via DuckDB
    con = duckdb.connect()
    mun_parquet = WAREHOUSE_DIR / "ibge_municipios.parquet"
    cempre_parquet = WAREHOUSE_DIR / "ibge_cempre.parquet"

    tmp_mun_json = ibge_raw_dir / "_norm_municipios.json"
    tmp_cempre_json = ibge_raw_dir / "_norm_cempre.json"
    tmp_mun_json.write_text(json.dumps(municipality_rows, ensure_ascii=False), encoding="utf-8")
    tmp_cempre_json.write_text(json.dumps(cempre_rows, ensure_ascii=False), encoding="utf-8")

    con.execute(
        f"COPY (SELECT * FROM read_json_auto('{tmp_mun_json.as_posix()}')) "
        f"TO '{mun_parquet.as_posix()}' (FORMAT PARQUET)"
    )
    con.execute(
        f"COPY (SELECT * FROM read_json_auto('{tmp_cempre_json.as_posix()}')) "
        f"TO '{cempre_parquet.as_posix()}' (FORMAT PARQUET)"
    )
    con.close()

    return {
        "source": "IBGE SIDRA",
        "municipios_parquet": str(mun_parquet.relative_to(WAREHOUSE_DIR.parent.parent)),
        "cempre_parquet": str(cempre_parquet.relative_to(WAREHOUSE_DIR.parent.parent)),
        "municipios_count": len(municipality_rows),
        "cempre_rows": len(cempre_rows),
        "population_year": municipality_rows[0]["population_year"] if municipality_rows else "",
        "gdp_year": municipality_rows[0]["gdp_year"] if municipality_rows else "",
        "cempre_years": CEMPRE_YEARS,
        "loads": loads_meta,
    }
