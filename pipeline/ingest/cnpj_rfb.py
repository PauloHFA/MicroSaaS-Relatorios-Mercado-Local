"""Conector de ingestão para CNPJ Aberto (Receita Federal).

Lê arquivos CSV de Estabelecimentos (separador ';', sem cabeçalho no layout oficial RFB ou
CSV normalizado com cabeçalho) e grava Parquet agregado por município × CNAE,
descartando integralmente dados pessoais de sócios (conformidade LGPD).
"""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import duckdb

from pipeline.config import RAW_DIR, WAREHOUSE_DIR

RFB_CNPJ_PORTAL = "https://arquivos.receitafederal.gov.br/dados/cnpj/dados_abertos_cnpj/"

# Colunas oficiais necessárias do arquivo Estabelecimentos (sem CNPJ individual ou dados de sócios no output)
ALLOWED_AGGREGATED_COLUMNS = (
    "ibge_code",
    "cnae_code",
    "active_cnpjs",
    "openings_12m",
    "closings_12m",
    "reference_date",
)


def ingest_cnpj_rfb(
    input_dir: Path | None = None,
    output_parquet: Path | None = None,
    reference_date: str | None = None,
    cutoff_start_yyyymmdd: int = 20241101,
) -> dict[str, Any]:
    """Agrega arquivos CSV locais de Estabelecimentos da RFB em Parquet (zero PII)."""
    src_dir = input_dir or (RAW_DIR / "cnpj")
    out_path = output_parquet or (WAREHOUSE_DIR / "rfb_cnpj_agg.parquet")
    out_path.parent.mkdir(parents=True, exist_ok=True)

    csv_files = sorted(src_dir.glob("*.csv")) if src_dir.exists() else []
    if not csv_files:
        return {
            "source": "CNPJ Aberto — Receita Federal",
            "status": "not_loaded",
            "portal_url": RFB_CNPJ_PORTAL,
            "expected_dir": str(src_dir),
            "rows": 0,
        }

    ref_date = reference_date or datetime.now(tz=timezone.utc).strftime("%Y-%m-%d")
    glob_pattern = (src_dir / "*.csv").as_posix()

    con = duckdb.connect()
    # Espera CSV normalizado com separador ';' e colunas:
    # ibge_code;cnae_fiscal;situacao_cadastral;data_inicio_atividade;data_situacao_cadastral
    # situacao_cadastral: '02' = Ativa, '08' = Baixada (padrão oficial RFB)
    query = f"""
        WITH raw_estab AS (
            SELECT
                CAST(ibge_code AS VARCHAR) AS ibge_code,
                SUBSTR(REPLACE(CAST(cnae_fiscal AS VARCHAR), '-', ''), 1, 4) || '-' ||
                SUBSTR(REPLACE(CAST(cnae_fiscal AS VARCHAR), '-', ''), 5, 1) AS cnae_code,
                LPAD(CAST(situacao_cadastral AS VARCHAR), 2, '0') AS situacao,
                TRY_CAST(data_inicio_atividade AS INTEGER) AS dt_inicio,
                TRY_CAST(data_situacao_cadastral AS INTEGER) AS dt_situacao
            FROM read_csv_auto('{glob_pattern}', delim=';', header=true, all_varchar=true)
        )
        SELECT
            ibge_code,
            cnae_code,
            COUNT(*) FILTER (WHERE situacao = '02') AS active_cnpjs,
            COUNT(*) FILTER (WHERE dt_inicio >= {int(cutoff_start_yyyymmdd)}) AS openings_12m,
            COUNT(*) FILTER (WHERE situacao = '08' AND dt_situacao >= {int(cutoff_start_yyyymmdd)}) AS closings_12m,
            '{ref_date}' AS reference_date
        FROM raw_estab
        WHERE ibge_code IS NOT NULL AND cnae_code IS NOT NULL
        GROUP BY ibge_code, cnae_code
    """
    con.execute(f"COPY ({query}) TO '{out_path.as_posix()}' (FORMAT PARQUET)")
    row_count = con.execute(f"SELECT COUNT(*) FROM read_parquet('{out_path.as_posix()}')").fetchone()[0]
    con.close()

    return {
        "source": "CNPJ Aberto — Receita Federal",
        "status": "loaded",
        "portal_url": RFB_CNPJ_PORTAL,
        "files_processed": len(csv_files),
        "rows": int(row_count),
        "reference_date": ref_date,
        "output_parquet": str(out_path),
    }
