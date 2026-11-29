"""Testes da API FastAPI (Fase 3): autocorreção, bloqueio, cache, orçamento diário, fila e leads."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from backend.config import FACTS_PATH, Settings
from backend.llm import DeterministicProvider, LLMCallResult
from backend.main import create_app


class HallucinateThenFixProvider:
    """Simula um LLM que alucina um número na 1ª tentativa e corrige após feedback do verificador."""

    def __init__(self) -> None:
        self.calls = 0
        self.received_feedback: list[str | None] = []
        self._good = DeterministicProvider()

    def generate(
        self, facts: dict[str, Any], correction_feedback: str | None = None
    ) -> LLMCallResult:
        self.calls += 1
        self.received_feedback.append(correction_feedback)
        if self.calls == 1:
            bad = f"Em {facts['city']}, o setor explodiu com 99999 novas lojas e mercado saturado."
            return LLMCallResult(
                paragraphs=[bad],
                text=bad,
                input_tokens=400,
                output_tokens=150,
                estimated_cost_usd=0.00015,
                provider="mock-llm",
                model="mock-v1",
            )
        good = self._good.generate(facts)
        return LLMCallResult(
            paragraphs=good.paragraphs,
            text=good.text,
            input_tokens=500,
            output_tokens=200,
            estimated_cost_usd=0.00020,
            provider="mock-llm",
            model="mock-v1",
        )


class AlwaysHallucinatingProvider:
    """Simula um LLM que insiste em números inventados em todas as tentativas."""

    def generate(
        self, facts: dict[str, Any], correction_feedback: str | None = None
    ) -> LLMCallResult:
        del correction_feedback
        bad = f"Em {facts['city']}, existem 888888 empresas fantasmas."
        return LLMCallResult(
            paragraphs=[bad],
            text=bad,
            input_tokens=300,
            output_tokens=100,
            estimated_cost_usd=0.0001,
            provider="broken-llm",
            model="broken-v1",
        )


def _make_settings(tmp_path: Path, daily_budget: int = 250_000, max_attempts: int = 3) -> Settings:
    return Settings(
        facts_path=FACTS_PATH,
        db_path=tmp_path / "test_api.db",
        llm_provider="deterministic",
        daily_token_budget=daily_budget,
        max_correction_attempts=max_attempts,
    )


def test_health_and_reports_catalog(tmp_path: Path) -> None:
    client = TestClient(create_app(settings=_make_settings(tmp_path)))
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["reportsLoaded"] == 50

    listing = client.get("/api/reports?city=campina-grande")
    assert listing.status_code == 200
    assert listing.json()["count"] == 10

    single = client.get("/api/reports/campina-grande-padarias")
    assert single.status_code == 200
    assert single.json()["city"] == "Campina Grande"


def test_autocorrection_loop_cache_and_metrics(tmp_path: Path) -> None:
    provider = HallucinateThenFixProvider()
    client = TestClient(create_app(settings=_make_settings(tmp_path), provider=provider))

    # 1ª geração: falha na tentativa 1 (alucinação), corrige na tentativa 2 e aprova
    res1 = client.post("/api/reports/campina-grande-padarias/generate")
    assert res1.status_code == 200
    body1 = res1.json()
    assert body1["status"] == "approved"
    assert body1["attempts"] == 2
    assert body1["correctionsTriggered"] == 1
    assert body1["cacheHit"] is False
    assert body1["totalTokens"] == 1250
    assert provider.received_feedback[1] is not None
    assert "99999" in provider.received_feedback[1]

    # 2ª geração sem forceRefresh: deve vir do cache com 0 novas chamadas ao LLM
    res2 = client.post("/api/reports/campina-grande-padarias/generate")
    assert res2.status_code == 200
    body2 = res2.json()
    assert body2["cacheHit"] is True
    assert provider.calls == 2

    # Telemetria deve refletir 100% de taxa de correção nas gerações novas e 50% de cache hit
    metrics = client.get("/api/metrics").json()
    assert metrics["totalRuns"] == 2
    assert metrics["cacheHits"] == 1
    assert metrics["cacheHitRate"] == 50.0
    assert metrics["verifierCorrectionRate"] == 100.0
    assert metrics["dailyBudget"]["tokensUsed"] == 1250


def test_hard_block_when_max_attempts_exceeded_never_caches(tmp_path: Path) -> None:
    client = TestClient(
        create_app(
            settings=_make_settings(tmp_path, max_attempts=2),
            provider=AlwaysHallucinatingProvider(),
        )
    )
    res = client.post("/api/reports/campina-grande-padarias/generate")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "blocked"
    assert body["attempts"] == 2
    assert "888888" in body["verification"]["invalidNumbers"]

    # Narrativa bloqueada NÃO pode entrar no cache público
    metrics = client.get("/api/metrics").json()
    assert metrics["cachedReports"] == 0
    assert metrics["blockedRuns"] == 1


def test_daily_token_budget_blocks_excess_usage(tmp_path: Path) -> None:
    provider = HallucinateThenFixProvider()
    client = TestClient(
        create_app(
            settings=_make_settings(tmp_path, daily_budget=500),
            provider=provider,
        )
    )
    # Tentativa 1 consome 550 tokens (> orçamento de 500) -> tentativa 2 deve estourar 429
    res = client.post("/api/reports/campina-grande-padarias/generate")
    assert res.status_code == 429


def test_async_job_queue_and_leads_persistence(tmp_path: Path) -> None:
    client = TestClient(create_app(settings=_make_settings(tmp_path)))

    # Enfileira job para célula sob sigilo (< 5) em Cabaceiras
    job_res = client.post("/api/jobs", json={"reportId": "cabaceiras-padarias"})
    assert job_res.status_code == 202
    job_id = job_res.json()["jobId"]

    # TestClient executa BackgroundTasks sincronamente ao retornar a requisição
    status_res = client.get(f"/api/jobs/{job_id}")
    assert status_res.status_code == 200
    job_data = status_res.json()
    assert job_data["status"] == "approved"
    assert job_data["result"]["verification"]["suppressed"] is True

    # Persistência real de leads
    lead_res = client.post(
        "/api/leads",
        json={
            "name": "Maria Contadora",
            "email": "maria@escritorio.com.br",
            "company": "Contabilidade Maria",
            "city": "João Pessoa - PB",
            "sector": "Padarias",
            "plan": "marca-branca",
            "notes": "Quero oferecer para clientes MEI",
        },
    )
    assert lead_res.status_code == 201
    leads = client.get("/api/leads").json()
    assert leads["count"] == 1
    assert leads["leads"][0]["plan"] == "marca-branca"
