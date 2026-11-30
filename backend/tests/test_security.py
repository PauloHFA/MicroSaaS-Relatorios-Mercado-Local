"""Testes de segurança (Item 1): JWT/Magic Link, Admin Key, Stripe HMAC e Rate Limiting."""

from __future__ import annotations

import hashlib
import hmac
import json
from pathlib import Path
import time

from fastapi.testclient import TestClient

from backend.config import FACTS_PATH, Settings
from backend.main import create_app


def _secure_settings(
    tmp_path: Path,
    admin_key: str = "super-secret-admin",
    stripe_wh_secret: str = "whsec_test_12345",
    expensive_limit: int = 20,
) -> Settings:
    return Settings(
        facts_path=FACTS_PATH,
        db_path=tmp_path / "sec.db",
        llm_provider="deterministic",
        jwt_secret="jwt-secret-for-unit-tests",
        admin_api_key=admin_key,
        stripe_webhook_secret=stripe_wh_secret,
        rate_limit_per_minute=100,
        expensive_rate_limit_per_minute=expensive_limit,
    )


def test_magic_link_jwt_session_flow(tmp_path: Path) -> None:
    client = TestClient(create_app(settings=_secure_settings(tmp_path)))

    req = client.post("/api/auth/request-link", json={"email": "contadora@escritorio.com.br"})
    assert req.status_code == 200
    magic_token = req.json()["magicToken"]

    verified = client.post("/api/auth/verify", json={"token": magic_token})
    assert verified.status_code == 200
    access_token = verified.json()["accessToken"]

    # Acesso autenticado ao perfil
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {access_token}"})
    assert me.status_code == 200
    assert me.json()["email"] == "contadora@escritorio.com.br"

    # Sem token ou token inválido -> 401
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/auth/me", headers={"Authorization": "Bearer invalido.token.aqui"}).status_code == 401


def test_admin_api_key_protects_operational_endpoints(tmp_path: Path) -> None:
    client = TestClient(create_app(settings=_secure_settings(tmp_path, admin_key="adm-key-999")))

    assert client.get("/api/metrics").status_code == 401
    assert client.get("/api/leads").status_code == 401
    assert client.get("/api/metrics", headers={"X-Admin-Key": "errada"}).status_code == 403

    ok = client.get("/api/metrics", headers={"X-Admin-Key": "adm-key-999"})
    assert ok.status_code == 200
    assert "dailyBudget" in ok.json()


def test_stripe_webhook_hmac_validation_and_manual_confirm_block(tmp_path: Path) -> None:
    secret = "whsec_live_test_secret"
    app = create_app(settings=_secure_settings(tmp_path, stripe_wh_secret=secret))
    client = TestClient(app)

    # Cria pedido marcado como provider="stripe" no storage
    order = app.state.storage.create_order(
        email="franquia@empresa.com",
        plan="assinatura",
        amount_brl=149.0,
        provider="stripe",
        report_id=None,
    )
    order_id = order["orderId"]

    # Confirmação manual aberta deve ser bloqueada com 403 para pedidos Stripe
    manual = client.post(f"/api/checkout/{order_id}/confirm")
    assert manual.status_code == 403

    # Webhook com assinatura inválida deve retornar 400
    payload = json.dumps(
        {
            "type": "checkout.session.completed",
            "data": {"object": {"metadata": {"order_id": order_id}}},
        }
    ).encode("utf-8")
    bad_wh = client.post(
        "/api/webhooks/stripe",
        content=payload,
        headers={"Stripe-Signature": "t=123,v1=deadbeef"},
    )
    assert bad_wh.status_code == 400

    # Webhook com assinatura HMAC-SHA256 válida confirma o pedido e libera o plano
    ts = str(int(time.time()))
    sig = hmac.new(secret.encode("utf-8"), f"{ts}.".encode("utf-8") + payload, hashlib.sha256).hexdigest()
    good_wh = client.post(
        "/api/webhooks/stripe",
        content=payload,
        headers={"Stripe-Signature": f"t={ts},v1={sig}"},
    )
    assert good_wh.status_code == 200
    assert good_wh.json()["handled"] is True

    ent = client.get("/api/account/entitlements?email=franquia@empresa.com").json()
    assert ent["planTier"] == "assinatura"
    assert ent["hasFullCatalogAccess"] is True


def test_rate_limiter_enforces_429_on_expensive_routes(tmp_path: Path) -> None:
    client = TestClient(create_app(settings=_secure_settings(tmp_path, expensive_limit=2)))

    r1 = client.post("/api/reports/campina-grande-padarias/generate")
    r2 = client.post("/api/reports/campina-grande-padarias/generate")
    r3 = client.post("/api/reports/campina-grande-padarias/generate")

    assert r1.status_code == 200
    assert r2.status_code == 200
    assert r3.status_code == 429
    assert "Retry-After" in r3.headers


def test_observability_request_id_json_formatter_and_pg_adapter(tmp_path: Path) -> None:
    import logging
    from backend.observability import JsonLogFormatter
    from backend.storage import adapt_sql_for_postgres

    client = TestClient(create_app(settings=_secure_settings(tmp_path)))

    # Gera X-Request-ID automaticamente e também propaga ID enviado pelo cliente
    auto = client.get("/api/health")
    assert auto.status_code == 200
    assert auto.headers["X-Request-ID"].startswith("req-")
    assert auto.json()["storageEngine"] == "sqlite"

    custom = client.get("/api/health", headers={"X-Request-ID": "trace-abc-123"})
    assert custom.headers["X-Request-ID"] == "trace-abc-123"

    # Formatter gera JSON estruturado válido
    fmt = JsonLogFormatter()
    rec = logging.LogRecord("mercado_local", logging.INFO, "", 0, "http_request", (), None)
    rec.request_id = "trace-abc-123"
    rec.status_code = 200
    parsed = json.loads(fmt.format(rec))
    assert parsed["request_id"] == "trace-abc-123"
    assert parsed["status_code"] == 200

    # Conversão SQLite -> PostgreSQL
    pg_sql = adapt_sql_for_postgres("SELECT * FROM leads WHERE id = ? AND plan = ?")
    assert pg_sql == "SELECT * FROM leads WHERE id = %s AND plan = %s"
    assert "SERIAL PRIMARY KEY" in adapt_sql_for_postgres("id INTEGER PRIMARY KEY AUTOINCREMENT")
