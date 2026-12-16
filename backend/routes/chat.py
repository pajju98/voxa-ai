"""
POST /api/chat — main chat endpoint.

Handles command detection, automatic live web search, AI generation,
and conversation persistence.
"""

from __future__ import annotations

import json
import logging
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from database import get_db, Conversation, Message
from schemas import ChatRequest, ChatResponse
from services.ai_service import ai_service
from services.search_service import search_service
from services.command_service import command_service
from services.nlp_service import nlp_service
from utils import truncate

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api", tags=["chat"])


@router.post("/chat", response_model=ChatResponse)
async def chat(body: ChatRequest, db: Session = Depends(get_db)):
    """
    Process a user message:
    1. Resolve or create a conversation.
    2. Detect commands (time, date, math, weather, apps, URLs, explicit search).
    3. Run live web/news search when requested or when query asks for current info.
    4. Generate an AI response with conversation context.
    5. Persist both messages and return the result.
    """
    try:
        # ── 1. Conversation ──────────────────────────────────────────────
        conversation = _resolve_conversation(db, body.conversation_id, body.message)

        # Normalize typos/speech errors for smarter search & command understanding
        corrected_message, _changes = nlp_service.normalize_and_correct(body.message)

        # ── 2. Command detection ─────────────────────────────────────────
        command = command_service.detect_command(corrected_message)
        forced_search_query = None
        if command:
            if command.get("type") == "live_search":
                forced_search_query = command.get("query")
            else:
                return _handle_command(db, conversation, body.message, command)

        # ── 3. Web search (requested, command-triggered, or current news)
        sources = None
        search_results = None
        should_search = (
            body.use_search
            or forced_search_query is not None
            or search_service._is_news_or_current_query(corrected_message)
        )
        if should_search:
            search_query = forced_search_query or corrected_message
            search_results = search_service.search_web(search_query)
            if search_results:
                sources = search_results

        # ── 4. Build context & generate AI response ──────────────────────
        history = _build_history(db, conversation.id)
        ai_response = await ai_service.generate_response(
            user_message=body.message,
            conversation_history=history,
            search_results=search_results,
        )

        # ── 5. Persist messages ──────────────────────────────────────────
        user_msg = Message(
            conversation_id=conversation.id,
            role="user",
            content=body.message,
        )
        db.add(user_msg)

        metadata = {"sources": sources} if sources else None
        assistant_msg = Message(
            conversation_id=conversation.id,
            role="assistant",
            content=ai_response,
            metadata_json=json.dumps(metadata) if metadata else None,
        )
        db.add(assistant_msg)

        conversation.updated_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(assistant_msg)

        return ChatResponse(
            response=ai_response,
            conversation_id=conversation.id,
            message_id=assistant_msg.id,
            title=conversation.title,
            sources=sources,
            model=ai_service.active_model_name,
        )

    except HTTPException:
        raise
    except Exception as exc:
        logger.error("Chat endpoint error: %s", exc, exc_info=True)
        raise HTTPException(status_code=500, detail="An internal error occurred.")


# ── helpers ──────────────────────────────────────────────────────────────────

def _resolve_conversation(
    db: Session, conversation_id: str | None, first_message: str
) -> Conversation:
    """Look up an existing conversation or create a new one."""
    if conversation_id:
        conv = (
            db.query(Conversation)
            .filter(Conversation.id == conversation_id)
            .first()
        )
        if conv:
            return conv

    conv = Conversation(title=truncate(first_message, 50))
    db.add(conv)
    db.commit()
    db.refresh(conv)
    return conv


def _build_history(db: Session, conversation_id: str):
    """Return the conversation's messages as a plain list of dicts."""
    messages = (
        db.query(Message)
        .filter(Message.conversation_id == conversation_id)
        .order_by(Message.id.asc())
        .all()
    )
    return [{"role": m.role, "content": m.content} for m in messages]


def _handle_command(
    db: Session,
    conversation: Conversation,
    user_message: str,
    command: dict,
) -> ChatResponse:
    """Persist the exchange and return the command result."""
    user_msg = Message(
        conversation_id=conversation.id,
        role="user",
        content=user_message,
    )
    db.add(user_msg)

    response_text = command.get("response", "Command executed.")
    action = {k: v for k, v in command.items() if k != "response"}

    metadata = {"command": command, "action": action if action else None}
    assistant_msg = Message(
        conversation_id=conversation.id,
        role="assistant",
        content=response_text,
        metadata_json=json.dumps(metadata),
    )
    db.add(assistant_msg)

    conversation.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(assistant_msg)

    return ChatResponse(
        response=response_text,
        conversation_id=conversation.id,
        message_id=assistant_msg.id,
        title=conversation.title,
        action=action if action else None,
    )
