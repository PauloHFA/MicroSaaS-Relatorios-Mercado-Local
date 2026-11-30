"""Despacho de notificações de alertas de mudança de tendência (Item 2)."""

from __future__ import annotations

import logging
from typing import Any

import httpx

logger = logging.getLogger("mercado_local.notifications")


def dispatch_trend_alerts(
    triggered_alerts: list[dict[str, Any]],
    webhook_url: str = "",
) -> dict[str, Any]:
    """Envia alertas disparados via webhook externo (se configurado) ou registra em log estruturado."""
    if not triggered_alerts:
        return {"dispatched": 0, "channel": "none", "delivered": True}

    if webhook_url.strip():
        try:
            response = httpx.post(
                webhook_url.strip(),
                json={
                    "event": "trend_alerts_triggered",
                    "count": len(triggered_alerts),
                    "alerts": triggered_alerts,
                },
                timeout=15.0,
            )
            response.raise_for_status()
            return {"dispatched": len(triggered_alerts), "channel": "webhook", "delivered": True}
        except Exception as exc:  # noqa: BLE001
            logger.warning("Falha ao enviar alertas para webhook: %s", exc)
            return {
                "dispatched": len(triggered_alerts),
                "channel": "webhook_failed_fallback_log",
                "delivered": False,
                "error": str(exc),
            }

    for alert in triggered_alerts:
        logger.info("ALERTA DE TENDENCIA: %s (%s)", alert.get("message"), alert.get("email"))
    return {"dispatched": len(triggered_alerts), "channel": "log", "delivered": True}
