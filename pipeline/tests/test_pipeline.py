"""Testes unitários e de integração do pipeline determinístico (Python + DuckDB + Parquet)."""

from __future__ import annotations

import json
from pathlib import Path

import duckdb

from pipeline.config import FRONTEND_FACTS_PATH, MIN_STATISTICAL_CELL
from pipeline.export_facts import export_facts
from pipeline.ingest.caged_pdet import ingest_caged_pdet
from pipeline.ingest.cnpj_rfb import ingest_cnpj_rfb
from pipeline.warehouse import build_warehouse


def test_sql_statistical_disclosure_and_deterministic_facts(tmp_path: Path) -> None:
    """Garante que DuckDB SQL calcula indicadores corretamente e suprime células < 5."""
    wh_dir = tmp_path / "warehouse"
    wh_dir.mkdir(parents=True, exist_ok=True)
    db_path = wh_dir / "test.duckdb"
    out_json = tmp_path / "facts.json"
    manifest_json = tmp_path / "manifest.json"

    municipios = [
        {
            "ibge_code": "2504009",
            "city": "Campina Grande",
            "state": "PB",
            "state_name": "Paraíba",
            "population": 400000,
            "population_year": "2026",
            "census_2022_population": 419379,
            "gdp_thousands": 12908743,
            "gdp_year": "2023",
        },
        {
            "ibge_code": "2503100",
            "city": "Cabaceiras",
            "state": "PB",
            "state_name": "Paraíba",
            "population": 5000,
            "population_year": "2026",
            "census_2022_population": 5335,
            "gdp_thousands": 100000,
            "gdp_year": "2023",
        },
    ]

    cempre = [
        # Campina Grande (acima do limite >= 5)
        {
            "ibge_code": "2504009",
            "cnae_code": "4721-1",
            "cnae_label": "CNAE 4721-1",
            "cnae_official_name": "Padarias",
            "sector": "Padarias",
            "year": 2023,
            "local_units": 100,
            "salaried_jobs": 250,
            "payroll_thousands": 6500,
            "ibge_suppressed": False,
        },
        {
            "ibge_code": "2504009",
            "cnae_code": "4721-1",
            "cnae_label": "CNAE 4721-1",
            "cnae_official_name": "Padarias",
            "sector": "Padarias",
            "year": 2024,
            "local_units": 120,
            "salaried_jobs": 300,
            "payroll_thousands": 7800,
            "ibge_suppressed": False,
        },
        # Cabaceiras (abaixo do limite < 5 -> DEVE ser suprimido no SQL!)
        {
            "ibge_code": "2503100",
            "cnae_code": "4721-1",
            "cnae_label": "CNAE 4721-1",
            "cnae_official_name": "Padarias",
            "sector": "Padarias",
            "year": 2023,
            "local_units": 2,
            "salaried_jobs": 4,
            "payroll_thousands": 80,
            "ibge_suppressed": False,
        },
        {
            "ibge_code": "2503100",
            "cnae_code": "4721-1",
            "cnae_label": "CNAE 4721-1",
            "cnae_official_name": "Padarias",
            "sector": "Padarias",
            "year": 2024,
            "local_units": 3,
            "salaried_jobs": 6,
            "payroll_thousands": 130,
            "ibge_suppressed": False,
        },
    ]

    con = duckdb.connect()
    mun_json = tmp_path / "mun.json"
    cempre_json = tmp_path / "cempre.json"
    mun_json.write_text(json.dumps(municipios), encoding="utf-8")
    cempre_json.write_text(json.dumps(cempre), encoding="utf-8")

    con.execute(
        f"COPY (SELECT * FROM read_json_auto('{mun_json.as_posix()}')) "
        f"TO '{(wh_dir / 'ibge_municipios.parquet').as_posix()}' (FORMAT PARQUET)"
    )
    con.execute(
        f"COPY (SELECT * FROM read_json_auto('{cempre_json.as_posix()}')) "
        f"TO '{(wh_dir / 'ibge_cempre.parquet').as_posix()}' (FORMAT PARQUET)"
    )
    con.close()

    wh_result = build_warehouse(db_path=db_path, warehouse_dir=wh_dir)
    assert wh_result["total_reports"] == 2
    assert wh_result["suppressed_reports"] == 1

    export_facts(db_path=db_path, output_path=out_json, manifest_path=manifest_json)
    exported = json.loads(out_json.read_text(encoding="utf-8"))
    by_city = {r["citySlug"]: r for r in exported["reports"]}

    cg = by_city["campina-grande"]
    assert cg["suppressed"] is False
    assert cg["establishments"] == 120
    assert cg["balanceYoY"] == 20
    assert cg["perThousand"] == 0.3
    assert cg["formalJobs"] == 300
    assert cg["jobsBalanceYoY"] == 50
    assert cg["averageSalary"] == 2000  # 7800 * 1000 / (300 * 13) = 2000
    assert len(cg["annualSeries"]) == 2

    cab = by_city["cabaceiras"]
    assert cab["suppressed"] is True
    assert cab["establishments"] is None
    assert cab["formalJobs"] is None
    assert cab["averageSalary"] is None
    assert cab["annualSeries"] == []
    # Benchmark estadual deve usar apenas cidades não suprimidas (Campina Grande = 0.3)
    assert cab["stateAvgPerThousand"] == 0.3


def test_cnpj_rfb_connector_drops_pii_and_aggregates(tmp_path: Path) -> None:
    """Conector RFB deve agregar aberturas/baixas e nunca exportar nome de sócio ou CNPJ."""
    raw_dir = tmp_path / "cnpj"
    raw_dir.mkdir()
    sample_csv = raw_dir / "estab_sample.csv"
    sample_csv.write_text(
        "ibge_code;cnae_fiscal;situacao_cadastral;data_inicio_atividade;data_situacao_cadastral;nome_socio\n"
        "2504009;4721102;02;20250115;20250115;Fulano Privado\n"
        "2504009;4721102;02;20200110;20200110;Beltrano Privado\n"
        "2504009;4721102;08;20180501;20250310;Ciclano Privado\n",
        encoding="utf-8",
    )

    out_parquet = tmp_path / "rfb_agg.parquet"
    meta = ingest_cnpj_rfb(
        input_dir=raw_dir,
        output_parquet=out_parquet,
        reference_date="2025-10-31",
        cutoff_start_yyyymmdd=20241101,
    )
    assert meta["status"] == "loaded"
    assert meta["rows"] == 1

    con = duckdb.connect()
    cols = [d[0] for d in con.execute(f"SELECT * FROM read_parquet('{out_parquet.as_posix()}') LIMIT 0").description]
    assert "nome_socio" not in cols
    row = con.execute(f"SELECT ibge_code, cnae_code, active_cnpjs, openings_12m, closings_12m FROM read_parquet('{out_parquet.as_posix()}')").fetchone()
    con.close()

    assert row == ("2504009", "4721-1", 2, 1, 1)


def test_caged_pdet_connector_aggregates_monthly_net_jobs(tmp_path: Path) -> None:
    """Conector PDET deve agregar saldo mensal de empregos por município × CNAE."""
    raw_dir = tmp_path / "caged"
    raw_dir.mkdir()
    sample_txt = raw_dir / "CAGEDMOV202510.txt"
    sample_txt.write_text(
        "competenciamov;municipio;subclasse;saldomovimentacao;salario\n"
        "202510;250400;4721102;1;1800,50\n"
        "202510;250400;4721102;1;2000,50\n"
        "202510;250400;4721102;-1;1900,00\n",
        encoding="utf-8",
    )

    out_parquet = tmp_path / "caged_monthly.parquet"
    meta = ingest_caged_pdet(
        input_dir=raw_dir,
        output_parquet=out_parquet,
        reference_date="2025-10-31",
    )
    assert meta["status"] == "loaded"
    assert meta["rows"] == 1

    con = duckdb.connect()
    row = con.execute(
        f"SELECT ibge_code_6, cnae_code, competenciamov, net_jobs, admissions, layoffs FROM read_parquet('{out_parquet.as_posix()}')"
    ).fetchone()
    con.close()

    assert row == ("250400", "4721-1", "202510", 1, 2, 1)


def test_generated_frontend_facts_file_integrity() -> None:
    """Valida que src/data/facts.generated.json existe e cumpre o contrato oficial."""
    assert FRONTEND_FACTS_PATH.exists()
    data = json.loads(FRONTEND_FACTS_PATH.read_text(encoding="utf-8"))
    assert data["pipelineMeta"]["totalReports"] == 120
    assert data["pipelineMeta"]["minStatisticalCell"] == MIN_STATISTICAL_CELL
    for rep in data["reports"]:
        if rep["suppressed"]:
            assert rep["establishments"] is None
            assert rep["annualSeries"] == []
        else:
            assert rep["establishments"] >= MIN_STATISTICAL_CELL
