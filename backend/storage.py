"""Persistência multi-engine (SQLite local / PostgreSQL via DATABASE_URL) para cache, fila, telemetria e conta."""

from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime, timezone
import json
from pathlib import Path
import sqlite3
from typing import Any, Iterator
import uuid


def _utc_now() -> str:
    return datetime.now(tz=timezone.utc).isoformat()


def _utc_day() -> str:
    return datetime.now(tz=timezone.utc).strftime("%Y-%m-%d")


def adapt_sql_for_postgres(sql: str) -> str:
    """Converte placeholders e sintaxe SQLite simples para dialeto PostgreSQL."""
    out = sql.replace("?", "%s")
    out = out.replace("INTEGER PRIMARY KEY AUTOINCREMENT", "SERIAL PRIMARY KEY")
    return out


class BackendStorage:
    def __init__(self, db_path: Path, database_url: str = "") -> None:
        self.db_path = db_path
        self.database_url = database_url.strip()
        self.engine = "postgresql" if self.database_url.startswith(("postgres://", "postgresql://")) else "sqlite"
        if self.engine == "sqlite":
            self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    @contextmanager
    def _connect(self) -> Iterator[Any]:
        if self.engine == "postgresql":
            import psycopg  # type: ignore[import-not-found]
            from psycopg.rows import dict_row  # type: ignore[import-not-found]

            con = psycopg.connect(self.database_url, row_factory=dict_row)
            try:
                yield con
                con.commit()
            finally:
                con.close()
        else:
            con = sqlite3.connect(self.db_path)
            con.row_factory = sqlite3.Row
            try:
                yield con
                con.commit()
            finally:
                con.close()

    def _exec(self, con: Any, sql: str, params: tuple[Any, ...] | list[Any] = ()) -> Any:
        stmt = adapt_sql_for_postgres(sql) if self.engine == "postgresql" else sql
        return con.execute(stmt, params)

    def _init_schema(self) -> None:
        ddl_statements = [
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
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS daily_budget (
                day_utc TEXT PRIMARY KEY,
                tokens_used INTEGER NOT NULL DEFAULT 0,
                cost_usd REAL NOT NULL DEFAULT 0.0,
                requests_count INTEGER NOT NULL DEFAULT 0
            )
            """,
            """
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
            )
            """,
            """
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
            )
            """,
            """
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
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS accounts (
                email TEXT PRIMARY KEY,
                name TEXT NOT NULL DEFAULT '',
                company TEXT NOT NULL DEFAULT '',
                plan_tier TEXT NOT NULL DEFAULT 'free',
                api_key TEXT,
                active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS orders (
                order_id TEXT PRIMARY KEY,
                email TEXT NOT NULL,
                plan TEXT NOT NULL,
                report_id TEXT,
                amount_brl REAL NOT NULL,
                status TEXT NOT NULL,
                provider TEXT NOT NULL,
                checkout_url TEXT,
                created_at TEXT NOT NULL,
                paid_at TEXT
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS report_unlocks (
                email TEXT NOT NULL,
                report_id TEXT NOT NULL,
                order_id TEXT NOT NULL,
                created_at TEXT NOT NULL,
                PRIMARY KEY (email, report_id)
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS trend_alerts (
                alert_id TEXT PRIMARY KEY,
                email TEXT NOT NULL,
                report_id TEXT NOT NULL,
                city TEXT NOT NULL,
                sector TEXT NOT NULL,
                baseline_sign TEXT NOT NULL,
                active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL
            )
            """,
        ]
        with self._connect() as con:
            for stmt in ddl_statements:
                self._exec(con, stmt)

    # --- Cache ---
    def get_cached_narrative(self, report_id: str, facts_hash: str) -> dict[str, Any] | None:
        with self._connect() as con:
            row = self._exec(
                con,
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
            self._exec(
                con,
                """
                INSERT INTO narrative_cache (
                    report_id, facts_hash, status, provider, model,
                    paragraphs_json, text, verification_json, attempts,
                    corrections_count, total_tokens, estimated_cost_usd, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(report_id, facts_hash) DO UPDATE SET
                    status = excluded.status,
                    provider = excluded.provider,
                    model = excluded.model,
                    paragraphs_json = excluded.paragraphs_json,
                    text = excluded.text,
                    verification_json = excluded.verification_json,
                    attempts = excluded.attempts,
                    corrections_count = excluded.corrections_count,
                    total_tokens = excluded.total_tokens,
                    estimated_cost_usd = excluded.estimated_cost_usd,
                    created_at = excluded.created_at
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
            row = self._exec(con, "SELECT * FROM daily_budget WHERE day_utc = ?", (day,)).fetchone()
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
            self._exec(
                con,
                """
                INSERT INTO daily_budget (day_utc, tokens_used, cost_usd, requests_count)
                VALUES (?, ?, ?, 1)
                ON CONFLICT(day_utc) DO UPDATE SET
                    tokens_used = daily_budget.tokens_used + excluded.tokens_used,
                    cost_usd = daily_budget.cost_usd + excluded.cost_usd,
                    requests_count = daily_budget.requests_count + 1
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
            self._exec(
                con,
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
            summary = self._exec(
                con,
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
                """,
            ).fetchone()
            cached_count = self._exec(con, "SELECT COUNT(*) AS cnt FROM narrative_cache").fetchone()["cnt"]
            leads_count = self._exec(con, "SELECT COUNT(*) AS cnt FROM leads").fetchone()["cnt"]
            jobs_count = self._exec(con, "SELECT COUNT(*) AS cnt FROM generation_jobs").fetchone()["cnt"]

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
            self._exec(
                con,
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
            self._exec(
                con,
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
            row = self._exec(
                con, "SELECT * FROM generation_jobs WHERE job_id = ?", (job_id,)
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
            rows = self._exec(
                con,
                "SELECT job_id FROM generation_jobs WHERE status IN ('queued', 'running') ORDER BY created_at ASC",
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
            self._exec(
                con,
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
            rows = self._exec(
                con, "SELECT * FROM leads ORDER BY created_at DESC LIMIT ?", (limit,)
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

    # --- Accounts, Orders & Entitlements (Fase 4) ---
    def upsert_account(
        self,
        email: str,
        name: str = "",
        company: str = "",
        plan_tier: str | None = None,
        api_key: str | None = None,
    ) -> dict[str, Any]:
        normalized_email = email.strip().lower()
        now = _utc_now()
        with self._connect() as con:
            existing = self._exec(
                con, "SELECT * FROM accounts WHERE email = ?", (normalized_email,)
            ).fetchone()
            if existing:
                next_plan = plan_tier if plan_tier is not None else existing["plan_tier"]
                next_key = api_key if api_key is not None else existing["api_key"]
                next_name = name or existing["name"]
                next_company = company or existing["company"]
                self._exec(
                    con,
                    """
                    UPDATE accounts
                    SET name = ?, company = ?, plan_tier = ?, api_key = ?, updated_at = ?
                    WHERE email = ?
                    """,
                    (next_name, next_company, next_plan, next_key, now, normalized_email),
                )
            else:
                self._exec(
                    con,
                    """
                    INSERT INTO accounts (email, name, company, plan_tier, api_key, active, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, 1, ?, ?)
                    """,
                    (normalized_email, name, company, plan_tier or "free", api_key, now, now),
                )
        return self.get_account_entitlements(normalized_email)

    def create_order(
        self,
        email: str,
        plan: str,
        amount_brl: float,
        provider: str,
        report_id: str | None = None,
        checkout_url: str | None = None,
    ) -> dict[str, Any]:
        order_id = f"ord-{uuid.uuid4().hex[:10]}"
        now = _utc_now()
        normalized_email = email.strip().lower()
        with self._connect() as con:
            self._exec(
                con,
                """
                INSERT INTO orders (
                    order_id, email, plan, report_id, amount_brl, status,
                    provider, checkout_url, created_at, paid_at
                ) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, NULL)
                """,
                (order_id, normalized_email, plan, report_id, amount_brl, provider, checkout_url, now),
            )
        return self.get_order(order_id)  # type: ignore[return-value]

    def get_order(self, order_id: str) -> dict[str, Any] | None:
        with self._connect() as con:
            row = self._exec(con, "SELECT * FROM orders WHERE order_id = ?", (order_id,)).fetchone()
        if not row:
            return None
        return {
            "orderId": row["order_id"],
            "email": row["email"],
            "plan": row["plan"],
            "reportId": row["report_id"],
            "amountBrl": float(row["amount_brl"]),
            "status": row["status"],
            "provider": row["provider"],
            "checkoutUrl": row["checkout_url"],
            "createdAt": row["created_at"],
            "paidAt": row["paid_at"],
        }

    def mark_order_paid(self, order_id: str) -> dict[str, Any] | None:
        now = _utc_now()
        with self._connect() as con:
            self._exec(
                con,
                "UPDATE orders SET status = 'paid', paid_at = ? WHERE order_id = ?",
                (now, order_id),
            )
        return self.get_order(order_id)

    def unlock_report(self, email: str, report_id: str, order_id: str) -> None:
        normalized_email = email.strip().lower()
        now = _utc_now()
        with self._connect() as con:
            self._exec(
                con,
                """
                INSERT INTO report_unlocks (email, report_id, order_id, created_at)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(email, report_id) DO NOTHING
                """,
                (normalized_email, report_id, order_id, now),
            )

    def get_account_entitlements(self, email: str) -> dict[str, Any]:
        normalized_email = email.strip().lower()
        with self._connect() as con:
            acc = self._exec(
                con, "SELECT * FROM accounts WHERE email = ?", (normalized_email,)
            ).fetchone()
            unlocks = self._exec(
                con,
                "SELECT report_id FROM report_unlocks WHERE email = ? ORDER BY created_at DESC",
                (normalized_email,),
            ).fetchall()
            alerts = self._exec(
                con,
                "SELECT * FROM trend_alerts WHERE email = ? AND active = 1 ORDER BY created_at DESC",
                (normalized_email,),
            ).fetchall()

        plan_tier = acc["plan_tier"] if acc else "free"
        raw_key = acc["api_key"] if acc else None
        masked_key = f"{raw_key[:10]}...{raw_key[-4:]}" if raw_key and len(raw_key) > 14 else raw_key

        return {
            "email": normalized_email,
            "name": acc["name"] if acc else "",
            "company": acc["company"] if acc else "",
            "planTier": plan_tier,
            "hasFullCatalogAccess": plan_tier in {"assinatura", "marca-branca", "api"},
            "hasWhiteLabel": plan_tier in {"marca-branca", "api"},
            "hasApiAccess": plan_tier == "api",
            "apiKeyPreview": masked_key,
            "unlockedReportIds": [row["report_id"] for row in unlocks],
            "alerts": [
                {
                    "alertId": row["alert_id"],
                    "email": row["email"],
                    "reportId": row["report_id"],
                    "city": row["city"],
                    "sector": row["sector"],
                    "baselineSign": row["baseline_sign"],
                    "createdAt": row["created_at"],
                }
                for row in alerts
            ],
        }

    # --- Trend Alerts (Fase 4) ---
    def create_alert(
        self, email: str, report_id: str, city: str, sector: str, baseline_sign: str
    ) -> dict[str, Any]:
        alert_id = f"alt-{uuid.uuid4().hex[:8]}"
        now = _utc_now()
        normalized_email = email.strip().lower()
        with self._connect() as con:
            self._exec(
                con,
                """
                INSERT INTO trend_alerts (alert_id, email, report_id, city, sector, baseline_sign, active, created_at)
                VALUES (?, ?, ?, ?, ?, ?, 1, ?)
                """,
                (alert_id, normalized_email, report_id, city, sector, baseline_sign, now),
            )
        return {
            "alertId": alert_id,
            "email": normalized_email,
            "reportId": report_id,
            "city": city,
            "sector": sector,
            "baselineSign": baseline_sign,
            "createdAt": now,
        }

    def list_alerts(self, email: str | None = None) -> list[dict[str, Any]]:
        with self._connect() as con:
            if email:
                rows = self._exec(
                    con,
                    "SELECT * FROM trend_alerts WHERE email = ? AND active = 1 ORDER BY created_at DESC",
                    (email.strip().lower(),),
                ).fetchall()
            else:
                rows = self._exec(
                    con, "SELECT * FROM trend_alerts WHERE active = 1 ORDER BY created_at DESC"
                ).fetchall()
        return [
            {
                "alertId": row["alert_id"],
                "email": row["email"],
                "reportId": row["report_id"],
                "city": row["city"],
                "sector": row["sector"],
                "baselineSign": row["baseline_sign"],
                "createdAt": row["created_at"],
            }
            for row in rows
        ]

    def delete_alert(self, alert_id: str) -> bool:
        with self._connect() as con:
            cur = self._exec(
                con,
                "UPDATE trend_alerts SET active = 0 WHERE alert_id = ? AND active = 1",
                (alert_id,),
            )
        return cur.rowcount > 0

