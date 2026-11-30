"""Configuração central do pipeline determinístico Mercado Local (Fase 2)."""

from pathlib import Path
import re
import unicodedata

ROOT_DIR = Path(__file__).resolve().parent.parent
PIPELINE_DIR = Path(__file__).resolve().parent
DATA_DIR = PIPELINE_DIR / "data"
RAW_DIR = DATA_DIR / "raw"
WAREHOUSE_DIR = DATA_DIR / "warehouse"
DB_PATH = WAREHOUSE_DIR / "mercado_local.duckdb"
FRONTEND_FACTS_PATH = ROOT_DIR / "src" / "data" / "facts.generated.json"
MANIFEST_PATH = DATA_DIR / "manifest.json"

MIN_STATISTICAL_CELL = 5
STATE_UF = "PB"
STATE_NAME = "Paraíba"

# 12 municípios oficiais em 8 estados (Nordeste + Sudeste + Sul), incluindo pequeno município (< 5 empresas)
PILOT_MUNICIPALITIES = [
    {"ibge_code": "2507507", "name": "João Pessoa", "state": "PB", "state_name": "Paraíba"},
    {"ibge_code": "2504009", "name": "Campina Grande", "state": "PB", "state_name": "Paraíba"},
    {"ibge_code": "2510808", "name": "Patos", "state": "PB", "state_name": "Paraíba"},
    {"ibge_code": "2516201", "name": "Sousa", "state": "PB", "state_name": "Paraíba"},
    {"ibge_code": "2503100", "name": "Cabaceiras", "state": "PB", "state_name": "Paraíba"},
    {"ibge_code": "2611606", "name": "Recife", "state": "PE", "state_name": "Pernambuco"},
    {"ibge_code": "2408102", "name": "Natal", "state": "RN", "state_name": "Rio Grande do Norte"},
    {"ibge_code": "2304400", "name": "Fortaleza", "state": "CE", "state_name": "Ceará"},
    {"ibge_code": "2927408", "name": "Salvador", "state": "BA", "state_name": "Bahia"},
    {"ibge_code": "3550308", "name": "São Paulo", "state": "SP", "state_name": "São Paulo"},
    {"ibge_code": "3106200", "name": "Belo Horizonte", "state": "MG", "state_name": "Minas Gerais"},
    {"ibge_code": "4106902", "name": "Curitiba", "state": "PR", "state_name": "Paraná"},
]

# 10 classes CNAE 2.0 distintas e mapeadas aos códigos oficiais da classificação c12762 (IBGE CEMPRE t/9528)
PILOT_SECTORS = [
    {
        "name": "Padarias",
        "cnae_code": "4721-1",
        "cnae_label": "CNAE 4721-1",
        "cnae_official_name": "Comércio varejista de produtos de padaria, laticínio, doces, balas e semelhantes",
        "sidra_c12762": "117444",
    },
    {
        "name": "Farmácias",
        "cnae_code": "4771-7",
        "cnae_label": "CNAE 4771-7",
        "cnae_official_name": "Comércio varejista de produtos farmacêuticos para uso humano e veterinário",
        "sidra_c12762": "117471",
    },
    {
        "name": "Academias",
        "cnae_code": "9313-1",
        "cnae_label": "CNAE 9313-1",
        "cnae_official_name": "Atividades de condicionamento físico",
        "sidra_c12762": "117856",
    },
    {
        "name": "Serviços pessoais e pet",
        "cnae_code": "9609-2",
        "cnae_label": "CNAE 9609-2",
        "cnae_official_name": "Atividades de serviços pessoais não especificadas anteriormente (inclui higiene animal)",
        "sidra_c12762": "117887",
    },
    {
        "name": "Salões e barbearias",
        "cnae_code": "9602-5",
        "cnae_label": "CNAE 9602-5",
        "cnae_official_name": "Cabeleireiros e outras atividades de tratamento de beleza",
        "sidra_c12762": "117885",
    },
    {
        "name": "Restaurantes",
        "cnae_code": "5611-2",
        "cnae_label": "CNAE 5611-2",
        "cnae_official_name": "Restaurantes e outros estabelecimentos de serviços de alimentação e bebidas",
        "sidra_c12762": "117551",
    },
    {
        "name": "Supermercados e mercadinhos",
        "cnae_code": "4711-3",
        "cnae_label": "CNAE 4711-3",
        "cnae_official_name": "Comércio varejista de mercadorias em geral, com predominância de produtos alimentícios",
        "sidra_c12762": "117440",
    },
    {
        "name": "Clínicas médicas e odontológicas",
        "cnae_code": "8630-5",
        "cnae_label": "CNAE 8630-5",
        "cnae_official_name": "Atividades de atenção ambulatorial executadas por médicos e odontólogos",
        "sidra_c12762": "117818",
    },
    {
        "name": "Lojas de vestuário",
        "cnae_code": "4781-4",
        "cnae_label": "CNAE 4781-4",
        "cnae_official_name": "Comércio varejista de artigos do vestuário e acessórios",
        "sidra_c12762": "117476",
    },
    {
        "name": "Óticas",
        "cnae_code": "4774-1",
        "cnae_label": "CNAE 4774-1",
        "cnae_official_name": "Comércio varejista de artigos de óptica",
        "sidra_c12762": "117474",
    },
]

CEMPRE_YEARS = ["2022", "2023", "2024"]


def slugify(text: str) -> str:
    normalized = unicodedata.normalize("NFD", text)
    ascii_text = "".join(ch for ch in normalized if unicodedata.category(ch) != "Mn")
    return re.sub(r"[^a-z0-9]+", "-", ascii_text.lower()).strip("-")
