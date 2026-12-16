"""
AI service — Multi-Provider LLM Engine:
  1. Google Gemini 3.8 Flash (google-genai SDK, when valid GEMINI_API_KEY is set)
  2. Groq Cloud / Local Ollama (when configured)
  3. Built-in Local Neural LLM (Qwen2.5-1.5B-Instruct via llama-cpp-python, 100% free & offline)
  4. Typo-aware Wikipedia + Live Web Search fallback
"""

from __future__ import annotations

import asyncio
import logging
import os
import random
import re
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx

from config import settings
from services.nlp_service import nlp_service
from services.wikipedia_service import wikipedia_service

logger = logging.getLogger(__name__)

SYSTEM_PROMPT = (
    "You are SmartVoice, an intelligent, natural Siri and Google Assistant-style AI voice assistant. "
    "Automatically understand and mentally correct any spelling mistakes or speech-recognition errors in the user's message. "
    "Give direct, accurate, well-structured answers that look clean in chat and sound natural when spoken aloud. "
    "Keep explanations concise and helpful unless the user asks for full detail or code. "
    "Use previous conversation turns to understand follow-up questions like 'give an example' or 'explain simply'. "
    "NEVER claim you opened an application, website, file, or performed a system command—if you are answering as text, state honestly that you can answer questions or ask the user to name a supported app or website. "
    "When search results are provided, base your answer on those live facts and never invent sources."
)

LOCAL_MODEL_REPO = "Qwen/Qwen2.5-1.5B-Instruct-GGUF"
LOCAL_MODEL_FILE = "qwen2.5-1.5b-instruct-q4_k_m.gguf"
LOCAL_MODELS_DIR = Path(__file__).resolve().parent.parent / "models"

JOKES = [
    "Why do programmers prefer dark mode? Because light attracts bugs!",
    "There are 10 types of people in the world: those who understand binary, and those who don't.",
    "Why did the JavaScript developer wear glasses? Because they didn't C#!",
    "Why was the computer cold? It left its Windows open!",
    "A SQL query walks into a bar, walks up to two tables, and asks: 'Can I join you?'",
]


class AIService:
    """Multi-provider LLM engine with built-in local Qwen2.5-1.5B-Instruct neural model."""

    PRIMARY_MODEL = "gemini-3.8-flash"

    def __init__(self) -> None:
        self._client = None
        self._configured_key: str = ""
        self._failed_auth_key: str = ""
        self._cloud_status: str = "unconfigured"
        self._local_llm = None
        self._local_llm_failed = False

    # ── Local GGUF Model (Qwen2.5-1.5B-Instruct) ─────────────────────────

    def _get_local_llm(self):
        """Load local Qwen2.5-1.5B-Instruct GGUF model via llama-cpp-python."""
        if self._local_llm is not None:
            return self._local_llm
        if self._local_llm_failed:
            return None

        try:
            from llama_cpp import Llama

            model_path = LOCAL_MODELS_DIR / LOCAL_MODEL_FILE
            if not model_path.exists():
                from huggingface_hub import hf_hub_download

                logger.info("Downloading local SmartVoice AI model (%s)...", LOCAL_MODEL_FILE)
                LOCAL_MODELS_DIR.mkdir(parents=True, exist_ok=True)
                downloaded = hf_hub_download(
                    repo_id=LOCAL_MODEL_REPO,
                    filename=LOCAL_MODEL_FILE,
                    local_dir=str(LOCAL_MODELS_DIR),
                )
                model_path = Path(downloaded)

            threads = min(6, max(4, (os.cpu_count() or 6) // 2))
            logger.info("Loading local AI model %s (%d P-core threads)...", model_path.name, threads)
            self._local_llm = Llama(
                model_path=str(model_path),
                n_ctx=2048,
                n_batch=512,
                n_threads=threads,
                verbose=False,
            )
            logger.info("Local AI model ready: Qwen2.5-1.5B-Instruct")
            return self._local_llm
        except Exception as exc:
            logger.warning("Local GGUF model unavailable (%s); using search/wiki fallback.", exc)
            self._local_llm_failed = True
            return None

    # ── Cloud Gemini Client ──────────────────────────────────────────────

    def _get_client(self):
        if settings.GROQ_API_KEY:
            self._cloud_status = "ready"
        elif settings.OLLAMA_MODEL:
            self._cloud_status = "ready"

        has_gemini = bool(
            settings.GEMINI_API_KEY
            and settings.GEMINI_API_KEY != "your_gemini_api_key_here"
        )
        if not has_gemini:
            if not settings.GROQ_API_KEY and not settings.OLLAMA_MODEL:
                self._cloud_status = "local_ready" if self._local_llm is not None else "unconfigured"
            return None

        if self._failed_auth_key and self._failed_auth_key == settings.GEMINI_API_KEY:
            if not settings.GROQ_API_KEY and not settings.OLLAMA_MODEL:
                self._cloud_status = "local_ready" if self._local_llm is not None else "auth_error"
            return None

        if self._client is not None and self._configured_key == settings.GEMINI_API_KEY:
            return self._client

        try:
            from google import genai

            self._client = genai.Client(
                api_key=settings.GEMINI_API_KEY,
                http_options={"timeout": 8000},
            )
            self._configured_key = settings.GEMINI_API_KEY
            self._cloud_status = "ready"
            logger.info("Google GenAI client initialized for model: %s", self.PRIMARY_MODEL)
            return self._client
        except Exception as exc:
            logger.warning("Failed to initialize Google GenAI client: %s", exc)
            self._cloud_status = "local_ready" if self._local_llm is not None else "init_error"
            return None

    @property
    def cloud_status(self) -> str:
        if self._local_llm is not None and self._cloud_status in ("unconfigured", "auth_error", "init_error"):
            return "local_ready"
        return self._cloud_status

    @property
    def active_model_name(self) -> str:
        if self._cloud_status == "ready":
            if settings.GROQ_API_KEY and self._failed_auth_key == settings.GEMINI_API_KEY:
                return "llama-3.3-70b (Groq)"
            if settings.OLLAMA_MODEL:
                return f"{settings.OLLAMA_MODEL} (Ollama)"
            return self.PRIMARY_MODEL
        if self._local_llm is not None or (LOCAL_MODELS_DIR / LOCAL_MODEL_FILE).exists():
            return "Qwen2.5-1.5B-Instruct (Local AI)"
        return self.PRIMARY_MODEL

    # ── Public Inference Entry Point ─────────────────────────────────────

    async def generate_response(
        self,
        user_message: str,
        conversation_history: Optional[List[Dict[str, str]]] = None,
        search_results: Optional[List[Dict[str, Any]]] = None,
    ) -> str:
        corrected_msg, _changes = nlp_service.normalize_and_correct(user_message)

        # 1. Try Google Gemini (gemini-3.8-flash)
        client = self._get_client()
        if client is not None:
            try:
                reply = await asyncio.to_thread(
                    self._call_gemini,
                    client,
                    corrected_msg,
                    conversation_history,
                    search_results,
                )
                if reply:
                    self._cloud_status = "ready"
                    return reply
            except Exception as exc:
                err_str = str(exc)
                if "401" in err_str or "UNAUTHENTICATED" in err_str or "API key not valid" in err_str:
                    self._cloud_status = "auth_error"
                    self._failed_auth_key = settings.GEMINI_API_KEY
                elif "403" in err_str or "quota" in err_str.lower():
                    self._cloud_status = "quota_or_billing"
                else:
                    self._cloud_status = "local_ready" if self._local_llm is not None else "error"
                logger.warning("Gemini API unavailable (%s) — routing to active AI engine.", err_str[:140])

        # 2. Try Groq Cloud API if configured
        if settings.GROQ_API_KEY:
            groq_reply = await asyncio.to_thread(
                self._call_groq, corrected_msg, conversation_history, search_results
            )
            if groq_reply:
                self._cloud_status = "ready"
                return groq_reply

        # 3. Try local Ollama if configured
        if settings.OLLAMA_MODEL:
            ollama_reply = await asyncio.to_thread(
                self._call_ollama, corrected_msg, conversation_history, search_results
            )
            if ollama_reply:
                self._cloud_status = "ready"
                return ollama_reply

        # 4. Built-in Local Neural AI Model (Qwen2.5-1.5B-Instruct)
        local_llm = self._get_local_llm()
        if local_llm is not None:
            local_reply = await asyncio.to_thread(
                self._call_local_llm,
                local_llm,
                corrected_msg,
                conversation_history,
                search_results,
            )
            if local_reply:
                return local_reply

        # 5. Final search/wiki fallback
        return await self._fallback_knowledge_response(
            user_message=corrected_msg,
            conversation_history=conversation_history,
            search_results=search_results,
        )

    def _call_local_llm(
        self,
        llm,
        user_message: str,
        conversation_history: Optional[List[Dict[str, str]]] = None,
        search_results: Optional[List[Dict[str, Any]]] = None,
    ) -> Optional[str]:
        """Run chat completion on local Qwen2.5-1.5B-Instruct with memory + search grounding."""
        try:
            messages: List[Dict[str, str]] = [{"role": "system", "content": SYSTEM_PROMPT}]
            if conversation_history:
                for m in conversation_history[-4:]:
                    role = "user" if m["role"] == "user" else "assistant"
                    messages.append({"role": role, "content": m["content"][:400]})

            if search_results:
                prompt = (
                    f"{self._format_search_context(search_results)}\n"
                    f"User question: {user_message}\n"
                    "Summarize clearly in 3 concise sentences or bullet points."
                )
            else:
                prompt = user_message

            messages.append({"role": "user", "content": prompt})

            out = llm.create_chat_completion(
                messages=messages,
                max_tokens=200,
                temperature=0.6,
                top_p=0.9,
            )
            text = (out.get("choices", [{}])[0].get("message", {}).get("content") or "").strip()
            return text or None
        except Exception as exc:
            logger.warning("Local LLM generation error: %s", exc)
            return None

    def _call_gemini(
        self,
        client,
        user_message: str,
        conversation_history: Optional[List[Dict[str, str]]] = None,
        search_results: Optional[List[Dict[str, Any]]] = None,
    ) -> Optional[str]:
        current_parts: list[str] = []
        if search_results:
            current_parts.append(self._format_search_context(search_results))
        current_parts.append(user_message)
        current_prompt = "\n".join(current_parts)

        turns: list[dict[str, Any]] = []
        if conversation_history:
            limited = conversation_history[-settings.MAX_CONTEXT_MESSAGES :]
            for msg in limited:
                step_type = "user_input" if msg["role"] == "user" else "model_output"
                turns.append({"type": step_type, "content": [{"type": "text", "text": msg["content"]}]})
        turns.append({"type": "user_input", "content": [{"type": "text", "text": current_prompt}]})

        try:
            interaction = client.interactions.create(
                model=self.PRIMARY_MODEL,
                system_instruction=SYSTEM_PROMPT,
                input=turns,
                store=False,
            )
            if interaction and getattr(interaction, "output_text", None):
                return interaction.output_text.strip()
        except Exception as inter_exc:
            err_msg = str(inter_exc)
            if any(code in err_msg for code in ("401", "403", "UNAUTHENTICATED", "PERMISSION_DENIED")):
                raise
            contents_str = ""
            if conversation_history:
                limited = conversation_history[-settings.MAX_CONTEXT_MESSAGES :]
                contents_str += "\n".join(
                    f"{'User' if m['role'] == 'user' else 'Assistant'}: {m['content']}"
                    for m in limited
                ) + "\n"
            contents_str += f"User: {current_prompt}"
            response = client.models.generate_content(
                model=self.PRIMARY_MODEL,
                contents=contents_str,
                config={"system_instruction": SYSTEM_PROMPT},
            )
            if response and getattr(response, "text", None):
                return response.text.strip()

        return None

    def _call_groq(
        self,
        user_message: str,
        conversation_history: Optional[List[Dict[str, str]]] = None,
        search_results: Optional[List[Dict[str, Any]]] = None,
    ) -> Optional[str]:
        try:
            messages = [{"role": "system", "content": SYSTEM_PROMPT}]
            if conversation_history:
                for m in conversation_history[-settings.MAX_CONTEXT_MESSAGES :]:
                    messages.append({"role": m["role"], "content": m["content"]})
            prompt = (
                f"{self._format_search_context(search_results)}\n{user_message}"
                if search_results
                else user_message
            )
            messages.append({"role": "user", "content": prompt})
            resp = httpx.post(
                "https://api.groq.com/openai/v1/chat/completions",
                headers={"Authorization": f"Bearer {settings.GROQ_API_KEY}"},
                json={"model": "llama-3.3-70b-versatile", "messages": messages, "temperature": 0.6},
                timeout=15.0,
            )
            if resp.status_code == 200:
                return resp.json()["choices"][0]["message"]["content"].strip()
        except Exception as exc:
            logger.warning("Groq call failed: %s", exc)
        return None

    def _call_ollama(
        self,
        user_message: str,
        conversation_history: Optional[List[Dict[str, str]]] = None,
        search_results: Optional[List[Dict[str, Any]]] = None,
    ) -> Optional[str]:
        try:
            messages = [{"role": "system", "content": SYSTEM_PROMPT}]
            if conversation_history:
                for m in conversation_history[-settings.MAX_CONTEXT_MESSAGES :]:
                    messages.append({"role": m["role"], "content": m["content"]})
            prompt = (
                f"{self._format_search_context(search_results)}\n{user_message}"
                if search_results
                else user_message
            )
            messages.append({"role": "user", "content": prompt})
            resp = httpx.post(
                f"{settings.OLLAMA_URL}/api/chat",
                json={"model": settings.OLLAMA_MODEL, "messages": messages, "stream": False},
                timeout=20.0,
            )
            if resp.status_code == 200:
                return resp.json().get("message", {}).get("content", "").strip()
        except Exception as exc:
            logger.debug("Ollama unavailable: %s", exc)
        return None

    async def _fallback_knowledge_response(
        self,
        user_message: str,
        conversation_history: Optional[List[Dict[str, str]]] = None,
        search_results: Optional[List[Dict[str, Any]]] = None,
    ) -> str:
        msg = user_message.strip()
        lower = msg.lower()

        if re.search(r"^(?:hi|hello|hey|greetings|hola)(?:\s+(?:smartvoice|siri|google|assistant))?[!.?]*$", lower):
            return "Hello! I'm SmartVoice, your AI assistant. How can I help you today?"

        if re.search(r"\b(?:tell me a joke|make me laugh|joke)\b", lower):
            return random.choice(JOKES)

        if search_results:
            return self._synthesize_search_results(msg, search_results)

        wiki = wikipedia_service.search_wikipedia(msg)
        if wiki and wiki.get("summary"):
            return f"{wiki['summary']}\n\n[Read more on Wikipedia]({wiki['url']})"

        from services.search_service import search_service

        auto_results = search_service.search_web(msg, max_results=4)
        if auto_results:
            return self._synthesize_search_results(msg, auto_results)

        return "I'm still preparing my local AI model. Please ask again in a few seconds."

    @staticmethod
    def _synthesize_search_results(query: str, results: List[Dict[str, Any]]) -> str:
        if not results:
            return f"I couldn't find current results for '{query}'."

        lines: list[str] = []
        is_news = any(
            "source:" in (r.get("snippet") or "").lower()
            or "published" in (r.get("snippet") or "").lower()
            for r in results
        )
        if is_news:
            lines.append("Here are the latest headlines I found:\n")
            for idx, r in enumerate(results[:4], 1):
                lines.append(f"{idx}. **{r.get('title', '').strip()}** ({r.get('snippet', '').strip()})")
        else:
            top = results[0]
            if top.get("snippet"):
                lines.append(top["snippet"].strip())
        return "\n".join(lines)

    @staticmethod
    def _format_search_context(results: List[Dict[str, Any]]) -> str:
        lines = ["Live web results (titles & summaries):\n"]
        for i, result in enumerate(results[:3], 1):
            title = (result.get("title") or "No title")[:120]
            snippet = (result.get("snippet") or result.get("body") or "")[:220]
            lines.append(f"{i}. {title} — {snippet}")
        lines.append("\nUse these live facts to answer concisely.\n")
        return "\n".join(lines)


# Module-level singleton
ai_service = AIService()
