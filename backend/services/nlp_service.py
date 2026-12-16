"""
Natural-language typo, spelling, and speech-recognition error correction service.
Identifies and repairs common typos and STT homophones before command detection and AI reasoning.
"""

from __future__ import annotations

import difflib
import logging
import re
from typing import Dict, List, Tuple

logger = logging.getLogger(__name__)

# Multi-word speech-to-text misrecognitions & common shortcuts
PHRASE_CORRECTIONS: Dict[str, str] = {
    "core pilot": "copilot",
    "co pilot": "copilot",
    "co-pilot": "copilot",
    "go pilot": "copilot",
    "call pilot": "copilot",
    "car pilot": "copilot",
    "chat gpt": "chatgpt",
    "chat g p t": "chatgpt",
    "you tube": "youtube",
    "u tube": "youtube",
    "note pad": "notepad",
    "whats app": "whatsapp",
    "what's app": "whatsapp",
    "what app": "whatsapp",
    "calc later": "calculator",
    "calculate or": "calculator",
    "vs code": "vscode",
    "v s code": "vscode",
    "stack overflow": "stackoverflow",
    "file explorer": "file explorer",
    "task manager": "task manager",
    "microsoft edge": "microsoft edge",
    "microsoft store": "microsoft store",
    "google chrome": "google chrome",
    "whether in": "weather in",
    "whether today": "weather today",
    "whether forecast": "weather forecast",
    "the whether": "the weather",
    "today date": "today's date",
    "todays date": "today's date",
    "what time is it": "what time is it",
}

# Direct high-confidence word fixes (common keyboard typos & STT slips)
COMMON_TYPOS: Dict[str, str] = {
    "opn": "open",
    "opne": "open",
    "lauch": "launch",
    "luanch": "launch",
    "wat": "what",
    "wht": "what",
    "whr": "where",
    "explian": "explain",
    "explan": "explain",
    "serch": "search",
    "seach": "search",
    "calulator": "calculator",
    "calculater": "calculator",
    "calclator": "calculator",
    "notpad": "notepad",
    "notepd": "notepad",
    "youtub": "youtube",
    "youtbe": "youtube",
    "utube": "youtube",
    "gogle": "google",
    "googel": "google",
    "gamil": "gmail",
    "wikipdia": "wikipedia",
    "wikipeda": "wikipedia",
    "whatsap": "whatsapp",
    "whastapp": "whatsapp",
    "instagrm": "instagram",
    "wether": "weather",
    "weathr": "weather",
    "temprature": "temperature",
    "temparature": "temperature",
    "forcast": "forecast",
    "artifical": "artificial",
    "artficial": "artificial",
    "inteligence": "intelligence",
    "intelligance": "intelligence",
    "machin": "machine",
    "lerning": "learning",
    "learing": "learning",
    "inheritence": "inheritance",
    "inheritanse": "inheritance",
    "polymorfism": "polymorphism",
    "encapsulaton": "encapsulation",
    "abstracion": "abstraction",
    "programing": "programming",
    "progamming": "programming",
    "pythn": "python",
    "pyton": "python",
    "javscript": "javascript",
    "javascrit": "javascript",
    "jva": "java",
    "banglore": "bengaluru",
    "bangalor": "bengaluru",
    "mubai": "mumbai",
    "deli": "delhi",
    "caluclate": "calculate",
    "calulate": "calculate",
    "aplication": "application",
    "aplicatino": "application",
    "sdame": "same",
    "worjking": "working",
    "wrkng": "working",
    "polsssible": "possible",
    "possble": "possible",
    "ans": "answer",
    "plz": "please",
    "pls": "please",
    "u": "you",
    "ur": "your",
    "r": "are",
}

# Domain vocabulary to preserve & fuzzy-match against
DOMAIN_VOCABULARY: List[str] = [
    "smartvoice", "youtube", "google", "gmail", "whatsapp", "instagram",
    "github", "wikipedia", "stackoverflow", "linkedin", "spotify", "netflix",
    "chatgpt", "copilot", "spotify", "vlc", "word", "excel", "powerpoint",
    "camera", "clock", "store", "calculator", "notepad", "explorer", "chrome", "edge", "vscode",
    "terminal", "powershell", "paint", "settings", "weather", "temperature", "forecast",
    "calculate", "convert", "timer", "reminder", "artificial", "intelligence",
    "machine", "learning", "inheritance", "polymorphism", "encapsulation",
    "abstraction", "recursion", "neural", "network", "python", "javascript",
    "java", "photosynthesis", "algorithm", "database", "fastapi", "react",
    "bengaluru", "bangalore", "mumbai", "delhi", "chennai", "hyderabad",
    "kolkata", "pune", "london", "tokyo", "programming", "developer",
    "explanation", "definition", "summarize", "summary", "meaning",
]


class NLPService:
    """Typo detector, phonetic speech fixer, and domain-aware query normalizer."""

    def __init__(self) -> None:
        self._spell = None
        self._spell_init_attempted = False

    def _get_spellchecker(self):
        if self._spell_init_attempted:
            return self._spell
        self._spell_init_attempted = True
        try:
            from spellchecker import SpellChecker

            sp = SpellChecker(distance=1)
            sp.word_frequency.load_words(DOMAIN_VOCABULARY)
            self._spell = sp
        except Exception as exc:
            logger.debug("pyspellchecker unavailable (%s); using domain fuzzy matcher.", exc)
            self._spell = None
        return self._spell

    def normalize_and_correct(self, text: str) -> Tuple[str, List[Tuple[str, str]]]:
        """
        Repair common typos, keyboard slips, and STT misrecognitions in *text*.

        Returns:
            (corrected_text, [(original_word, corrected_word), ...])
        """
        if not text or not text.strip():
            return text, []

        working = text.strip()
        changes: List[Tuple[str, str]] = []

        # 0. Collapse consecutive Whisper speech-stutter repetitions like
        # "Open Calculator, Open Calculator, Open Calculator." or "Open YouTube, Open YouTube, Open."
        dedup_parts = [p.strip() for p in re.split(r"[,;]+", working) if p.strip()]
        if len(dedup_parts) > 1:
            unique_parts: List[str] = []
            for part in dedup_parts:
                clean_p = re.sub(r"[.!?]+$", "", part).strip().lower()
                if not clean_p:
                    continue
                if unique_parts:
                    prev_clean = re.sub(r"[.!?]+$", "", unique_parts[-1]).strip().lower()
                    if clean_p == prev_clean:
                        continue
                    # Drop trailing truncated repeat like "Open." after "Open YouTube"
                    if prev_clean.startswith(clean_p + " ") and len(clean_p.split()) <= 2:
                        continue
                unique_parts.append(part)
            collapsed = " ".join(unique_parts).strip()
            if collapsed and collapsed != working:
                changes.append((working, collapsed))
                working = collapsed

        # 1. Multi-word phrase normalization (case-insensitive)
        for bad_phrase, good_phrase in PHRASE_CORRECTIONS.items():
            pattern = re.compile(rf"\b{re.escape(bad_phrase)}\b", re.IGNORECASE)
            if pattern.search(working):
                working = pattern.sub(good_phrase, working)
                changes.append((bad_phrase, good_phrase))

        # 2. Token-level intelligent spelling repair
        # Preserve URLs, math symbols, and punctuation
        tokens = re.findall(r"[A-Za-z0-9'._-]+|\s+|[^\w\s]", working)
        rebuilt: List[str] = []
        spell = self._get_spellchecker()

        for tok in tokens:
            # Skip whitespace, punctuation, numbers, URLs/emails, or all-caps acronyms (AI, OOP, API, USD)
            if (
                not tok.strip()
                or not tok.isalpha()
                or (tok.isupper() and len(tok) <= 6)
                or "." in tok
                or len(tok) <= 2
            ):
                # Still check short common shortcuts like 'u', 'r', 'wat', 'opn', 'ans', 'jva'
                lower_short = tok.lower()
                if tok.isalpha() and lower_short in COMMON_TYPOS:
                    fixed = COMMON_TYPOS[lower_short]
                    rebuilt.append(fixed)
                    changes.append((tok, fixed))
                else:
                    rebuilt.append(tok)
                continue

            lower = tok.lower()

            # Check direct typo map
            if lower in COMMON_TYPOS:
                fixed = COMMON_TYPOS[lower]
                if fixed != lower:
                    changes.append((tok, fixed))
                rebuilt.append(fixed)
                continue

            # Already in domain vocab -> keep as-is
            if lower in DOMAIN_VOCABULARY:
                rebuilt.append(tok)
                continue

            # Skip Capitalized proper nouns unless clearly garbled
            if tok[0].isupper() and len(tok) >= 3:
                rebuilt.append(tok)
                continue

            # Fuzzy match against domain vocabulary (high cutoff 0.78)
            domain_hits = difflib.get_close_matches(lower, DOMAIN_VOCABULARY, n=1, cutoff=0.78)
            if domain_hits:
                fixed = domain_hits[0]
                if fixed != lower:
                    changes.append((tok, fixed))
                rebuilt.append(fixed)
                continue

            # General English dictionary correction (distance=1)
            if spell is not None and lower not in spell:
                cand = spell.correction(lower)
                if cand and cand != lower and len(cand) >= 3:
                    # Only accept close phonetic/edit matches
                    ratio = difflib.SequenceMatcher(None, lower, cand).ratio()
                    if ratio >= 0.75:
                        changes.append((tok, cand))
                        rebuilt.append(cand)
                        continue

            rebuilt.append(tok)

        corrected = "".join(rebuilt)
        corrected = re.sub(r"\s{2,}", " ", corrected).strip()
        return corrected, changes


# Module-level singleton
nlp_service = NLPService()
