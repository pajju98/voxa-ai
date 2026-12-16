"""
SmartVoice — FastAPI application entry point.
"""

import logging
import sys
from contextlib import asynccontextmanager
from pathlib import Path

# Ensure backend directory is on sys.path even if launched from project root
BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from config import settings
from database import init_db
from routes import (
    chat_router,
    conversations_router,
    search_router,
    health_router,
    transcribe_router,
    tts_router,
)

# ── Logging ──────────────────────────────────────────────────────────────────
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s  %(levelname)-8s  %(name)s — %(message)s",
)
logger = logging.getLogger(__name__)


# ── Lifespan (startup / shutdown) ────────────────────────────────────────────
@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Initialise DB and warm up Whisper STT + local Qwen2.5 LLM in background."""
    import threading
    from routes.transcribe import _get_whisper_model
    from services.ai_service import ai_service

    logger.info("Starting %s v%s …", settings.APP_NAME, settings.APP_VERSION)
    init_db()
    logger.info("Database tables ready.")

    def _warmup_models():
        _get_whisper_model()
        ai_service._get_local_llm()
        if settings.ai_configured:
            try:
                client = ai_service._get_client()
                if client:
                    ai_service._call_gemini(client, "hi")
            except Exception as exc:
                err_str = str(exc)
                if "401" in err_str or "UNAUTHENTICATED" in err_str or "API key not valid" in err_str:
                    ai_service._failed_auth_key = settings.GEMINI_API_KEY
                    ai_service._cloud_status = "local_ready" if ai_service._local_llm else "auth_error"

    threading.Thread(target=_warmup_models, daemon=True).start()
    yield
    logger.info("Shutting down %s.", settings.APP_NAME)


# ── App ──────────────────────────────────────────────────────────────────────
app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="SmartVoice AI Voice Assistant Backend",
    lifespan=lifespan,
)

# ── CORS ─────────────────────────────────────────────────────────────────────
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ── Global error handler ────────────────────────────────────────────────────
@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    """Catch-all so the server never returns a raw traceback."""
    logger.error("Unhandled error on %s %s: %s", request.method, request.url, exc, exc_info=True)
    return JSONResponse(
        status_code=500,
        content={"error": "Internal server error", "detail": "An unexpected error occurred."},
    )


# ── Routers ──────────────────────────────────────────────────────────────────
app.include_router(health_router)
app.include_router(chat_router)
app.include_router(conversations_router)
app.include_router(search_router)
app.include_router(transcribe_router)
app.include_router(tts_router)


# ── Dev entrypoint ───────────────────────────────────────────────────────────
if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=8000,
        reload=False,
    )
