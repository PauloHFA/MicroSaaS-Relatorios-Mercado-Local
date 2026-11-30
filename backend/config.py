"""Configurações do backend FastAPI via variáveis de ambiente."""

from __future__ import annotations

from dataclasses import dataclass
import os
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = Path(__file__).resolve().parent
FACTS_PATH = ROOT_DIR / "src" / "data" / "facts.generated.json"
DEFAULT_DB_PATH = BACKEND_DIR / "data" / "mercado_local_api.db"


@dataclass(frozen=True)
class Settings:
    facts_path: Path = FACTS_PATH
    db_path: Path = DEFAULT_DB_PATH
    database_url: str = ""  # Opcional: postgresql://user:pass@host:5432/dbname (default: SQLite local)
    llm_provider: str = "deterministic"  # deterministic | openai | gemini
    llm_model: str = "gpt-4o-mini"
    openai_api_key: str = ""
    openai_base_url: str = "https://api.openai.com/v1"
    gemini_api_key: str = ""
    daily_token_budget: int = 250_000
    max_correction_attempts: int = 3
    input_cost_per_1m_usd: float = 0.15
    output_cost_per_1m_usd: float = 0.60
    stripe_secret_key: str = ""
    stripe_webhook_secret: str = ""
    alerts_webhook_url: str = ""
    jwt_secret: str = "dev-insecure-jwt-secret-change-in-production"
    admin_api_key: str = ""
    rate_limit_per_minute: int = 120
    expensive_rate_limit_per_minute: int = 20
    public_app_url: str = "http://localhost:5173"
    allowed_origins: tuple[str, ...] = ("http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:4173")


def load_settings() -> Settings:
    origins_env = os.getenv("ALLOWED_ORIGINS", "")
    origins = (
        tuple(item.strip() for item in origins_env.split(",") if item.strip())
        if origins_env.strip()
        else Settings.allowed_origins
    )
    return Settings(
        facts_path=Path(os.getenv("FACTS_PATH", str(FACTS_PATH))),
        db_path=Path(os.getenv("API_DB_PATH", str(DEFAULT_DB_PATH))),
        database_url=os.getenv("DATABASE_URL", "").strip(),
        llm_provider=os.getenv("LLM_PROVIDER", "deterministic").strip().lower(),
        llm_model=os.getenv("LLM_MODEL", "gpt-4o-mini").strip(),
        openai_api_key=os.getenv("OPENAI_API_KEY", "").strip(),
        openai_base_url=os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1").rstrip("/"),
        gemini_api_key=os.getenv("GEMINI_API_KEY", "").strip(),
        daily_token_budget=int(os.getenv("DAILY_TOKEN_BUDGET", "250000")),
        max_correction_attempts=max(1, int(os.getenv("MAX_CORRECTION_ATTEMPTS", "3"))),
        input_cost_per_1m_usd=float(os.getenv("INPUT_COST_PER_1M_USD", "0.15")),
        output_cost_per_1m_usd=float(os.getenv("OUTPUT_COST_PER_1M_USD", "0.60")),
        stripe_secret_key=os.getenv("STRIPE_SECRET_KEY", "").strip(),
        stripe_webhook_secret=os.getenv("STRIPE_WEBHOOK_SECRET", "").strip(),
        alerts_webhook_url=os.getenv("ALERTS_WEBHOOK_URL", "").strip(),
        jwt_secret=os.getenv("JWT_SECRET", "dev-insecure-jwt-secret-change-in-production").strip(),
        admin_api_key=os.getenv("ADMIN_API_KEY", "").strip(),
        rate_limit_per_minute=int(os.getenv("RATE_LIMIT_PER_MINUTE", "120")),
        expensive_rate_limit_per_minute=int(os.getenv("EXPENSIVE_RATE_LIMIT_PER_MINUTE", "20")),
        public_app_url=os.getenv("PUBLIC_APP_URL", "http://localhost:5173").rstrip("/"),
        allowed_origins=origins,
    )
