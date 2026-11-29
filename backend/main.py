"""API REST FastAPI — Mercado Local (Fase 3).

Execução local:
    uvicorn backend.main:app --reload --port 8000
"""

from __future__ import annotations

from fastapi import BackgroundTasks, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from backend.config import Settings, load_settings
from backend.engine import (
    BudgetExceededError,
    FactsRepository,
    NarrativeOrchestrator,
    ReportNotFoundError,
)
from backend.llm import NarrativeProvider
from backend.storage import BackendStorage


class GenerateRequest(BaseModel):
    forceRefresh: bool = False


class CreateJobRequest(BaseModel):
    reportId: str = Field(..., min_length=1)
    forceRefresh: bool = False


class LeadCreateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=5, max_length=180)
    company: str = Field(default="", max_length=150)
    city: str = Field(..., min_length=2, max_length=120)
    sector: str = Field(..., min_length=2, max_length=120)
    plan: str = Field(default="avulso", max_length=40)
    notes: str = Field(default="", max_length=1000)


def create_app(
    settings: Settings | None = None,
    provider: NarrativeProvider | None = None,
) -> FastAPI:
    cfg = settings or load_settings()
    facts_repo = FactsRepository(cfg.facts_path)
    storage = BackendStorage(cfg.db_path)
    orchestrator = NarrativeOrchestrator(
        settings=cfg,
        facts_repo=facts_repo,
        storage=storage,
        provider=provider,
    )

    api = FastAPI(
        title="Mercado Local API",
        version="0.3.0",
        description="API determinística de geração de narrativas sob demanda com verificador numérico, cache e orçamento de tokens.",
    )

    api.add_middleware(
        CORSMiddleware,
        allow_origins=list(cfg.allowed_origins),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # Expõe instâncias para inspeção em testes
    api.state.orchestrator = orchestrator
    api.state.storage = storage
    api.state.facts_repo = facts_repo
    api.state.settings = cfg

    @api.get("/api/health")
    def health() -> dict:
        return {
            "status": "ok",
            "provider": cfg.llm_provider,
            "model": cfg.llm_model,
            "reportsLoaded": len(facts_repo.list_reports()),
            "pipelineMeta": facts_repo.pipeline_meta,
        }

    @api.get("/api/reports")
    def list_reports(
        city: str | None = Query(default=None),
        sector: str | None = Query(default=None),
        suppressed: bool | None = Query(default=None),
    ) -> dict:
        items = facts_repo.list_reports(city=city, sector=sector, suppressed=suppressed)
        return {
            "pipelineMeta": facts_repo.pipeline_meta,
            "count": len(items),
            "reports": items,
        }

    @api.get("/api/reports/{report_id}")
    def get_report(report_id: str) -> dict:
        try:
            return facts_repo.get_report(report_id)
        except ReportNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @api.post("/api/reports/{report_id}/generate")
    def generate_narrative(report_id: str, body: GenerateRequest | None = None) -> dict:
        force = body.forceRefresh if body else False
        try:
            return orchestrator.generate_report_narrative(report_id, force_refresh=force)
        except ReportNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except BudgetExceededError as exc:
            raise HTTPException(status_code=429, detail=str(exc)) from exc

    @api.post("/api/jobs", status_code=202)
    def enqueue_job(body: CreateJobRequest, background_tasks: BackgroundTasks) -> dict:
        try:
            facts_repo.get_report(body.reportId)
        except ReportNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

        job = storage.create_job(body.reportId, force_refresh=body.forceRefresh)
        background_tasks.add_task(orchestrator.process_job, job["jobId"])
        return job

    @api.get("/api/jobs/{job_id}")
    def get_job(job_id: str) -> dict:
        job = storage.get_job(job_id)
        if not job:
            raise HTTPException(status_code=404, detail=f"Job '{job_id}' não encontrado.")
        return job

    @api.post("/api/jobs/resume")
    def resume_jobs() -> dict:
        processed = orchestrator.resume_pending_jobs()
        return {"resumedCount": len(processed), "jobs": processed}

    @api.get("/api/metrics")
    def metrics() -> dict:
        return storage.get_metrics(daily_token_budget=cfg.daily_token_budget)

    @api.post("/api/leads", status_code=201)
    def create_lead(body: LeadCreateRequest) -> dict:
        return storage.save_lead(body.model_dump())

    @api.get("/api/leads")
    def list_leads(limit: int = Query(default=50, ge=1, le=200)) -> dict:
        items = storage.list_leads(limit=limit)
        return {"count": len(items), "leads": items}

    return api


app = create_app()
