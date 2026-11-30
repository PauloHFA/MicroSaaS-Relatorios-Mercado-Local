"""Camada de segurança (Item 1): JWT HS256, Admin Key, Stripe Webhook HMAC e Rate Limiting."""

from __future__ import annotations

import base64
from collections import defaultdict, deque
import hashlib
import hmac
import json
import time
from typing import Any

from fastapi import HTTPException, Request

from backend.config import Settings


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(segment: str) -> bytes:
    padding = "=" * (-len(segment) % 4)
    return base64.urlsafe_b64decode(segment + padding)


def create_jwt(payload: dict[str, Any], secret: str, ttl_seconds: int = 86_400) -> str:
    """Emite um JWT HS256 compatível com RFC 7519 usando apenas biblioteca padrão."""
    now = int(time.time())
    header = {"alg": "HS256", "typ": "JWT"}
    body = {**payload, "iat": now, "exp": now + ttl_seconds}

    head_b64 = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    body_b64 = _b64url_encode(json.dumps(body, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{head_b64}.{body_b64}".encode("ascii")
    sig = hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
    return f"{head_b64}.{body_b64}.{_b64url_encode(sig)}"


def verify_jwt(token: str, secret: str) -> dict[str, Any]:
    """Valida assinatura HS256 e expiração do JWT; lança ValueError se inválido."""
    parts = token.split(".")
    if len(parts) != 3:
        raise ValueError("Token JWT malformado.")

    head_b64, body_b64, sig_b64 = parts
    signing_input = f"{head_b64}.{body_b64}".encode("ascii")
    expected_sig = hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
    try:
        provided_sig = _b64url_decode(sig_b64)
        payload = json.loads(_b64url_decode(body_b64).decode("utf-8"))
    except Exception as exc:
        raise ValueError("Falha ao decodificar token JWT.") from exc

    if not hmac.compare_digest(expected_sig, provided_sig):
        raise ValueError("Assinatura JWT inválida.")

    exp = payload.get("exp")
    if not isinstance(exp, int) or int(time.time()) > exp:
        raise ValueError("Token JWT expirado.")

    return payload


def extract_bearer_user(request: Request, settings: Settings) -> dict[str, Any]:
    auth = request.headers.get("Authorization", "")
    if not auth.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Token Bearer ausente.")
    token = auth[7:].strip()
    try:
        payload = verify_jwt(token, settings.jwt_secret)
    except ValueError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    if payload.get("purpose") != "session":
        raise HTTPException(status_code=401, detail="Tipo de token inválido para sessão.")
    return payload


def verify_admin_key(request: Request, settings: Settings) -> None:
    """Exige X-Admin-Key quando ADMIN_API_KEY está configurada."""
    if not settings.admin_api_key:
        return
    provided = request.headers.get("X-Admin-Key", "").strip()
    if not provided:
        raise HTTPException(status_code=401, detail="Cabeçalho X-Admin-Key obrigatório.")
    if not hmac.compare_digest(provided, settings.admin_api_key):
        raise HTTPException(status_code=403, detail="Chave administrativa inválida.")


def verify_stripe_signature(
    payload: bytes,
    sig_header: str,
    webhook_secret: str,
    tolerance_seconds: int = 300,
) -> bool:
    """Valida cabeçalho Stripe-Signature (t=...,v1=...) com HMAC-SHA256 e proteção anti-replay."""
    if not sig_header or not webhook_secret:
        return False

    timestamp_str: str | None = None
    signatures: list[str] = []
    for part in sig_header.split(","):
        key, _, val = part.strip().partition("=")
        if key == "t":
            timestamp_str = val
        elif key == "v1":
            signatures.append(val)

    if not timestamp_str or not signatures:
        return False
    try:
        ts = int(timestamp_str)
    except ValueError:
        return False

    if abs(int(time.time()) - ts) > tolerance_seconds:
        return False

    signed_payload = f"{timestamp_str}.".encode("utf-8") + payload
    expected = hmac.new(webhook_secret.encode("utf-8"), signed_payload, hashlib.sha256).hexdigest()
    return any(hmac.compare_digest(expected, sig) for sig in signatures)


class SlidingWindowRateLimiter:
    """Rate limiter em memória por (ip, bucket) com janela deslizante de 60 segundos."""

    def __init__(self, window_seconds: int = 60) -> None:
        self.window_seconds = window_seconds
        self._hits: dict[tuple[str, str], deque[float]] = defaultdict(deque)

    def check(self, client_key: str, bucket: str, limit: int) -> tuple[bool, int]:
        now = time.monotonic()
        cutoff = now - self.window_seconds
        dq = self._hits[(client_key, bucket)]
        while dq and dq[0] <= cutoff:
            dq.popleft()

        if len(dq) >= limit:
            retry_after = max(1, int(self.window_seconds - (now - dq[0])))
            return False, retry_after

        dq.append(now)
        return True, 0
