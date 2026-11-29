"""Conector de ingestão para microdados do Novo CAGED (Ministério do Trabalho / PDET).

Lê arquivos texto delimitados por ';' (padrão oficial PDET/MTE) contendo movimentações mensais
(competenciamov, municipio, subclasse/cnae, saldomovimentacao, salario) e grava Parquet agregado
por município × classe CNAE × competência mensal, sem qualquer dado identificável de trabalhador.
"""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import duckdb

from pipeline.config import RAW_DIR, WAREHOUSE_DIR

PDET_FTP_INFO = "ftp://ftp.mtps.gov.br/pdet/microdados/NOVO%20CAGED/"


def ingest_caged_pdet(
    input_dir: Path | None = None,
    output_parquet: Path | None = None,
    reference_date: str | None = None,
) -> dict[str, Any]:
    """Agrega arquivos ';' do Novo CAGED em Parquet mensal por município × CNAE."""
    src_dir = input_dir or (RAW_DIR / "caged")
    out_path = output_parquet or (WAREHOUSE_DIR / "pdet_caged_monthly.parquet")
    out_path.parent.mkdir(parents=True, exist_ok=True)

    txt_files = sorted(list(src_dir.glob("*.txt")) + list(src_dir.glob("*.csv"))) if src_dir.exists() else []
    if not txt_files:
        return {
            "source": "Novo CAGED — Ministério do Trabalho (PDET)",
            "status": "not_loaded",
            "ftp_url": PDET_FTP_INFO,
            "expected_dir": str(src_dir),
            "rows": 0,
        }

    ref_date = reference_date or datetime.now(tz=timezone.utc).strftime("%Y-%m-%d")
    file_list_sql = ", ".join(f"'{f.as_posix()}'" for f in txt_files)

    con = duckdb.connect()
    # Layout oficial PDET Novo CAGED: competenciamov (YYYYMM), municipio (6 dígitos IBGE sem dígito verificador),
    # subclasse (7 dígitos CNAE), saldomovimentacao (+1 admissão / -1 desligamento), salario
    query = f"""
        WITH raw_caged AS (
            SELECT
                CAST(competenciamov AS VARCHAR) AS competenciamov,
                SUBSTR(CAST(municipio AS VARCHAR), 1, 6) AS ibge_code_6,
                SUBSTR(LPAD(CAST(subclasse AS VARCHAR), 7, '0'), 1, 4) || '-' ||
                SUBSTR(LPAD(CAST(subclasse AS VARCHAR), 7, '0'), 5, 1) AS cnae_code,
                TRY_CAST(saldomovimentacao AS INTEGER) AS saldo,
                TRY_CAST(REPLACE(CAST(salario AS VARCHAR), ',', '.') AS DOUBLE) AS salario
            FROM read_csv_auto([{file_list_sql}], delim=';', header=true, all_varchar=true)
        )
        SELECT
            ibge_code_6,
            cnae_code,
            competenciamov,
            SUM(COALESCE(saldo, 0)) AS net_jobs,
            COUNT(*) FILTER (WHERE saldo > 0) AS admissions,
            COUNT(*) FILTER (WHERE saldo < 0) AS layoffs,
            ROUND(AVG(salario) FILTER (WHERE salario > 0), 2) AS avg_admission_salary,
            '{ref_date}' AS reference_date
        FROM raw_caged
        WHERE ibge_code_6 IS NOT NULL AND cnae_code IS NOT NULL AND competenciamov IS NOT NULL
        GROUP BY ibge_code_6, cnae_code, competenciamov
        ORDER BY ibge_code_6, cnae_code, competenciamov
    """
    con.execute(f"COPY ({query}) TO '{out_path.as_posix()}' (FORMAT PARQUET)")
    row_count = con.execute(f"SELECT COUNT(*) FROM read_parquet('{out_path.as_posix()}')").fetchone()[0]
    con.close()

    return {
        "source": "Novo CAGED — Ministério do Trabalho (PDET)",
        "status": "loaded",
        "ftp_url": PDET_FTP_INFO,
        "files_processed": len(txt_files),
        "rows": int(row_count),
        "reference_date": ref_date,
        "output_parquet": str(out_path),
    }
