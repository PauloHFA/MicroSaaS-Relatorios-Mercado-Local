"""Orquestrador da Fase 3: cache por hash de fatos, orçamento diário, loop de correção e fila."""

from __future__ import annotations

from datetime import datetime, timezone
import json
from pathlib import Path
import time
from typing import Any

from backend.config import Settings
from backend.llm import NarrativeProvider, create_provider
from backend.storage import BackendStorage
from backend.verifier import compute_facts_hash, verify_narrative


class BudgetExceededError(RuntimeError):
    """Lançada quando o orçamento diário de tokens foi atingido."""


class ReportNotFoundError(KeyError):
    """Lançada quando o report_id não existe no catálogo de fatos."""


class FactsRepository:
    def __init__(self, facts_path: Path) -> None:
        self.facts_path = facts_path
        self._payload: dict[str, Any] = {}
        self._by_id: dict[str, dict[str, Any]] = {}
        self.reload()

    def reload(self) -> None:
        raw = json.loads(self.facts_path.read_text(encoding="utf-8"))
        self._payload = raw
        self._by_id = {item["id"]: item for item in raw.get("reports", [])}

    @property
    def pipeline_meta(self) -> dict[str, Any]:
        return self._payload.get("pipelineMeta", {})

    def list_reports(
        self,
        city: str | None = None,
        sector: str | None = None,
        suppressed: bool | None = None,
    ) -> list[dict[str, Any]]:
        items = list(self._by_id.values())
        if city:
            items = [r for r in items if r["citySlug"] == city or r["city"].lower() == city.lower()]
        if sector:
            items = [r for r in items if r["sectorSlug"] == sector or r["sector"].lower() == sector.lower()]
        if suppressed is not None:
            items = [r for r in items if bool(r["suppressed"]) is suppressed]
        return items

    def get_report(self, report_id: str) -> dict[str, Any]:
        report = self._by_id.get(report_id)
        if not report:
            raise ReportNotFoundError(f"Relatório '{report_id}' não encontrado.")
        return report


class NarrativeOrchestrator:
    def __init__(
        self,
        settings: Settings,
        facts_repo: FactsRepository,
        storage: BackendStorage,
        provider: NarrativeProvider | None = None,
    ) -> None:
        self.settings = settings
        self.facts_repo = facts_repo
        self.storage = storage
        self.provider = provider or create_provider(settings)

    def generate_report_narrative(
        self, report_id: str, force_refresh: bool = False
    ) -> dict[str, Any]:
        started = time.perf_counter()
        facts = self.facts_repo.get_report(report_id)
        facts_hash = compute_facts_hash(facts)

        # 1. Cache por (report_id, facts_hash) — regeneração incremental automática
        if not force_refresh:
            cached = self.storage.get_cached_narrative(report_id, facts_hash)
            if cached is not None:
                latency_ms = int((time.perf_counter() - started) * 1000)
                self.storage.record_telemetry(
                    report_id=report_id,
                    facts_hash=facts_hash,
                    cache_hit=True,
                    status=cached["status"],
                    provider=cached["provider"],
                    attempts=0,
                    corrections_count=0,
                    input_tokens=0,
                    output_tokens=0,
                    estimated_cost_usd=0.0,
                    latency_ms=latency_ms,
                )
                return cached

        # 2. Loop de geração + verificação numérica + revisão semântica + autocorreção
        total_in = 0
        total_out = 0
        total_cost = 0.0
        correction_feedback: str | None = None
        last_call = None
        last_verification = None
        attempts_used = 0

        for attempt in range(1, self.settings.max_correction_attempts + 1):
            usage = self.storage.get_today_budget_usage()
            if usage["tokensUsed"] >= self.settings.daily_token_budget:
                raise BudgetExceededError(
                    f"Orçamento diário de {self.settings.daily_token_budget} tokens esgotado."
                )

            attempts_used = attempt
            call_result = self.provider.generate(facts, correction_feedback=correction_feedback)
            last_call = call_result

            call_tokens = call_result.input_tokens + call_result.output_tokens
            total_in += call_result.input_tokens
            total_out += call_result.output_tokens
            total_cost = round(total_cost + call_result.estimated_cost_usd, 6)
            self.storage.record_budget_usage(call_tokens, call_result.estimated_cost_usd)

            verification = verify_narrative(call_result.text, facts)
            last_verification = verification

            if verification.status == "approved":
                break
            correction_feedback = verification.correctionFeedback

        assert last_call is not None and last_verification is not None
        corrections_triggered = max(0, attempts_used - 1)
        latency_ms = int((time.perf_counter() - started) * 1000)

        record = {
            "reportId": report_id,
            "factsHash": facts_hash,
            "status": last_verification.status,
            "provider": last_call.provider,
            "model": last_call.model,
            "paragraphs": last_call.paragraphs,
            "text": last_call.text,
            "verification": last_verification.to_dict(),
            "attempts": attempts_used,
            "correctionsTriggered": corrections_triggered,
            "totalTokens": total_in + total_out,
            "estimatedCostUsd": total_cost,
            "createdAt": datetime.now(tz=timezone.utc).isoformat(),
            "cacheHit": False,
        }

        # Apenas narrativas aprovadas entram no cache público
        if last_verification.status == "approved":
            self.storage.save_cached_narrative(record)

        self.storage.record_telemetry(
            report_id=report_id,
            facts_hash=facts_hash,
            cache_hit=False,
            status=last_verification.status,
            provider=last_call.provider,
            attempts=attempts_used,
            corrections_count=corrections_triggered,
            input_tokens=total_in,
            output_tokens=total_out,
            estimated_cost_usd=total_cost,
            latency_ms=latency_ms,
        )
        return record

    def process_job(self, job_id: str) -> dict[str, Any] | None:
        job = self.storage.get_job(job_id)
        if not job:
            return None

        self.storage.update_job(job_id, status="running")
        try:
            result = self.generate_report_narrative(
                job["reportId"], force_refresh=job["forceRefresh"]
            )
            self.storage.update_job(
                job_id,
                status=result["status"],
                attempts=result["attempts"],
                error_message=None,
                result=result,
            )
        except BudgetExceededError as exc:
            self.storage.update_job(job_id, status="budget_exceeded", error_message=str(exc))
        except Exception as exc:  # noqa: BLE001
            self.storage.update_job(job_id, status="failed", error_message=str(exc))

        return self.storage.get_job(job_id)

    def resume_pending_jobs(self) -> list[dict[str, Any]]:
        pending = self.storage.list_pending_jobs()
        processed: list[dict[str, Any]] = []
        for job in pending:
            updated = self.process_job(job["jobId"])
            if updated is not None:
                processed.append(updated)
        return processed
