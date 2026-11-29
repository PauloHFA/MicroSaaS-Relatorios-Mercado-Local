"""Persistência SQLite para cache, fila de jobs, orçamento diário, telemetria e leads."""

from __future__ import annotations

from datetime import datetime, timezone
import json
from pathlib import Path
import sqlite3
from typing import Any
import uuid


def _utc_now() -> str:
    return datetime.now(tz=timezone.utc).isoformat()


def _utc_day() -> str:
    return datetime.now(tz=timezone.utc).strftime("%Y-%m-%d")


class BackendStorage:
    def __init__(self, db_path: Path) -> None:
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        con = sqlite3.connect(self.db_path)
        con.row_factory = sqlite3.Row
        return con

    def _init_schema(self) -> None:
        with self._connect() as con:
            con.executescript(
                """
                CREATE TABLE IF NOT EXISTS narrative_cache (
                    report_id TEXT NOT NULL,
                    facts_hash TEXT NOT NULL,
                    status TEXT NOT NULL,
                    provider TEXT NOT NULL,
                    model TEXT NOT NULL,
                    paragraphs_json TEXT NOT NULL,
                    text TEXT NOT NULL,
                    verification_json TEXT NOT NULL,
                    attempts INTEGER NOT NULL,
                    corrections_count INTEGER NOT NULL,
                    total_tokens INTEGER NOT NULL,
                    estimated_cost_usd REAL NOT NULL,
                    created_at TEXT NOT NULL,
                    PRIMARY KEY (report_id, facts_hash)
                );

                CREATE TABLE IF NOT EXISTS daily_budget (
                    day_utc TEXT PRIMARY KEY,
                    tokens_used INTEGER NOT NULL DEFAULT 0,
                    cost_usd REAL NOT NULL DEFAULT 0.0,
                    requests_count INTEGER NOT NULL DEFAULT 0
                );

                CREATE TABLE IF NOT EXISTS generation_jobs (
                    job_id TEXT PRIMARY KEY,
                    report_id TEXT NOT NULL,
                    force_refresh INTEGER NOT NULL DEFAULT 0,
                    status TEXT NOT NULL,
                    attempts INTEGER NOT NULL DEFAULT 0,
                    error_message TEXT,
                    result_json TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS telemetry_runs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    report_id TEXT NOT NULL,
                    facts_hash TEXT NOT NULL,
                    cache_hit INTEGER NOT NULL,
                    status TEXT NOT NULL,
                    provider TEXT NOT NULL,
                    attempts INTEGER NOT NULL,
                    corrections_count INTEGER NOT NULL,
                    input_tokens INTEGER NOT NULL,
                    output_tokens INTEGER NOT NULL,
                    estimated_cost_usd REAL NOT NULL,
                    latency_ms INTEGER NOT NULL,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS leads (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    email TEXT NOT NULL,
                    company TEXT NOT NULL,
                    city TEXT NOT NULL,
                    sector TEXT NOT NULL,
                    plan TEXT NOT NULL,
                    notes TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                """
            )

    # --- Cache ---
    def get_cached_narrative(self, report_id: str, facts_hash: str) -> dict[str, Any] | None:
        with self._connect() as con:
            row = con.execute(
                "SELECT * FROM narrative_cache WHERE report_id = ? AND facts_hash = ?",
                (report_id, facts_hash),
            ).fetchone()
        if not row:
            return None
        return {
            "reportId": row["report_id"],
            "factsHash": row["facts_hash"],
            "status": row["status"],
            "provider": row["provider"],
            "model": row["model"],
            "paragraphs": json.loads(row["paragraphs_json"]),
            "text": row["text"],
            "verification": json.loads(row["verification_json"]),
            "attempts": row["attempts"],
            "correctionsTriggered": row["corrections_count"],
            "totalTokens": row["total_tokens"],
            "estimatedCostUsd": row["estimated_cost_usd"],
            "createdAt": row["created_at"],
            "cacheHit": True,
        }

    def save_cached_narrative(self, record: dict[str, Any]) -> None:
        with self._connect() as con:
            con.execute(
                """
                INSERT OR REPLACE INTO narrative_cache (
                    report_id, facts_hash, status, provider, model,
                    paragraphs_json, text, verification_json, attempts,
                    corrections_count, total_tokens, estimated_cost_usd, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    record["reportId"],
                    record["factsHash"],
                    record["status"],
                    record["provider"],
                    record["model"],
                    json.dumps(record["paragraphs"], ensure_ascii=False),
                    record["text"],
                    json.dumps(record["verification"], ensure_ascii=False),
                    int(record["attempts"]),
                    int(record["correctionsTriggered"]),
                    int(record["totalTokens"]),
                    float(record["estimatedCostUsd"]),
                    record["createdAt"],
                ),
            )

    # --- Daily Budget ---
    def get_today_budget_usage(self) -> dict[str, Any]:
        day = _utc_day()
        with self._connect() as con:
            row = con.execute("SELECT * FROM daily_budget WHERE day_utc = ?", (day,)).fetchone()
        if not row:
            return {"dayUtc": day, "tokensUsed": 0, "costUsd": 0.0, "requestsCount": 0}
        return {
            "dayUtc": row["day_utc"],
            "tokensUsed": int(row["tokens_used"]),
            "costUsd": float(row["cost_usd"]),
            "requestsCount": int(row["requests_count"]),
        }

    def record_budget_usage(self, tokens: int, cost_usd: float) -> None:
        day = _utc_day()
        with self._connect() as con:
            con.execute(
                """
                INSERT INTO daily_budget (day_utc, tokens_used, cost_usd, requests_count)
                VALUES (?, ?, ?, 1)
                ON CONFLICT(day_utc) DO UPDATE SET
                    tokens_used = tokens_used + excluded.tokens_used,
                    cost_usd = cost_usd + excluded.cost_usd,
                    requests_count = requests_count + 1
                """,
                (day, int(tokens), float(cost_usd)),
            )

    # --- Telemetry ---
    def record_telemetry(
        self,
        report_id: str,
        facts_hash: str,
        cache_hit: bool,
        status: str,
        provider: str,
        attempts: int,
        corrections_count: int,
        input_tokens: int,
        output_tokens: int,
        estimated_cost_usd: float,
        latency_ms: int,
    ) -> None:
        with self._connect() as con:
            con.execute(
                """
                INSERT INTO telemetry_runs (
                    report_id, facts_hash, cache_hit, status, provider,
                    attempts, corrections_count, input_tokens, output_tokens,
                    estimated_cost_usd, latency_ms, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    report_id,
                    facts_hash,
                    1 if cache_hit else 0,
                    status,
                    provider,
                    attempts,
                    corrections_count,
                    input_tokens,
                    output_tokens,
                    estimated_cost_usd,
                    latency_ms,
                    _utc_now(),
                ),
            )

    def get_metrics(self, daily_token_budget: int) -> dict[str, Any]:
        budget = self.get_today_budget_usage()
        with self._connect() as con:
            summary = con.execute(
                """
                SELECT
                    COUNT(*) AS total_runs,
                    SUM(cache_hit) AS cache_hits,
                    SUM(CASE WHEN cache_hit = 0 THEN 1 ELSE 0 END) AS fresh_generations,
                    SUM(CASE WHEN cache_hit = 0 AND corrections_count > 0 THEN 1 ELSE 0 END) AS corrected_runs,
                    SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS approved_runs,
                    SUM(CASE WHEN status = 'blocked' THEN 1 ELSE 0 END) AS blocked_runs,
                    COALESCE(SUM(input_tokens + output_tokens), 0) AS total_tokens,
                    COALESCE(SUM(estimated_cost_usd), 0.0) AS total_cost_usd,
                    COALESCE(AVG(latency_ms), 0.0) AS avg_latency_ms
                FROM telemetry_runs
                """
            ).fetchone()
            cached_count = con.execute("SELECT COUNT(*) FROM narrative_cache").fetchone()[0]
            leads_count = con.execute("SELECT COUNT(*) FROM leads").fetchone()[0]
            jobs_count = con.execute("SELECT COUNT(*) FROM generation_jobs").fetchone()[0]

        total_runs = int(summary["total_runs"] or 0)
        cache_hits = int(summary["cache_hits"] or 0)
        fresh_gens = int(summary["fresh_generations"] or 0)
        corrected_runs = int(summary["corrected_runs"] or 0)
        total_cost = float(summary["total_cost_usd"] or 0.0)

        return {
            "totalRuns": total_runs,
            "cacheHits": cache_hits,
            "cacheHitRate": round((cache_hits / total_runs) * 100, 1) if total_runs > 0 else 0.0,
            "freshGenerations": fresh_gens,
            "verifierCorrectionRate": (
                round((corrected_runs / fresh_gens) * 100, 1) if fresh_gens > 0 else 0.0
            ),
            "approvedRuns": int(summary["approved_runs"] or 0),
            "blockedRuns": int(summary["blocked_runs"] or 0),
            "cachedReports": int(cached_count),
            "totalTokensAllTime": int(summary["total_tokens"] or 0),
            "avgCostPerFreshReportUsd": round(total_cost / fresh_gens, 6) if fresh_gens > 0 else 0.0,
            "avgLatencyMs": int(round(float(summary["avg_latency_ms"] or 0.0))),
            "dailyBudget": {
                **budget,
                "limitTokens": daily_token_budget,
                "remainingTokens": max(0, daily_token_budget - budget["tokensUsed"]),
            },
            "leadsCount": int(leads_count),
            "jobsCount": int(jobs_count),
        }

    # --- Job Queue ---
    def create_job(self, report_id: str, force_refresh: bool = False) -> dict[str, Any]:
        job_id = f"job-{uuid.uuid4().hex[:10]}"
        now = _utc_now()
        with self._connect() as con:
            con.execute(
                """
                INSERT INTO generation_jobs (
                    job_id, report_id, force_refresh, status, attempts,
                    error_message, result_json, created_at, updated_at
                ) VALUES (?, ?, ?, 'queued', 0, NULL, NULL, ?, ?)
                """,
                (job_id, report_id, 1 if force_refresh else 0, now, now),
            )
        return self.get_job(job_id)  # type: ignore[return-value]

    def update_job(
        self,
        job_id: str,
        status: str,
        attempts: int | None = None,
        error_message: str | None = None,
        result: dict[str, Any] | None = None,
    ) -> None:
        now = _utc_now()
        with self._connect() as con:
            con.execute(
                """
                UPDATE generation_jobs
                SET status = ?,
                    attempts = COALESCE(?, attempts),
                    error_message = ?,
                    result_json = ?,
                    updated_at = ?
                WHERE job_id = ?
                """,
                (
                    status,
                    attempts,
                    error_message,
                    json.dumps(result, ensure_ascii=False) if result is not None else None,
                    now,
                    job_id,
                ),
            )

    def get_job(self, job_id: str) -> dict[str, Any] | None:
        with self._connect() as con:
            row = con.execute(
                "SELECT * FROM generation_jobs WHERE job_id = ?", (job_id,)
            ).fetchone()
        if not row:
            return None
        return {
            "jobId": row["job_id"],
            "reportId": row["report_id"],
            "forceRefresh": bool(row["force_refresh"]),
            "status": row["status"],
            "attempts": int(row["attempts"]),
            "errorMessage": row["error_message"],
            "result": json.loads(row["result_json"]) if row["result_json"] else None,
            "createdAt": row["created_at"],
            "updatedAt": row["updated_at"],
        }

    def list_pending_jobs(self) -> list[dict[str, Any]]:
        with self._connect() as con:
            rows = con.execute(
                "SELECT job_id FROM generation_jobs WHERE status IN ('queued', 'running') ORDER BY created_at ASC"
            ).fetchall()
        return [job for r in rows if (job := self.get_job(r["job_id"])) is not None]

    # --- Leads ---
    def save_lead(self, payload: dict[str, str]) -> dict[str, Any]:
        lead_id = f"lead-{uuid.uuid4().hex[:8]}"
        now = _utc_now()
        record = {
            "id": lead_id,
            "name": payload["name"],
            "email": payload["email"],
            "company": payload.get("company", ""),
            "city": payload["city"],
            "sector": payload["sector"],
            "plan": payload.get("plan", "avulso"),
            "notes": payload.get("notes", ""),
            "createdAt": now,
        }
        with self._connect() as con:
            con.execute(
                """
                INSERT INTO leads (id, name, email, company, city, sector, plan, notes, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    record["id"],
                    record["name"],
                    record["email"],
                    record["company"],
                    record["city"],
                    record["sector"],
                    record["plan"],
                    record["notes"],
                    record["createdAt"],
                ),
            )
        return record

    def list_leads(self, limit: int = 50) -> list[dict[str, Any]]:
        with self._connect() as con:
            rows = con.execute(
                "SELECT * FROM leads ORDER BY created_at DESC LIMIT ?", (limit,)
            ).fetchall()
        return [
            {
                "id": r["id"],
                "name": r["name"],
                "email": r["email"],
                "company": r["company"],
                "city": r["city"],
                "sector": r["sector"],
                "plan": r["plan"],
                "notes": r["notes"],
                "createdAt": r["created_at"],
            }
            for r in rows
        ]
