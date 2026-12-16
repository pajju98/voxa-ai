"""
POST /api/search — standalone web search endpoint.
POST /api/open-url — validated local browser launcher fallback when popup is blocked.
"""

import ipaddress
import urllib.parse
import webbrowser

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from schemas import SearchRequest, SearchResponse
from services.search_service import search_service

router = APIRouter(prefix="/api", tags=["search"])


class OpenUrlRequest(BaseModel):
    url: str = Field(..., min_length=4, max_length=2048)


@router.post("/open-url")
async def open_validated_url(body: OpenUrlRequest):
    """Validate an external HTTP/HTTPS URL and open it in the host default browser."""
    raw = (body.url or "").strip()
    parsed = urllib.parse.urlparse(raw)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise HTTPException(status_code=400, detail="Only valid http/https URLs are allowed.")

    host = (parsed.hostname or "").lower()
    if host in ("localhost", "127.0.0.1", "0.0.0.0", "::1"):
        raise HTTPException(status_code=400, detail="Localhost URLs cannot be launched.")
    try:
        ip = ipaddress.ip_address(host)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
            raise HTTPException(status_code=400, detail="Private/internal IP URLs cannot be launched.")
    except ValueError:
        pass

    opened = webbrowser.open(raw, new=2)
    return {"opened": bool(opened), "url": raw}


@router.post("/search", response_model=SearchResponse)
async def web_search(body: SearchRequest):
    """Perform a web search and return formatted results."""
    try:
        raw = search_service.search_web(body.query, max_results=5)
        return SearchResponse(
            results=[
                {"title": r["title"], "url": r["url"], "snippet": r["snippet"]}
                for r in raw
            ],
            query=body.query,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Search failed: {exc}")
