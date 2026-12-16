"""
Wikipedia search / summary service using MediaWiki & Wikipedia REST APIs.
"""

from __future__ import annotations

import logging
import re
from typing import Any, Dict, List, Optional
from urllib.parse import quote

import httpx

logger = logging.getLogger(__name__)

HEADERS = {"User-Agent": "SmartVoiceBot/1.0 (https://smartvoice.app; assistant@smartvoice.app)"}


class WikipediaService:
    """Fetch clean summaries and search results from Wikipedia."""

    @staticmethod
    def _clean_query(query: str) -> str:
        """Strip conversational prefixes to extract the core Wikipedia search topic."""
        cleaned = re.sub(
            r"^(?:what\s+(?:is|are|was|were)|who\s+(?:is|was|are|were)|"
            r"explain|tell\s+me\s+about|define|how\s+(?:does|do)|describe|"
            r"give\s+me\s+(?:information|details)\s+(?:on|about))\s+",
            "",
            query.strip(),
            flags=re.IGNORECASE,
        )
        cleaned = re.sub(r"^(?:a|an|the)\s+", "", cleaned, flags=re.IGNORECASE)
        return cleaned.strip(" ?.!\"'") or query.strip()

    @staticmethod
    def search_wikipedia(query: str) -> Optional[Dict[str, Any]]:
        """
        Look up a Wikipedia article and return a summary dict.

        Returns:
            {"title": ..., "summary": ..., "url": ...} or None on failure.
        """
        topic = WikipediaService._clean_query(query)
        try:
            with httpx.Client(headers=HEADERS, timeout=8.0, follow_redirects=True) as client:
                # Step 1: Search MediaWiki for exact/best matching article titles
                search_resp = client.get(
                    "https://en.wikipedia.org/w/api.php",
                    params={
                        "action": "query",
                        "list": "search",
                        "srsearch": topic,
                        "format": "json",
                        "srlimit": 5,
                    },
                )
                if search_resp.status_code != 200:
                    return None

                hits = search_resp.json().get("query", {}).get("search", [])
                if not hits:
                    return None

                for hit in hits:
                    title = hit.get("title", "")
                    if not title or "(disambiguation)" in title.lower():
                        continue

                    encoded_title = quote(title.replace(" ", "_"), safe="")
                    summary_resp = client.get(
                        f"https://en.wikipedia.org/api/rest_v1/page/summary/{encoded_title}"
                    )
                    if summary_resp.status_code == 200:
                        data = summary_resp.json()
                        if data.get("type") == "disambiguation":
                            continue
                        extract = (data.get("extract") or "").strip()
                        page_url = (
                            data.get("content_urls", {}).get("desktop", {}).get("page")
                            or f"https://en.wikipedia.org/wiki/{encoded_title}"
                        )
                        if extract:
                            return {
                                "title": data.get("title", title),
                                "summary": extract,
                                "url": page_url,
                            }

        except Exception as exc:
            logger.warning("Wikipedia API lookup error for %r: %s", query, exc)

        # Fallback to wikipedia python package if REST fails
        try:
            import wikipedia

            wikipedia.set_user_agent(HEADERS["User-Agent"])
            candidates = wikipedia.search(topic, results=3)
            for candidate in candidates:
                if "(disambiguation)" in candidate.lower():
                    continue
                try:
                    page = wikipedia.page(candidate, auto_suggest=False)
                    summary = re.sub(r"\[\d+\]", "", wikipedia.summary(candidate, sentences=3)).strip()
                    return {
                        "title": page.title,
                        "summary": summary,
                        "url": page.url,
                    }
                except Exception:
                    continue
        except Exception as exc:
            logger.debug("Wikipedia package fallback failed for %r: %s", query, exc)

        return None

    @staticmethod
    def search_multiple(query: str, max_results: int = 4) -> List[Dict[str, str]]:
        """Return multiple Wikipedia article summaries for search context."""
        topic = WikipediaService._clean_query(query)
        results: List[Dict[str, str]] = []
        try:
            with httpx.Client(headers=HEADERS, timeout=8.0, follow_redirects=True) as client:
                search_resp = client.get(
                    "https://en.wikipedia.org/w/api.php",
                    params={
                        "action": "query",
                        "list": "search",
                        "srsearch": topic,
                        "format": "json",
                        "srlimit": max_results + 2,
                    },
                )
                if search_resp.status_code != 200:
                    return results

                hits = search_resp.json().get("query", {}).get("search", [])
                for hit in hits:
                    if len(results) >= max_results:
                        break
                    title = hit.get("title", "")
                    if not title or "(disambiguation)" in title.lower():
                        continue
                    encoded_title = quote(title.replace(" ", "_"), safe="")
                    summary_resp = client.get(
                        f"https://en.wikipedia.org/api/rest_v1/page/summary/{encoded_title}"
                    )
                    if summary_resp.status_code == 200:
                        data = summary_resp.json()
                        if data.get("type") == "disambiguation":
                            continue
                        extract = (data.get("extract") or "").strip()
                        page_url = (
                            data.get("content_urls", {}).get("desktop", {}).get("page")
                            or f"https://en.wikipedia.org/wiki/{encoded_title}"
                        )
                        if extract:
                            results.append(
                                {
                                    "title": data.get("title", title),
                                    "url": page_url,
                                    "snippet": extract,
                                }
                            )
        except Exception as exc:
            logger.warning("Wikipedia multi-search failed for %r: %s", query, exc)

        return results


# Module-level singleton
wikipedia_service = WikipediaService()
