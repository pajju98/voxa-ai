"""
GET /api/health & POST /api/settings/api-key — readiness check and safe key setup.
"""

from __future__ import annotations

import logging
import re
from pathlib import Path

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from config import settings
from schemas import HealthResponse
from services.ai_service import ai_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api", tags=["health"])


class ApiKeyUpdateRequest(BaseModel):
    provider: str = Field("gemini", pattern="^(gemini|groq)$")
    api_key: str = Field(..., min_length=8)


@router.get("/health", response_model=HealthResponse)
async def health_check():
    """Return service status and active AI model."""
    if ai_service._cloud_status == "unconfigured":
        ai_service._get_client()
    return HealthResponse(
        status="ok",
        version=settings.APP_VERSION,
        ai_configured=settings.ai_configured or (ai_service._get_local_llm() is not None),
        model=ai_service.active_model_name,
        ai_status=ai_service.cloud_status,
    )


@router.post("/settings/api-key")
async def save_api_key(body: ApiKeyUpdateRequest):
    """
    Save a GEMINI_API_KEY or GROQ_API_KEY into backend/.env (never returned to client),
    reload runtime settings, and report connection status.
    """
    env_var = "GEMINI_API_KEY" if body.provider == "gemini" else "GROQ_API_KEY"
    clean_key = body.api_key.strip()
    env_path = Path(__file__).resolve().parent.parent / ".env"

    try:
        content = env_path.read_text(encoding="utf-8") if env_path.exists() else ""
        pattern = re.compile(rf"^{env_var}=.*$", re.MULTILINE)
        if pattern.search(content):
            updated = pattern.sub(f"{env_var}={clean_key}", content)
        else:
            sep = "\n" if content and not content.endswith("\n") else ""
            updated = f"{content}{sep}{env_var}={clean_key}\n"
        env_path.write_text(updated, encoding="utf-8")

        settings.reload_env()
        ai_service._client = None
        ai_service._failed_auth_key = ""
        ai_service._get_client()

        # Quick live ping so user gets immediate feedback
        test_reply = await ai_service.generate_response("Say OK in one word.")
        is_ready = ai_service.cloud_status == "ready"
        return {
            "saved": True,
            "ai_status": ai_service.cloud_status,
            "verified": is_ready,
            "message": (
                f"{body.provider.capitalize()} API connected and verified!"
                if is_ready
                else "Key saved to backend/.env, but the provider rejected authentication (using SmartVoice fallback)."
            ),
            "sample_ok": bool(test_reply),
        }
    except Exception as exc:
        logger.error("Failed to save API key: %s", exc)
        raise HTTPException(status_code=500, detail="Could not update backend configuration.")
