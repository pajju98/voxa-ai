"""
Pydantic request / response schemas for the SmartVoice API.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


# ── Requests ────────────────────────────────────────────────────────────────

class ChatRequest(BaseModel):
    """Body for POST /api/chat."""
    message: str = Field(..., min_length=1, description="User message text")
    conversation_id: Optional[str] = Field(
        None, description="Existing conversation ID (omit to start a new one)"
    )
    use_search: Optional[bool] = Field(
        False, description="Force a web search before answering"
    )


class SearchRequest(BaseModel):
    """Body for POST /api/search."""
    query: str = Field(..., min_length=1, description="Search query")


class ConversationRenameRequest(BaseModel):
    """Body for PATCH /api/conversations/{id}."""
    title: str = Field(..., min_length=1, max_length=200)


# ── Responses ───────────────────────────────────────────────────────────────

class MessageResponse(BaseModel):
    """Single message representation."""
    id: int
    role: str
    content: str
    created_at: datetime
    metadata: Optional[Dict[str, Any]] = None

    class Config:
        from_attributes = True


class ChatResponse(BaseModel):
    """Response for POST /api/chat."""
    response: str
    conversation_id: str
    message_id: int
    title: Optional[str] = None
    sources: Optional[List[Dict[str, Any]]] = None
    action: Optional[Dict[str, Any]] = None
    model: Optional[str] = None


class ConversationResponse(BaseModel):
    """Summary representation of a conversation (list view)."""
    id: str
    title: str
    created_at: datetime
    updated_at: datetime
    message_count: int

    class Config:
        from_attributes = True


class ConversationDetail(BaseModel):
    """Full conversation with messages."""
    id: str
    title: str
    messages: List[MessageResponse]
    created_at: datetime

    class Config:
        from_attributes = True


class SearchResult(BaseModel):
    """A single web search result."""
    title: str
    url: str
    snippet: str


class SearchResponse(BaseModel):
    """Response for POST /api/search."""
    results: List[SearchResult]
    query: str


class HealthResponse(BaseModel):
    """Response for GET /api/health."""
    status: str
    version: str
    ai_configured: bool
    model: str = "gemini-3.8-flash"
    ai_status: str = "ready"


class ErrorResponse(BaseModel):
    """Standard error envelope."""
    error: str
    detail: Optional[str] = None
