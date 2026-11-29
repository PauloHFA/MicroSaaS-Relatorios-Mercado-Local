"""Orquestrador CLI do pipeline de dados reais (Fase 2).

Uso:
    python -m pipeline.run_pipeline
    python -m pipeline.run_pipeline --skip-download
"""

from __future__ import annotations

import argparse
import json

from pipeline.export_facts import export_facts
from pipeline.ingest.caged_pdet import ingest_caged_pdet
from pipeline.ingest.cnpj_rfb import ingest_cnpj_rfb
from pipeline.ingest.ibge import ingest_ibge
from pipeline.warehouse import build_warehouse


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Executa o pipeline determinístico de dados oficiais (IBGE + RFB + PDET -> DuckDB -> JSON)."
    )
    parser.add_argument(
        "--skip-download",
        action="store_true",
        help="Reutiliza arquivos JSON já baixados em pipeline/data/raw/ibge/ sem consultar a API SIDRA.",
    )
    args = parser.parse_args()

    print("[1/4] Ingerindo bases oficiais do IBGE (SIDRA: População, PIB e CEMPRE 9528)...")
    ibge_meta = ingest_ibge(skip_download=args.skip_download)
    print(
        f"      -> {ibge_meta['municipios_count']} municípios, {ibge_meta['cempre_rows']} registros CEMPRE gravados em Parquet."
    )

    print("[2/4] Verificando arquivos locais de CNPJ Aberto (RFB) e Novo CAGED (PDET)...")
    rfb_meta = ingest_cnpj_rfb()
    caged_meta = ingest_caged_pdet()
    print(f"      -> CNPJ RFB: {rfb_meta['status']} | Novo CAGED PDET: {caged_meta['status']}")

    print("[3/4] Atualizando warehouse DuckDB e executando SQL determinístico (com sigilo < 5)...")
    wh_meta = build_warehouse(load_metadata=[ibge_meta, rfb_meta, caged_meta])
    print(
        f"      -> {wh_meta['total_reports']} relatórios calculados ({wh_meta['suppressed_reports']} suprimidos por sigilo estatístico)."
    )

    print("[4/4] Exportando src/data/facts.generated.json...")
    export_meta = export_facts(ibge_meta=ibge_meta, rfb_meta=rfb_meta, caged_meta=caged_meta)
    print("Pipeline concluído com sucesso:")
    print(json.dumps(export_meta, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
