"""
Command detection and execution service.
Handles fuzzy/typo-tolerant detection of Windows desktop apps, web navigation,
search triggers, time/date, live weather, safe math, unit/currency conversions,
timers, and Siri-like clarifications.
"""

from __future__ import annotations

import ast
import difflib
import json
import logging
import math
import operator
import os
import re
import shutil
import subprocess
import urllib.parse
from datetime import datetime
from typing import Any, Dict, Optional

import httpx

from services.nlp_service import nlp_service

logger = logging.getLogger(__name__)

# Websites mapped to URLs and display names
WEBSITE_MAP: Dict[str, Dict[str, str]] = {
    "youtube": {"url": "https://www.youtube.com", "name": "YouTube"},
    "google maps": {"url": "https://maps.google.com", "name": "Google Maps"},
    "maps": {"url": "https://maps.google.com", "name": "Google Maps"},
    "google drive": {"url": "https://drive.google.com", "name": "Google Drive"},
    "drive": {"url": "https://drive.google.com", "name": "Google Drive"},
    "google calendar": {"url": "https://calendar.google.com", "name": "Google Calendar"},
    "calendar": {"url": "https://calendar.google.com", "name": "Google Calendar"},
    "google translate": {"url": "https://translate.google.com", "name": "Google Translate"},
    "translate": {"url": "https://translate.google.com", "name": "Google Translate"},
    "google": {"url": "https://www.google.com", "name": "Google"},
    "gmail": {"url": "https://mail.google.com", "name": "Gmail"},
    "whatsapp": {"url": "https://web.whatsapp.com", "name": "WhatsApp Web"},
    "instagram": {"url": "https://www.instagram.com", "name": "Instagram"},
    "wikipedia": {"url": "https://www.wikipedia.org", "name": "Wikipedia"},
    "github": {"url": "https://www.github.com", "name": "GitHub"},
    "twitter": {"url": "https://www.twitter.com", "name": "Twitter"},
    "reddit": {"url": "https://www.reddit.com", "name": "Reddit"},
    "stack overflow": {"url": "https://stackoverflow.com", "name": "Stack Overflow"},
    "stackoverflow": {"url": "https://stackoverflow.com", "name": "Stack Overflow"},
    "linkedin": {"url": "https://www.linkedin.com", "name": "LinkedIn"},
    "spotify": {"url": "https://open.spotify.com", "name": "Spotify"},
    "netflix": {"url": "https://www.netflix.com", "name": "Netflix"},
    "chatgpt": {"url": "https://chat.openai.com", "name": "ChatGPT"},
}

# Windows desktop applications mapped to launch strategies and display names
WINDOWS_APPS: Dict[str, Dict[str, Any]] = {
    "calculator": {"cmd": "calc.exe", "check": "calc.exe", "start_app": "Calculator", "name": "Calculator"},
    "calc": {"cmd": "calc.exe", "check": "calc.exe", "start_app": "Calculator", "name": "Calculator"},
    "notepad": {"cmd": "notepad.exe", "check": "notepad.exe", "start_app": "Notepad", "name": "Notepad"},
    "file explorer": {"cmd": "explorer.exe", "check": "explorer.exe", "start_app": "File Explorer", "name": "File Explorer"},
    "explorer": {"cmd": "explorer.exe", "check": "explorer.exe", "start_app": "File Explorer", "name": "File Explorer"},
    "paint": {"cmd": "mspaint.exe", "check": "mspaint.exe", "start_app": "Paint", "name": "Paint"},
    "command prompt": {"cmd": "cmd.exe /c start cmd.exe", "check": "cmd.exe", "start_app": None, "name": "Command Prompt"},
    "powershell": {"cmd": "powershell.exe", "check": "powershell.exe", "start_app": "Windows PowerShell", "name": "Windows PowerShell"},
    "terminal": {"cmd": None, "check": None, "start_app": "Terminal", "fallback_cmd": "cmd.exe /c start cmd.exe", "name": "Terminal"},
    "task manager": {"cmd": "taskmgr.exe", "check": "taskmgr.exe", "start_app": None, "name": "Task Manager"},
    "settings": {"cmd": "cmd.exe /c start ms-settings:", "check": None, "start_app": "Settings", "name": "Windows Settings"},
    "visual studio code": {"cmd": "code", "check": "code", "start_app": "Visual Studio Code", "name": "Visual Studio Code"},
    "vs code": {"cmd": "code", "check": "code", "start_app": "Visual Studio Code", "name": "Visual Studio Code"},
    "vscode": {"cmd": "code", "check": "code", "start_app": "Visual Studio Code", "name": "Visual Studio Code"},
    "google chrome": {"cmd": None, "check": "chrome.exe", "start_app": "Google Chrome", "name": "Google Chrome"},
    "chrome": {"cmd": None, "check": "chrome.exe", "start_app": "Google Chrome", "name": "Google Chrome"},
    "microsoft edge": {"cmd": None, "check": "msedge.exe", "start_app": "Microsoft Edge", "name": "Microsoft Edge"},
    "edge": {"cmd": None, "check": "msedge.exe", "start_app": "Microsoft Edge", "name": "Microsoft Edge"},
    "microsoft copilot": {"cmd": None, "check": None, "start_app": "Copilot", "fallback_url": "https://copilot.microsoft.com", "name": "Copilot"},
    "copilot": {"cmd": None, "check": None, "start_app": "Copilot", "fallback_url": "https://copilot.microsoft.com", "name": "Copilot"},
    "microsoft store": {"cmd": None, "check": None, "start_app": "Microsoft Store", "name": "Microsoft Store"},
    "camera": {"cmd": None, "check": None, "start_app": "Camera", "name": "Camera"},
    "clock": {"cmd": None, "check": None, "start_app": "Clock", "name": "Clock"},
    "vlc": {"cmd": None, "check": "vlc.exe", "start_app": "VLC media player", "name": "VLC media player"},
    "vlc media player": {"cmd": None, "check": "vlc.exe", "start_app": "VLC media player", "name": "VLC media player"},
    "spotify": {"cmd": None, "check": None, "start_app": "Spotify", "fallback_url": "https://open.spotify.com", "name": "Spotify"},
    "word": {"cmd": None, "check": None, "start_app": "Word", "name": "Microsoft Word"},
    "microsoft word": {"cmd": None, "check": None, "start_app": "Word", "name": "Microsoft Word"},
    "excel": {"cmd": None, "check": None, "start_app": "Excel", "name": "Microsoft Excel"},
    "microsoft excel": {"cmd": None, "check": None, "start_app": "Excel", "name": "Microsoft Excel"},
}

WMO_WEATHER_CODES: Dict[int, str] = {
    0: "Clear sky",
    1: "Mainly clear",
    2: "Partly cloudy",
    3: "Overcast",
    45: "Foggy",
    48: "Depositing rime fog",
    51: "Light drizzle",
    53: "Moderate drizzle",
    55: "Dense drizzle",
    61: "Slight rain",
    63: "Moderate rain",
    65: "Heavy rain",
    71: "Slight snow",
    73: "Moderate snow",
    75: "Heavy snow",
    80: "Slight rain showers",
    81: "Moderate rain showers",
    82: "Violent rain showers",
    95: "Thunderstorm",
    96: "Thunderstorm with hail",
    99: "Thunderstorm with heavy hail",
}

SAFE_MATH_OPS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv,
    ast.Mod: operator.mod,
    ast.Pow: operator.pow,
    ast.USub: operator.neg,
    ast.UAdd: operator.pos,
}

UNIT_ALIASES: Dict[str, str] = {
    "km": "km", "kilometer": "km", "kilometers": "km", "kilometre": "km", "kilometres": "km",
    "m": "m", "meter": "m", "meters": "m", "metre": "m", "metres": "m",
    "cm": "cm", "centimeter": "cm", "centimeters": "cm",
    "mile": "miles", "miles": "miles", "mi": "miles",
    "ft": "feet", "foot": "feet", "feet": "feet",
    "inch": "inches", "inches": "inches", "in": "inches",
    "kg": "kg", "kilogram": "kg", "kilograms": "kg",
    "g": "g", "gram": "g", "grams": "g",
    "lb": "lbs", "lbs": "lbs", "pound": "lbs", "pounds": "lbs",
    "c": "celsius", "celsius": "celsius",
    "f": "fahrenheit", "fahrenheit": "fahrenheit",
}


class CommandService:
    """Detect and execute system commands, apps, math, conversions, weather, timers, and clarifications."""

    @staticmethod
    def detect_command(message: str) -> Optional[Dict[str, Any]]:
        """
        Analyse a user message (applying typo correction first) and return a command dict if matched.
        """
        corrected, _changes = nlp_service.normalize_and_correct(message)
        lower = corrected.lower().strip()

        # ── 1. Incomplete / Ambiguous queries ─────────────────────────
        if CommandService._is_incomplete_query(lower):
            return {
                "type": "clarification",
                "response": "Could you please clarify what you would like me to explain?",
            }

        # ── 2. Timer command ("set a timer for 10 seconds / 2 minutes")
        timer_res = CommandService._detect_timer(lower)
        if timer_res:
            return timer_res

        # ── 3. Time & Date queries (supports combined date+time) ──────
        is_time = CommandService._is_time_query(lower)
        is_date = CommandService._is_date_query(lower)
        if is_time and is_date:
            now = datetime.now()
            return {
                "type": "datetime",
                "response": f"Today is {now.strftime('%A, %B %d, %Y')}, and the current time is {now.strftime('%I:%M %p')}.",
            }
        if is_time:
            now = datetime.now()
            return {
                "type": "time",
                "response": f"The current time is {now.strftime('%I:%M %p')}.",
            }
        if is_date:
            now = datetime.now()
            return {
                "type": "date",
                "response": f"Today's date is {now.strftime('%A, %B %d, %Y')}.",
            }

        # ── 4. Unit & Currency Conversions ────────────────────────────
        conv_res = CommandService._detect_conversion(lower)
        if conv_res:
            return conv_res

        # ── 5. Safe Math Calculation ──────────────────────────────────
        math_res = CommandService._detect_and_compute_math(lower)
        if math_res:
            return math_res

        # ── 6. Live Weather Query (Open-Meteo, zero API key) ──────────
        weather_res = CommandService._detect_and_fetch_weather(lower)
        if weather_res:
            return weather_res

        # ── 7. Target Search Engines (Search Google, Search YouTube) ──
        search_engine_res = CommandService._detect_engine_search(lower)
        if search_engine_res:
            return search_engine_res

        # ── 8. Open Windows Applications (exact + fuzzy match) ────────
        app_result = CommandService._detect_and_launch_app(lower)
        if app_result:
            return app_result

        # ── 9. Open Supported Websites (exact + fuzzy match) ──────────
        url_result = CommandService._detect_open_url(lower)
        if url_result:
            return url_result

        # ── 10. Dynamic installed Start Menu app / honest unmatched open ─
        dyn_result = CommandService._detect_dynamic_app_or_reject(lower)
        if dyn_result:
            return dyn_result

        # ── 11. General Live Web Search (processed via search + AI) ───
        search_result = CommandService._detect_general_search(lower, corrected)
        if search_result:
            return search_result

        return None

    # ── private helpers ──────────────────────────────────────────────────

    @staticmethod
    def _is_incomplete_query(text: str) -> bool:
        incomplete_patterns = [
            r"^(?:can\s+you\s+|could\s+you\s+)?explain\s+(?:that|this|it)?\s*(?:\.{2,}|…)?$",
            r"^(?:tell\s+me\s+about|what\s+about|how\s+about)\s*(?:\.{2,}|…)?$",
            r"^(?:what\s+is|what\s+are|how\s+do\s+i|why\s+is)\s*(?:\.{2,}|…)?$",
            r"\b(?:explain\s+that|tell\s+me\s+about)\s*[\.]{2,}$",
        ]
        return any(re.search(p, text) for p in incomplete_patterns)

    @staticmethod
    def _detect_timer(text: str) -> Optional[Dict[str, Any]]:
        m = re.search(
            r"\b(?:set\s+(?:a\s+)?)?timer\s+(?:for\s+)?(\d+(?:\.\d+)?)\s*(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h)\b",
            text,
        )
        if not m:
            return None
        val = float(m.group(1))
        unit = m.group(2).lower()
        if unit.startswith("h"):
            seconds = int(val * 3600)
            label = f"{val:g} hour{'s' if val != 1 else ''}"
        elif unit.startswith("m"):
            seconds = int(val * 60)
            label = f"{val:g} minute{'s' if val != 1 else ''}"
        else:
            seconds = max(1, int(val))
            label = f"{seconds} second{'s' if seconds != 1 else ''}"

        return {
            "type": "set_timer",
            "seconds": seconds,
            "label": label,
            "response": f"Timer set for {label}. I'll alert you when time is up.",
        }

    @staticmethod
    def _is_time_query(text: str) -> bool:
        time_patterns = [
            r"\bwhat\s*(?:is\s*)?(?:the\s*)?(?:current\s*)?time\b",
            r"\btell\s*(?:me\s*)?(?:the\s*)?time\b",
            r"\bwhat\s*time\s*is\s*it\b",
            r"\bcurrent\s*time\b",
        ]
        return any(re.search(p, text) for p in time_patterns)

    @staticmethod
    def _is_date_query(text: str) -> bool:
        date_patterns = [
            r"\bwhat\s*(?:is\s*)?(?:the\s*)?(?:today'?s?\s*)?date\b",
            r"\btell\s*(?:me\s*)?(?:the\s*)?date\b",
            r"\bwhat\s*(?:is\s*)?today\b",
            r"\btoday'?s?\s*date\b",
            r"\bcurrent\s*date\b",
            r"\bwhat\s*day\s*is\s*(?:it\s*)?today\b",
        ]
        return any(re.search(p, text) for p in date_patterns)

    @staticmethod
    def _detect_conversion(text: str) -> Optional[Dict[str, Any]]:
        m = re.search(
            r"\b(?:convert\s+)?(\d+(?:\.\d+)?)\s*([a-zA-Z]+)\s+(?:to|in|into)\s+([a-zA-Z]+)\b",
            text,
        )
        if not m:
            return None

        val = float(m.group(1))
        src_raw = m.group(2).lower()
        dst_raw = m.group(3).lower()

        src = UNIT_ALIASES.get(src_raw)
        dst = UNIT_ALIASES.get(dst_raw)

        # Standard unit conversions
        if src and dst:
            res = None
            if src == "km" and dst == "miles":
                res = val * 0.621371
            elif src == "miles" and dst == "km":
                res = val * 1.60934
            elif src == "m" and dst == "feet":
                res = val * 3.28084
            elif src == "feet" and dst == "m":
                res = val * 0.3048
            elif src == "cm" and dst == "inches":
                res = val * 0.393701
            elif src == "inches" and dst == "cm":
                res = val * 2.54
            elif src == "kg" and dst == "lbs":
                res = val * 2.20462
            elif src == "lbs" and dst == "kg":
                res = val * 0.453592
            elif src == "celsius" and dst == "fahrenheit":
                res = (val * 9 / 5) + 32
            elif src == "fahrenheit" and dst == "celsius":
                res = (val - 32) * 5 / 9

            if res is not None:
                return {
                    "type": "conversion",
                    "response": f"{val:g} {src} is equal to {res:.2f} {dst}.",
                }

        # Live Currency conversion (USD, INR, EUR, GBP, JPY, AUD, CAD, etc.)
        currencies = {"usd", "inr", "eur", "gbp", "jpy", "aud", "cad", "sgd", "aed"}
        if src_raw in currencies and dst_raw in currencies:
            try:
                resp = httpx.get(
                    f"https://open.er-api.com/v6/latest/{src_raw.upper()}",
                    timeout=5.0,
                )
                if resp.status_code == 200:
                    rates = resp.json().get("rates", {})
                    rate = rates.get(dst_raw.upper())
                    if rate:
                        converted = val * float(rate)
                        return {
                            "type": "conversion",
                            "response": f"{val:g} {src_raw.upper()} is approximately {converted:.2f} {dst_raw.upper()}.",
                        }
            except Exception as exc:
                logger.debug("Currency API unavailable: %s", exc)

        return None

    @staticmethod
    def _eval_ast_math(node: ast.AST) -> float:
        if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
            return float(node.value)
        if isinstance(node, ast.BinOp) and type(node.op) in SAFE_MATH_OPS:
            left = CommandService._eval_ast_math(node.left)
            right = CommandService._eval_ast_math(node.right)
            if isinstance(node.op, ast.Pow) and abs(right) > 1000:
                raise ValueError("Exponent too large")
            return SAFE_MATH_OPS[type(node.op)](left, right)
        if isinstance(node, ast.UnaryOp) and type(node.op) in SAFE_MATH_OPS:
            return SAFE_MATH_OPS[type(node.op)](CommandService._eval_ast_math(node.operand))
        raise ValueError("Unsupported math expression")

    @staticmethod
    def _detect_and_compute_math(text: str) -> Optional[Dict[str, Any]]:
        pct_match = re.search(
            r"\b(\d+(?:\.\d+)?)\s*(?:%|percent)\s+of\s+(\d+(?:\.\d+)?)\b", text
        )
        if pct_match:
            pct = float(pct_match.group(1))
            base = float(pct_match.group(2))
            val = (pct / 100.0) * base
            formatted = int(val) if val.is_integer() else round(val, 4)
            return {"type": "math", "response": f"{pct:g}% of {base:g} is {formatted}."}

        sqrt_match = re.search(r"\b(?:square\s+root|sqrt)\s+(?:of\s+)?(\d+(?:\.\d+)?)\b", text)
        if sqrt_match:
            num = float(sqrt_match.group(1))
            val = math.sqrt(num)
            formatted = int(val) if val.is_integer() else round(val, 4)
            return {"type": "math", "response": f"The square root of {num:g} is {formatted}."}

        expr_match = re.match(
            r"^(?:what\s+is|calculate|compute|evaluate|solve)?\s*([\d\.\s\+\-\*\/\(\)\%\^]+|"
            r"\d+(?:\.\d+)?\s*(?:plus|minus|times|multiplied\s+by|divided\s+by|over)\s*\d+(?:\.\d+)?)\??$",
            text,
        )
        if not expr_match:
            return None

        raw_expr = expr_match.group(1).strip()
        normalized = (
            raw_expr.replace("multiplied by", "*")
            .replace("divided by", "/")
            .replace("times", "*")
            .replace("plus", "+")
            .replace("minus", "-")
            .replace("over", "/")
            .replace("x", "*")
            .replace("^", "**")
        )
        if not any(op in normalized for op in ("+", "-", "*", "/", "%")):
            return None

        try:
            tree = ast.parse(normalized, mode="eval")
            result = CommandService._eval_ast_math(tree.body)
            formatted = int(result) if float(result).is_integer() else round(result, 6)
            return {"type": "math", "response": f"The answer is {formatted}."}
        except ZeroDivisionError:
            return {"type": "math", "response": "You cannot divide by zero."}
        except Exception:
            return None

    @staticmethod
    def _detect_and_fetch_weather(text: str) -> Optional[Dict[str, Any]]:
        if not re.search(r"\b(?:weather|temperature|forecast)\b", text):
            return None

        city = None
        m_city = re.search(
            r"\b(?:weather|temperature|forecast)\s+(?:in|at|for|of)\s+([a-zA-Z\s,]+?)(?:\s+(?:today|now|right now|currently))?[?.!]*$",
            text,
        )
        if m_city:
            city = m_city.group(1).strip()

        try:
            with httpx.Client(timeout=6.0, follow_redirects=True) as client:
                lat, lon, display_name = None, None, None

                if not city:
                    try:
                        geo_ip = client.get("https://ipwho.is/")
                        if geo_ip.status_code == 200:
                            ip_data = geo_ip.json()
                            if ip_data.get("success") and ip_data.get("latitude"):
                                lat = ip_data["latitude"]
                                lon = ip_data["longitude"]
                                display_name = ", ".join(
                                    p for p in [ip_data.get("city"), ip_data.get("country")] if p
                                )
                    except Exception:
                        pass

                if lat is None and city:
                    geo = client.get(
                        "https://geocoding-api.open-meteo.com/v1/search",
                        params={"name": city, "count": 1, "language": "en", "format": "json"},
                    )
                    if geo.status_code == 200 and geo.json().get("results"):
                        loc = geo.json()["results"][0]
                        lat = loc["latitude"]
                        lon = loc["longitude"]
                        display_name = ", ".join(
                            p for p in [loc.get("name"), loc.get("country")] if p
                        )

                if lat is None or lon is None:
                    return {
                        "type": "clarification",
                        "response": "Which city would you like the weather forecast for? For example, say 'What is the weather in Bengaluru?'",
                    }

                wx = client.get(
                    "https://api.open-meteo.com/v1/forecast",
                    params={
                        "latitude": lat,
                        "longitude": lon,
                        "current": "temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m",
                        "timezone": "auto",
                    },
                )
                if wx.status_code == 200:
                    cur = wx.json().get("current", {})
                    temp = cur.get("temperature_2m")
                    feels = cur.get("apparent_temperature")
                    humidity = cur.get("relative_humidity_2m")
                    wind = cur.get("wind_speed_10m")
                    code = cur.get("weather_code", 0)
                    condition = WMO_WEATHER_CODES.get(code, "Clear")
                    return {
                        "type": "weather",
                        "response": (
                            f"Currently in {display_name}, it is {temp}°C ({condition}). "
                            f"Feels like {feels}°C with {humidity}% humidity and wind at {wind} km/h."
                        ),
                    }
        except Exception as exc:
            logger.warning("Weather lookup failed: %s", exc)

        return None

    @staticmethod
    def _detect_engine_search(text: str) -> Optional[Dict[str, Any]]:
        m_google = re.search(r"\b(?:search\s+(?:on\s+)?google\s+(?:for\s+)?|google\s+)(.+)", text)
        if m_google:
            q = m_google.group(1).strip().rstrip("?.")
            if q and not q.startswith("chrome") and not q.startswith("maps") and not q.startswith("drive") and not q.startswith("translate"):
                encoded = urllib.parse.quote_plus(q)
                return {
                    "type": "open_url",
                    "url": f"https://www.google.com/search?q={encoded}",
                    "label": f"Google Search: {q}",
                    "response": f"Searching Google for {q}.",
                }

        m_yt = re.search(
            r"\b(?:search\s+(?:on\s+)?youtube\s+(?:for\s+)?|youtube\s+|play\s+(.+?)\s+on\s+youtube)(.+)?",
            text,
        )
        if m_yt:
            q = (m_yt.group(1) or m_yt.group(2) or "").strip().rstrip("?.")
            if q:
                encoded = urllib.parse.quote_plus(q)
                return {
                    "type": "open_url",
                    "url": f"https://www.youtube.com/results?search_query={encoded}",
                    "label": f"YouTube Search: {q}",
                    "response": f"Searching YouTube for {q}.",
                }

        return None

    _start_apps_cache: Optional[Dict[str, tuple[str, str]]] = None

    @classmethod
    def _get_windows_start_apps(cls) -> Dict[str, tuple[str, str]]:
        """Cache installed Start Menu apps on Windows: lower_name -> (display_name, app_id)."""
        if cls._start_apps_cache is not None:
            return cls._start_apps_cache
        mapping: Dict[str, tuple[str, str]] = {}
        if os.name != "nt":
            cls._start_apps_cache = mapping
            return mapping
        try:
            res = subprocess.run(
                ["powershell", "-NoProfile", "-Command", "Get-StartApps | Select-Object Name, AppID | ConvertTo-Json"],
                capture_output=True,
                text=True,
                timeout=8,
            )
            if res.returncode == 0 and res.stdout.strip():
                items = json.loads(res.stdout)
                if isinstance(items, dict):
                    items = [items]
                for item in items:
                    name = (item.get("Name") or "").strip()
                    app_id = (item.get("AppID") or "").strip()
                    if name and app_id:
                        low = name.lower()
                        # Keep shorter/cleaner AppID if duplicate name exists
                        if low not in mapping or "AutoGenerated" in mapping[low][1]:
                            mapping[low] = (name, app_id)
        except Exception as exc:
            logger.warning("Could not enumerate Windows Start apps: %s", exc)
        cls._start_apps_cache = mapping
        return mapping

    @staticmethod
    def _launch_start_app_id(app_id: str) -> None:
        """Launch a verified Windows Start Menu AppID via explorer shell:AppsFolder."""
        subprocess.Popen(
            ["explorer.exe", f"shell:AppsFolder\\{app_id}"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

    @staticmethod
    def _extract_open_target(text: str) -> tuple[Optional[str], bool]:
        """
        Extract target after 'open/launch/start/run' OR accept a standalone 1-2 word
        exact app/site utterance like 'Calculator.' or 'Copilot.'.
        Returns (target, is_explicit_open_verb).
        """
        cleaned = re.sub(r"[.!?]+$", "", text).strip().lower()
        open_match = re.search(
            r"^(?:please\s+|can\s+you\s+|could\s+you\s+)?(?:open|launch|start|run|go\s+to|visit)\s+(?:the\s+|my\s+)?(.+)$",
            cleaned,
        )
        if open_match:
            target = open_match.group(1).strip()
            target = re.sub(r"\s+(?:app|application|website|site|for\s+me|please)$", "", target).strip()
            return (target or None), True

        # Bare exact short name (e.g. 'calculator', 'notepad', 'copilot', 'youtube')
        bare = re.sub(r"\s+(?:app|application|please)$", "", cleaned).strip()
        if bare in WINDOWS_APPS or bare in WEBSITE_MAP:
            return bare, False

        return None, False

    @staticmethod
    def _match_key_fuzzy(target: str, mapping_keys: list[str]) -> Optional[str]:
        """Match exact / word-boundary longest-first, then high-confidence fuzzy match."""
        ordered = sorted(mapping_keys, key=len, reverse=True)
        for k in ordered:
            if target == k:
                return k
        for k in ordered:
            if re.search(rf"\b{re.escape(k)}\b", target):
                return k
        close = difflib.get_close_matches(target, ordered, n=1, cutoff=0.82)
        return close[0] if close else None

    @classmethod
    def _launch_app_entry(cls, name: str, app_info: Dict[str, Any], matched_key: str) -> Dict[str, Any]:
        """Execute a verified app entry and return honest success/failure."""
        start_apps = cls._get_windows_start_apps()
        start_app_name = (app_info.get("start_app") or "").lower()
        start_hit = start_apps.get(start_app_name) if start_app_name else None

        cmd = app_info.get("cmd")
        check_exe = app_info.get("check")
        fallback_cmd = app_info.get("fallback_cmd")
        fallback_url = app_info.get("fallback_url")

        try:
            # 1. Prefer verified Windows Start Menu AppID (works for Store apps like Copilot, Calculator, Chrome, Edge, Spotify, etc.)
            if start_hit:
                _disp, app_id = start_hit
                logger.info("Launching Windows Start app: %s (%s)", name, app_id)
                cls._launch_start_app_id(app_id)
                return {
                    "type": "app_open",
                    "app": matched_key,
                    "label": name,
                    "response": f"{name} opened successfully.",
                }

            # 2. Direct verified executable on PATH
            if check_exe and shutil.which(check_exe):
                run_cmd = cmd or check_exe
                logger.info("Launching executable: %s (%s)", name, run_cmd)
                subprocess.Popen(
                    run_cmd,
                    shell=True,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
                return {
                    "type": "app_open",
                    "app": matched_key,
                    "label": name,
                    "response": f"{name} opened successfully.",
                }

            # 3. Special Windows shell URI (e.g. ms-settings:) or verified fallback command
            if cmd and (cmd.startswith("cmd.exe /c start ms-") or check_exe is None):
                logger.info("Launching Windows shell app: %s (%s)", name, cmd)
                subprocess.Popen(
                    cmd,
                    shell=True,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
                return {
                    "type": "app_open",
                    "app": matched_key,
                    "label": name,
                    "response": f"{name} opened successfully.",
                }

            if fallback_cmd:
                subprocess.Popen(
                    fallback_cmd,
                    shell=True,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
                return {
                    "type": "app_open",
                    "app": matched_key,
                    "label": name,
                    "response": f"{name} opened successfully.",
                }

            # 4. Web version fallback (e.g. Copilot Web / Spotify Web if desktop app absent)
            if fallback_url:
                return {
                    "type": "open_url",
                    "url": fallback_url,
                    "label": name,
                    "response": f"{name} opened successfully.",
                }

            return {
                "type": "app_error",
                "response": f"Sorry, {name} does not appear to be installed on this computer.",
            }
        except Exception as exc:
            logger.error("Failed to launch application %s: %s", name, exc)
            return {
                "type": "app_error",
                "response": f"Sorry, I was unable to open {name}.",
            }

    @classmethod
    def _detect_and_launch_app(cls, text: str) -> Optional[Dict[str, Any]]:
        target, _explicit = cls._extract_open_target(text)
        if not target:
            return None

        matched_key = cls._match_key_fuzzy(target, list(WINDOWS_APPS.keys()))
        if not matched_key:
            return None

        app_info = WINDOWS_APPS[matched_key]
        return cls._launch_app_entry(app_info["name"], app_info, matched_key)

    @staticmethod
    def _detect_open_url(text: str) -> Optional[Dict[str, Any]]:
        target, _explicit = CommandService._extract_open_target(text)
        if not target:
            return None

        matched_key = CommandService._match_key_fuzzy(target, list(WEBSITE_MAP.keys()))
        if matched_key:
            info = WEBSITE_MAP[matched_key]
            return {
                "type": "open_url",
                "url": info["url"],
                "label": info["name"],
                "response": f"{info['name']} opened successfully.",
            }

        domain_match = re.match(r"^([a-z0-9-]+\.(?:com|org|net|io|dev|edu|gov|in))$", target)
        if domain_match:
            domain = domain_match.group(1)
            return {
                "type": "open_url",
                "url": f"https://{domain}",
                "label": domain,
                "response": f"Opening {domain}.",
            }

        return None

    @classmethod
    def _detect_dynamic_app_or_reject(cls, text: str) -> Optional[Dict[str, Any]]:
        """
        Look up any other installed Windows Start Menu app (Zoom, Discord, PowerPoint, etc.).
        If user explicitly gave an 'open/launch/start <X>' command that matches nothing,
        return app_error so the LLM NEVER hallucinates opening it.
        """
        target, is_explicit = cls._extract_open_target(text)
        if not target or not is_explicit:
            return None

        # Ignore conversational / UI intents like 'start a new conversation' or 'open settings panel'
        if any(phrase in target for phrase in ("conversation", "chat", "discussion", "question")):
            return None

        start_apps = cls._get_windows_start_apps()
        matched_start_key = cls._match_key_fuzzy(target, list(start_apps.keys()))
        if matched_start_key:
            disp_name, app_id = start_apps[matched_start_key]
            try:
                logger.info("Launching dynamic Windows Start app: %s (%s)", disp_name, app_id)
                cls._launch_start_app_id(app_id)
                return {
                    "type": "app_open",
                    "app": matched_start_key,
                    "label": disp_name,
                    "response": f"{disp_name} opened successfully.",
                }
            except Exception as exc:
                logger.error("Failed launching %s: %s", disp_name, exc)
                return {
                    "type": "app_error",
                    "response": f"Sorry, I couldn't open {disp_name}.",
                }

        return {
            "type": "app_error",
            "response": f"Sorry, I couldn't find an installed application or website matching '{target}'. Please check the name or say 'Search {target}'.",
        }

    @staticmethod
    def _detect_general_search(lower: str, original: str) -> Optional[Dict[str, Any]]:
        patterns = [
            r"\bsearch\s+(?:the\s+)?(?:internet|web)\s+(?:for\s+)?(.+)",
            r"\bsearch\s+(?:for\s+)?(.+)",
            r"\blook\s+up\s+(.+)",
            r"\bfind\s+(?:information\s+(?:about|on)\s+)?(.+)",
        ]
        for pattern in patterns:
            match = re.search(pattern, lower)
            if match:
                query = match.group(1).strip().rstrip("?.")
                if query:
                    return {
                        "type": "live_search",
                        "query": query,
                    }
        return None


# Module-level singleton
command_service = CommandService()
