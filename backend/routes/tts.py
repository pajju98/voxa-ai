"""
POST /api/tts — Neural Text-to-Speech endpoint.
1. Uses Microsoft Edge Neural TTS (edge-tts) for natural Siri/Google-like voice MP3.
2. Falls back offline to Windows System.Speech Synthesizer WAV if internet is unavailable.
"""

from __future__ import annotations

import logging
import os
import re
import subprocess
import tempfile
from typing import Optional

from fastapi import APIRouter, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api", tags=["tts"])

DEFAULT_EDGE_VOICE = "en-US-AriaNeural"
AVAILABLE_EDGE_VOICES = [
    "en-US-AriaNeural",
    "en-US-JennyNeural",
    "en-US-GuyNeural",
    "en-IN-NeerjaNeural",
    "en-IN-PrabhatNeural",
    "en-GB-SoniaNeural",
]


class TTSRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=3000)
    voice: Optional[str] = None
    rate: float = Field(default=1.0, ge=0.5, le=2.0)


def _clean_text_for_speech(text: str) -> str:
    """Strip markdown symbols and raw URLs so spoken output sounds natural."""
    cleaned = re.sub(r"```[\s\S]*?```", " code snippet omitted. ", text)
    cleaned = re.sub(r"`([^`]+)`", r"\1", cleaned)
    cleaned = re.sub(r"\[([^\]]+)\]\([^\)]+\)", r"\1", cleaned)
    cleaned = re.sub(r"https?://\S+", "", cleaned)
    cleaned = re.sub(r"[#*_~>•|]", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned[:2200]


def _resolve_edge_voice(voice: Optional[str]) -> str:
    if not voice:
        return DEFAULT_EDGE_VOICE
    v = voice.strip()
    if v in AVAILABLE_EDGE_VOICES or ("Neural" in v and "-" in v):
        return v
    low = v.lower()
    if "india" in low or "ravi" in low or "heera" in low or "neerja" in low:
        return "en-IN-NeerjaNeural"
    if "uk" in low or "british" in low or "hazel" in low or "george" in low:
        return "en-GB-SoniaNeural"
    if "male" in low or "david" in low or "mark" in low or "guy" in low:
        return "en-US-GuyNeural"
    return DEFAULT_EDGE_VOICE


def _windows_sapi_wav(text: str, rate: float) -> Optional[bytes]:
    """Offline Windows System.Speech WAV fallback."""
    if os.name != "nt":
        return None
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
            tmp_path = tmp.name
        # SAPI rate is -10..10
        sapi_rate = max(-6, min(6, int(round((rate - 1.0) * 6))))
        safe_txt = text.replace("'", "''")
        ps_cmd = (
            "Add-Type -AssemblyName System.Speech; "
            "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
            f"$s.Rate = {sapi_rate}; "
            f"$s.SetOutputToWaveFile('{tmp_path}'); "
            f"$s.Speak('{safe_txt}'); "
            "$s.Dispose()"
        )
        res = subprocess.run(
            ["powershell", "-NoProfile", "-Command", ps_cmd],
            capture_output=True,
            timeout=15,
        )
        if res.returncode == 0 and os.path.exists(tmp_path):
            with open(tmp_path, "rb") as f:
                data = f.read()
            if len(data) > 44:
                return data
    except Exception as exc:
        logger.warning("Windows SAPI TTS fallback failed: %s", exc)
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass
    return None


@router.get("/tts/voices")
async def list_tts_voices():
    """Return curated natural voices supported by server TTS."""
    return {"voices": AVAILABLE_EDGE_VOICES}


@router.post("/tts")
async def synthesize_speech(payload: TTSRequest):
    """Synthesize natural spoken audio (MP3 via Edge-TTS, or offline WAV fallback)."""
    clean_text = _clean_text_for_speech(payload.text)
    if not clean_text:
        raise HTTPException(status_code=400, detail="Nothing speakable in text.")

    edge_voice = _resolve_edge_voice(payload.voice)
    rate_pct = int(round((payload.rate - 1.0) * 100))
    rate_str = f"{rate_pct:+d}%"

    # 1. Neural Edge-TTS (cloud)
    try:
        import edge_tts

        communicate = edge_tts.Communicate(clean_text, voice=edge_voice, rate=rate_str)
        audio_chunks = bytearray()
        async for chunk in communicate.stream():
            if chunk.get("type") == "audio" and chunk.get("data"):
                audio_chunks.extend(chunk["data"])

        if len(audio_chunks) > 256:
            logger.info("TTS [edge-tts:%s] %d chars -> %d bytes", edge_voice, len(clean_text), len(audio_chunks))
            return Response(content=bytes(audio_chunks), media_type="audio/mpeg")
    except Exception as exc:
        logger.warning("Edge-TTS failed (%s); falling back to offline Windows SAPI.", exc)

    # 2. Offline Windows SAPI WAV fallback
    wav_bytes = _windows_sapi_wav(clean_text, payload.rate)
    if wav_bytes:
        logger.info("TTS [windows-sapi] %d chars -> %d bytes", len(clean_text), len(wav_bytes))
        return Response(content=wav_bytes, media_type="audio/wav")

    raise HTTPException(status_code=503, detail="Speech synthesis is unavailable right now.")
