"""Camada de warehouse DuckDB + Parquet com registro de metadados de carga."""

from __future__ import annotations

from datetime import datetime, timezone
import json
from pathlib import Path
from typing import Any

import duckdb

from pipeline.config import DB_PATH, PIPELINE_DIR, WAREHOUSE_DIR

SQL_BUILD_FACTS = PIPELINE_DIR / "sql" / "build_facts.sql"


def build_warehouse(
    db_path: Path = DB_PATH,
    warehouse_dir: Path = WAREHOUSE_DIR,
    load_metadata: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Carrega Parquets no DuckDB, grava auditoria de carga e materializa views determinísticas."""
    db_path.parent.mkdir(parents=True, exist_ok=True)
    mun_parquet = warehouse_dir / "ibge_municipios.parquet"
    cempre_parquet = warehouse_dir / "ibge_cempre.parquet"

    if not mun_parquet.exists() or not cempre_parquet.exists():
        raise FileNotFoundError(
            "Arquivos Parquet do IBGE não encontrados. Execute a ingestão IBGE antes do warehouse."
        )

    con = duckdb.connect(str(db_path))

    # Tabela persistente de auditoria de cargas
    con.execute(
        """
        CREATE TABLE IF NOT EXISTS pipeline_loads (
            source VARCHAR,
            loaded_at VARCHAR,
            status VARCHAR,
            rows_loaded INTEGER,
            details_json VARCHAR
        )
        """
    )

    con.execute(
        f"CREATE OR REPLACE TABLE ibge_municipios AS SELECT * FROM read_parquet('{mun_parquet.as_posix()}')"
    )
    con.execute(
        f"CREATE OR REPLACE TABLE ibge_cempre AS SELECT * FROM read_parquet('{cempre_parquet.as_posix()}')"
    )

    # Tabelas opcionais (CNPJ RFB e Novo CAGED PDET) quando presentes no warehouse
    rfb_parquet = warehouse_dir / "rfb_cnpj_agg.parquet"
    caged_parquet = warehouse_dir / "pdet_caged_monthly.parquet"
    has_rfb = rfb_parquet.exists()
    has_caged = caged_parquet.exists()

    if has_rfb:
        con.execute(
            f"CREATE OR REPLACE TABLE rfb_cnpj_agg AS SELECT * FROM read_parquet('{rfb_parquet.as_posix()}')"
        )
    if has_caged:
        con.execute(
            f"CREATE OR REPLACE TABLE pdet_caged_monthly AS SELECT * FROM read_parquet('{caged_parquet.as_posix()}')"
        )

    # Executa SQL determinístico de fatos + sigilo estatístico
    sql_script = SQL_BUILD_FACTS.read_text(encoding="utf-8")
    con.execute(sql_script)

    now_iso = datetime.now(tz=timezone.utc).isoformat()
    for meta in load_metadata or []:
        con.execute(
            "INSERT INTO pipeline_loads VALUES (?, ?, ?, ?, ?)",
            [
                str(meta.get("source", "unknown")),
                now_iso,
                str(meta.get("status", "loaded")),
                int(meta.get("cempre_rows", meta.get("rows", 0))),
                json.dumps(meta, ensure_ascii=False),
            ],
        )

    total_reports = con.execute("SELECT COUNT(*) FROM v_latest_and_prev").fetchone()[0]
    suppressed_reports = con.execute(
        "SELECT COUNT(*) FROM v_latest_and_prev WHERE is_suppressed"
    ).fetchone()[0]
    con.close()

    return {
        "db_path": str(db_path),
        "total_reports": int(total_reports),
        "suppressed_reports": int(suppressed_reports),
        "has_rfb_cnpj": has_rfb,
        "has_pdet_caged": has_caged,
        "built_at": now_iso,
    }
