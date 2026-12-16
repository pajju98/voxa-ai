"""
Configuration module for SmartVoice backend.
Loads settings from environment variables with sensible defaults.
"""

import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent

# Always load backend/.env regardless of working directory
load_dotenv(dotenv_path=BASE_DIR / ".env")


class Settings:
    """Application settings loaded from environment variables."""

    APP_NAME: str = "SmartVoice"
    APP_VERSION: str = "1.0.0"

    # Google Gemini API key (Gemini Developer API / Google AI Studio)
    GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "").strip()

    # Optional Groq API key (free fast Llama 3.3 inference) & Local Ollama settings
    GROQ_API_KEY: str = os.getenv("GROQ_API_KEY", "").strip()
    OLLAMA_URL: str = os.getenv("OLLAMA_URL", "http://localhost:11434").strip()
    OLLAMA_MODEL: str = os.getenv("OLLAMA_MODEL", "").strip()

    # SQLite database URL (always anchored to backend/ even if env uses ./smartvoice.db)
    _raw_db_url: str = os.getenv("DATABASE_URL", "").strip()
    if _raw_db_url.startswith("sqlite:///./"):
        DATABASE_URL: str = f"sqlite:///{(BASE_DIR / _raw_db_url.removeprefix('sqlite:///./')).as_posix()}"
    elif _raw_db_url:
        DATABASE_URL: str = _raw_db_url
    else:
        DATABASE_URL: str = f"sqlite:///{(BASE_DIR / 'smartvoice.db').as_posix()}"

    # How many past messages to include as context when calling the LLM
    MAX_CONTEXT_MESSAGES: int = int(os.getenv("MAX_CONTEXT_MESSAGES", "10"))

    def reload_env(self) -> None:
        """Reload .env values at runtime without restarting the server."""
        load_dotenv(dotenv_path=BASE_DIR / ".env", override=True)
        self.GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
        self.GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip()
        self.OLLAMA_URL = os.getenv("OLLAMA_URL", "http://localhost:11434").strip()
        self.OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "").strip()

    @property
    def ai_configured(self) -> bool:
        """Return True when a cloud or local LLM credential is configured."""
        has_gemini = bool(
            self.GEMINI_API_KEY
            and self.GEMINI_API_KEY != "your_gemini_api_key_here"
        )
        has_groq = bool(self.GROQ_API_KEY)
        has_ollama = bool(self.OLLAMA_MODEL)
        return has_gemini or has_groq or has_ollama


# Singleton instance used throughout the app
settings = Settings()
