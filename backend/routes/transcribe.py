"""
POST /api/transcribe — Hybrid Server Speech-to-Text endpoint.
POST /api/listen-local — Direct host microphone VAD capture fallback (for sandboxed webviews).
1. Decodes & normalizes 16-bit PCM WAV directly via numpy (bypasses PyAV container issues).
2. Uses local neural Faster-Whisper (tiny.en) with SmartVoice prompt biasing.
3. Falls back to SpeechRecognition (Google Speech API) if needed.
4. Applies intelligent typo/homophone correction before returning text.
"""

from __future__ import annotations

import asyncio
import io
import logging
import os
import subprocess
import threading
import time
import wave
from typing import Optional

import numpy as np
import speech_recognition as sr
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from pydantic import BaseModel

from services.nlp_service import nlp_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api", tags=["transcribe"])

_whisper_model = None
_whisper_failed = False
_local_stop_event = threading.Event()
_local_capture_lock = threading.Lock()

INITIAL_PROMPT = "Voice command for assistant."

HALLUCINATIONS = {
    "thank you",
    "thanks for watching",
    "thank you for watching",
    "you",
    "bye",
    "bye.",
    "subtitles by",
    "mbc",
    ".",
}


def _get_whisper_model():
    global _whisper_model, _whisper_failed
    if _whisper_model is not None:
        return _whisper_model
    if _whisper_failed:
        return None
    try:
        from faster_whisper import WhisperModel

        logger.info("Loading local Faster-Whisper model (base.en)...")
        _whisper_model = WhisperModel("base.en", device="cpu", compute_type="int8")
        logger.info("Faster-Whisper model ready.")
        return _whisper_model
    except Exception as exc:
        logger.warning("Faster-Whisper unavailable (%s); using Google STT fallback.", exc)
        _whisper_failed = True
        return None


def _normalize_float_audio(samples_norm: np.ndarray, framerate: int) -> tuple[Optional[np.ndarray], Optional[bytes], float, float]:
    """Normalize a 1D float32 [-1..1] audio vector and encode 16kHz WAV bytes."""
    if len(samples_norm) == 0:
        return None, None, 0.0, 0.0

    # Remove DC offset
    samples_norm = samples_norm - float(np.mean(samples_norm))
    rms = float(np.sqrt(np.mean(samples_norm ** 2)))
    peak = float(np.max(np.abs(samples_norm)))

    # Digital silence / pure ambient noise floor guard (Realtek room floor is ~0.00003)
    if peak < 0.00010 and rms < 0.000035:
        return None, None, rms, peak

    # Normalize quiet laptop/headset mics cleanly up to ~0.65 peak
    if peak < 0.45:
        gain = min(0.65 / peak, 150.0)
        samples_norm = np.clip(samples_norm * gain, -1.0, 1.0)

    if framerate != 16000 and len(samples_norm) > 1:
        new_len = max(1, int(len(samples_norm) * 16000 / framerate))
        audio_16k = np.interp(
            np.linspace(0, len(samples_norm) - 1, new_len),
            np.arange(len(samples_norm)),
            samples_norm,
        ).astype(np.float32)
    else:
        audio_16k = samples_norm.astype(np.float32)

    pcm16 = (audio_16k * 32767.0).astype(np.int16)
    out = io.BytesIO()
    with wave.open(out, "wb") as wf_out:
        wf_out.setnchannels(1)
        wf_out.setsampwidth(2)
        wf_out.setframerate(16000)
        wf_out.writeframes(pcm16.tobytes())

    return audio_16k, out.getvalue(), rms, peak


def _decode_and_normalize_wav(
    raw_bytes: bytes,
) -> tuple[Optional[np.ndarray], Optional[bytes], float, float, int]:
    """Decode WAV bytes to normalized 16kHz float32 ndarray + WAV bytes."""
    try:
        with wave.open(io.BytesIO(raw_bytes), "rb") as wf:
            n_channels = wf.getnchannels()
            sampwidth = wf.getsampwidth()
            framerate = wf.getframerate()
            frames = wf.readframes(wf.getnframes())

        if sampwidth != 2 or not frames:
            return None, raw_bytes, 0.01, 0.01, 16000

        samples = np.frombuffer(frames, dtype=np.int16).astype(np.float32)
        if n_channels > 1:
            samples = samples.reshape(-1, n_channels).mean(axis=1)

        audio_16k, norm_bytes, rms, peak = _normalize_float_audio(samples / 32768.0, framerate)
        return audio_16k, norm_bytes, rms, peak, framerate
    except Exception as exc:
        logger.debug("WAV decode skipped (%s); trying raw SpeechRecognition fallback", exc)
        return None, raw_bytes, 0.01, 0.01, 16000


def _is_windows_mic_muted() -> bool:
    """Check if Windows default capture microphone endpoint is muted (hardware/mixer mute)."""
    if os.name != "nt":
        return False
    ps = r'''
$code = @'
using System;
using System.Runtime.InteropServices;
public class MicMuteCheck {
    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator {
        int EnumAudioEndpoints(int dataFlow, int dwStateMask, out IntPtr ppDevices);
        int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppEndpoint);
    }
    [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice {
        int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
    }
    [Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioEndpointVolume {
        int f1(); int f2(); int f3(); int f4(); int f5(); int f6(); int f7(); int f8(); int f9(); int f10(); int f11(); int f12();
        int GetMute([MarshalAs(UnmanagedType.Bool)] out bool pbMute);
    }
    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    class MMDeviceEnumerator {}
    public static bool IsMuted() {
        var e = (IMMDeviceEnumerator)(new MMDeviceEnumerator());
        IMMDevice d; e.GetDefaultAudioEndpoint(1, 0, out d);
        object vObj; Guid g = typeof(IAudioEndpointVolume).GUID;
        d.Activate(ref g, 23, IntPtr.Zero, out vObj);
        bool m; ((IAudioEndpointVolume)vObj).GetMute(out m);
        return m;
    }
}
'@
Add-Type -Language CSharp -TypeDefinition $code
[MicMuteCheck]::IsMuted()
'''
    try:
        res = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True, timeout=4)
        return res.stdout.strip().lower() == "true"
    except Exception:
        return False


class TranscribeResponse(BaseModel):
    text: str
    raw_text: str = ""
    engine: str = "whisper"
    status: str = "ok"


class LocalListenRequest(BaseModel):
    language: str = "en-US"
    max_seconds: float = 9.0


def _run_transcription(
    audio_16k: Optional[np.ndarray],
    norm_bytes: bytes,
    rms: float,
    peak: float,
    language: str,
) -> TranscribeResponse:
    """Shared Whisper + Google STT + NLP typo-correction pipeline."""
    raw_text = ""
    engine_used = "whisper"

    whisper = _get_whisper_model()
    if whisper is not None and audio_16k is not None:
        try:
            segments, _info = whisper.transcribe(
                audio_16k,
                beam_size=1,
                vad_filter=False,
                condition_on_previous_text=False,
                no_speech_threshold=0.75,
                initial_prompt=INITIAL_PROMPT,
            )
            raw_text = " ".join(seg.text.strip() for seg in segments).strip()
            if raw_text.lower().strip(".!? ") in HALLUCINATIONS and rms < 0.001:
                raw_text = ""
        except Exception as exc:
            logger.warning("Whisper transcription failed (%s); falling back to Google STT.", exc)

    # Only try Google STT if Whisper is unavailable or real vocal energy was captured
    if not raw_text and (whisper is None or rms >= 0.0005):
        engine_used = "google"
        recognizer = sr.Recognizer()
        try:
            with sr.AudioFile(io.BytesIO(norm_bytes)) as source:
                audio_data = recognizer.record(source)
            raw_text = (recognizer.recognize_google(audio_data, language=language) or "").strip()
        except sr.UnknownValueError:
            logger.info("STT [google] no_speech (rms=%.6f, peak=%.6f)", rms, peak)
            return TranscribeResponse(text="", engine=engine_used, status="no_speech")
        except sr.RequestError as exc:
            logger.warning("Google Speech backend request error: %s", exc)
            if whisper is None:
                raise HTTPException(
                    status_code=503,
                    detail="Speech recognition service is temporarily unreachable.",
                )
        except Exception as exc:
            logger.error("Unexpected audio transcription error: %s", exc, exc_info=True)
            raise HTTPException(
                status_code=400,
                detail="Audio format not recognized. Please try speaking again.",
            )

    if not raw_text:
        logger.info("STT [%s] empty result (rms=%.6f, peak=%.6f)", engine_used, rms, peak)
        return TranscribeResponse(text="", engine=engine_used, status="no_speech")

    corrected, _changes = nlp_service.normalize_and_correct(raw_text)
    logger.info(
        "Transcribed [%s] (rms=%.5f, peak=%.5f): %r -> %r",
        engine_used,
        rms,
        peak,
        raw_text,
        corrected,
    )
    return TranscribeResponse(
        text=corrected or raw_text,
        raw_text=raw_text,
        engine=engine_used,
        status="ok",
    )


@router.post("/transcribe", response_model=TranscribeResponse)
async def transcribe_audio(
    audio: UploadFile = File(...),
    language: str = Form("en-US"),
):
    """Transcribe uploaded WAV microphone audio cleanly."""
    raw_bytes = await audio.read()
    if not raw_bytes or len(raw_bytes) < 100:
        logger.info("POST /api/transcribe rejected empty upload (%d bytes)", len(raw_bytes or b""))
        return TranscribeResponse(text="", status="no_speech")

    audio_16k, norm_bytes, rms, peak, sr_hz = _decode_and_normalize_wav(raw_bytes)
    logger.info(
        "POST /api/transcribe bytes=%d sr=%d rms=%.6f peak=%.6f",
        len(raw_bytes),
        sr_hz,
        rms,
        peak,
    )
    if norm_bytes is None:
        if rms < 0.00002 and _is_windows_mic_muted():
            logger.warning("POST /api/transcribe detected Windows microphone is muted.")
            return TranscribeResponse(text="", engine="mic", status="mic_muted")
        return TranscribeResponse(text="", status="no_speech")

    return _run_transcription(audio_16k, norm_bytes, rms, peak, language)


def _record_local_microphone_blocking(max_seconds: float) -> tuple[Optional[np.ndarray], bool]:
    """Capture from Windows host default microphone with adaptive baseline VAD."""
    import sounddevice as sd

    sample_rate = 16000
    chunk_samples = 1600  # 100 ms chunks
    chunks: list[np.ndarray] = []
    baseline_rms: list[float] = []
    speech_detected = False
    last_voice_ts = time.monotonic()
    start_ts = time.monotonic()

    _local_stop_event.clear()

    with sd.InputStream(samplerate=sample_rate, channels=1, dtype="float32", blocksize=chunk_samples) as stream:
        while True:
            if _local_stop_event.is_set():
                break
            data, _overflowed = stream.read(chunk_samples)
            mono = data[:, 0].copy()
            chunks.append(mono)

            now = time.monotonic()
            elapsed = now - start_ts
            rms = float(np.sqrt(np.mean(mono ** 2)))

            if len(baseline_rms) < 3:
                baseline_rms.append(rms)
            noise_floor = max(float(np.mean(baseline_rms)), 2e-5)
            threshold = max(noise_floor * 3.0, 0.0003)

            if rms > threshold and elapsed >= 0.15:
                speech_detected = True
                last_voice_ts = now

            if speech_detected and (now - last_voice_ts) >= 1.25 and elapsed >= 1.2:
                break
            if not speech_detected and elapsed >= min(max_seconds, 6.5):
                break
            if elapsed >= max_seconds:
                break

    if not chunks:
        return None, False
    return np.concatenate(chunks).astype(np.float32), speech_detected


@router.post("/listen-local/stop")
async def stop_local_listen():
    """Stop active host microphone capture immediately."""
    _local_stop_event.set()
    return {"status": "stopping"}


@router.post("/listen-local", response_model=TranscribeResponse)
async def listen_local_microphone(payload: LocalListenRequest):
    """
    Capture speech directly from the host Windows microphone (sounddevice) and transcribe.
    Used automatically when browser getUserMedia returns digital silence in IDE/webview panes.
    """
    if not _local_capture_lock.acquire(blocking=False):
        return TranscribeResponse(text="", engine="host-mic", status="busy")

    try:
        audio_raw, speech_detected = await asyncio.to_thread(_record_local_microphone_blocking, payload.max_seconds)
        if audio_raw is None or len(audio_raw) < 1600 or not speech_detected:
            muted = await asyncio.to_thread(_is_windows_mic_muted)
            if muted:
                logger.warning("POST /api/listen-local detected Windows microphone is muted.")
                return TranscribeResponse(text="", engine="host-mic", status="mic_muted")
            logger.info("POST /api/listen-local fast no_speech (speech_detected=%s)", speech_detected)
            return TranscribeResponse(text="", engine="host-mic", status="no_speech")

        audio_16k, norm_bytes, rms, peak = _normalize_float_audio(audio_raw, 16000)
        logger.info("POST /api/listen-local samples=%d rms=%.6f peak=%.6f", len(audio_raw), rms, peak)
        if norm_bytes is None:
            return TranscribeResponse(text="", engine="host-mic", status="no_speech")

        res = _run_transcription(audio_16k, norm_bytes, rms, peak, payload.language)
        return TranscribeResponse(
            text=res.text,
            raw_text=res.raw_text,
            engine=f"host-{res.engine}",
            status=res.status,
        )
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("Local mic capture failed: %s", exc, exc_info=True)
        raise HTTPException(status_code=500, detail=f"Host microphone error: {exc}")
    finally:
        _local_capture_lock.release()
