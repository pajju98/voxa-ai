"""
Multi-provider live web search service.
Supports DuckDuckGo, Google News RSS (for live news/current events),
DuckDuckGo Instant Answer API, and Wikipedia fallback.
"""

from __future__ import annotations

import logging
import re
import xml.etree.ElementTree as ET
from typing import Any, Dict, List

import httpx

from services.wikipedia_service import wikipedia_service

logger = logging.getLogger(__name__)

HEADERS = {
    "User-Agent": "SmartVoiceBot/1.0 (https://smartvoice.app; assistant@smartvoice.app)"
}

NEWS_KEYWORDS = (
    "news",
    "headline",
    "headlines",
    "latest",
    "today",
    "current",
    "recent",
    "happening",
    "breaking",
    "update",
    "updates",
    "2026",
    "stock",
    "match",
    "score",
)


class SearchService:
    """Perform live web and news searches with automatic reliable fallbacks."""

    @staticmethod
    def _is_news_or_current_query(query: str) -> bool:
        lower = query.lower()
        return any(re.search(rf"\b{re.escape(k)}\b", lower) for k in NEWS_KEYWORDS)

    @staticmethod
    def _search_google_news_rss(query: str, max_results: int = 5) -> List[Dict[str, Any]]:
        """Fetch live headlines from Google News RSS feed (no API key needed)."""
        results: List[Dict[str, Any]] = []
        clean_q = re.sub(
            r"^(?:search\s+(?:for\s+)?|what\s+(?:is|are)\s+(?:the\s+)?|"
            r"tell\s+me\s+(?:about\s+)?|latest\s+)",
            "",
            query.strip(),
            flags=re.IGNORECASE,
        ).strip(" ?.") or query.strip()

        try:
            with httpx.Client(headers=HEADERS, timeout=8.0, follow_redirects=True) as client:
                resp = client.get(
                    "https://news.google.com/rss/search",
                    params={"q": clean_q, "hl": "en-US", "gl": "US", "ceid": "US:en"},
                )
                if resp.status_code != 200:
                    return results

                root = ET.fromstring(resp.text)
                for item in root.findall(".//item")[:max_results]:
                    title = (item.findtext("title") or "").strip()
                    link = (item.findtext("link") or "").strip()
                    pub_date = (item.findtext("pubDate") or "").strip()
                    source_el = item.find("source")
                    source_name = source_el.text.strip() if source_el is not None and source_el.text else ""
                    snippet = f"Published {pub_date}" if pub_date else "Recent news article"
                    if source_name:
                        snippet = f"Source: {source_name} — {snippet}"
                    if title and link:
                        results.append(
                            {
                                "title": title,
                                "url": link,
                                "snippet": snippet,
                            }
                        )
        except Exception as exc:
            logger.warning("Google News RSS search failed for %r: %s", query, exc)

        return results

    @staticmethod
    def _search_ddg_instant(query: str, max_results: int = 4) -> List[Dict[str, Any]]:
        """Query DuckDuckGo Instant Answer JSON API (never CAPTCHA-blocked)."""
        results: List[Dict[str, Any]] = []
        clean_q = wikipedia_service._clean_query(query)
        try:
            with httpx.Client(headers=HEADERS, timeout=6.0, follow_redirects=True) as client:
                resp = client.get(
                    "https://api.duckduckgo.com/",
                    params={"q": clean_q, "format": "json", "no_html": 1, "skip_disambig": 1},
                )
                if resp.status_code not in (200, 202):
                    return results
                data = resp.json()
                abstract = (data.get("AbstractText") or "").strip()
                abstract_url = (data.get("AbstractURL") or "").strip()
                heading = (data.get("Heading") or clean_q).strip()
                if abstract and abstract_url:
                    results.append(
                        {
                            "title": heading,
                            "url": abstract_url,
                            "snippet": abstract,
                        }
                    )
                for topic in data.get("RelatedTopics", [])[:max_results]:
                    if isinstance(topic, dict) and topic.get("Text") and topic.get("FirstURL"):
                        results.append(
                            {
                                "title": topic["Text"].split(" - ")[0][:80],
                                "url": topic["FirstURL"],
                                "snippet": topic["Text"],
                            }
                        )
                        if len(results) >= max_results:
                            break
        except Exception as exc:
            logger.debug("DDG Instant Answer failed for %r: %s", query, exc)
        return results

    @staticmethod
    def search_web(query: str, max_results: int = 5) -> List[Dict[str, Any]]:
        """
        Search the web and return a list of results.
        Order:
          1. Live News RSS if query asks for news/latest/today/headlines.
          2. DuckDuckGo text search (when not rate-limited).
          3. DuckDuckGo Instant Answer JSON API.
          4. Wikipedia REST & MediaWiki search API fallback.
        """
        results: List[Dict[str, Any]] = []

        # ── 1. News / Current Events fast-path ────────────────────────
        if SearchService._is_news_or_current_query(query):
            news_results = SearchService._search_google_news_rss(query, max_results=max_results)
            if news_results:
                logger.info("Google News RSS returned %d results for %r", len(news_results), query)
                return news_results

        # ── 2. Wikipedia REST + MediaWiki Search (fast, ~0.5s) ────────
        wiki_results = wikipedia_service.search_multiple(query, max_results=max_results)
        if wiki_results:
            logger.info("Wikipedia search returned %d results for %r", len(wiki_results), query)
            return wiki_results

        # ── 3. DuckDuckGo Instant Answer JSON API ─────────────────────
        instant_results = SearchService._search_ddg_instant(query, max_results=max_results)
        if instant_results:
            logger.info("DDG Instant Answer returned %d results for %r", len(instant_results), query)
            return instant_results

        # ── 4. Live News RSS fallback ─────────────────────────────────
        news_fallback = SearchService._search_google_news_rss(query, max_results=max_results)
        if news_fallback:
            return news_fallback

        # ── 5. Try DuckDuckGo Text Search (fast 3s timeout) ──────────
        try:
            from duckduckgo_search import DDGS

            with DDGS(timeout=3) as ddgs:
                for r in ddgs.text(query, max_results=max_results):
                    results.append(
                        {
                            "title": r.get("title", ""),
                            "url": r.get("href", ""),
                            "snippet": r.get("body", ""),
                        }
                    )
            if results:
                logger.info("DuckDuckGo returned %d results for %r", len(results), query)
                return results
        except Exception as exc:
            logger.info("DuckDuckGo web search unavailable (%s) for %r", exc, query)

        return results


# Module-level singleton
search_service = SearchService()
