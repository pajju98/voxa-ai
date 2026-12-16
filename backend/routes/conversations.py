"""
CRUD routes for conversations.

GET    /api/conversations          — list all
GET    /api/conversations/{id}     — detail (with messages)
PATCH  /api/conversations/{id}     — rename
DELETE /api/conversations/{id}     — delete
POST   /api/conversations/{id}/regenerate — re-generate last assistant reply
"""

from __future__ import annotations

import json
import logging
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from database import get_db, Conversation, Message
from schemas import (
    ChatResponse,
    ConversationResponse,
    ConversationDetail,
    ConversationRenameRequest,
    MessageResponse,
)
from services.ai_service import ai_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/conversations", tags=["conversations"])


# ── helpers ──────────────────────────────────────────────────────────────────

def _msg_to_response(msg: Message) -> MessageResponse:
    """Convert an ORM Message to a Pydantic response."""
    metadata = None
    if msg.metadata_json:
        try:
            metadata = json.loads(msg.metadata_json)
        except json.JSONDecodeError:
            metadata = None
    return MessageResponse(
        id=msg.id,
        role=msg.role,
        content=msg.content,
        created_at=msg.created_at,
        metadata=metadata,
    )


def _get_conversation_or_404(db: Session, conv_id: str) -> Conversation:
    conv = db.query(Conversation).filter(Conversation.id == conv_id).first()
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return conv


# ── routes ───────────────────────────────────────────────────────────────────

@router.get("", response_model=list[ConversationResponse])
async def list_conversations(db: Session = Depends(get_db)):
    """Return all conversations ordered by most-recently updated."""
    convs = (
        db.query(Conversation)
        .order_by(Conversation.updated_at.desc())
        .all()
    )
    results = []
    for c in convs:
        count = db.query(Message).filter(Message.conversation_id == c.id).count()
        results.append(
            ConversationResponse(
                id=c.id,
                title=c.title,
                created_at=c.created_at,
                updated_at=c.updated_at,
                message_count=count,
            )
        )
    return results


@router.get("/{conversation_id}", response_model=ConversationDetail)
async def get_conversation(conversation_id: str, db: Session = Depends(get_db)):
    """Return a single conversation with all its messages."""
    conv = _get_conversation_or_404(db, conversation_id)
    ordered_messages = (
        db.query(Message)
        .filter(Message.conversation_id == conversation_id)
        .order_by(Message.id.asc())
        .all()
    )
    return ConversationDetail(
        id=conv.id,
        title=conv.title,
        messages=[_msg_to_response(m) for m in ordered_messages],
        created_at=conv.created_at,
    )


@router.patch("/{conversation_id}", response_model=ConversationResponse)
async def rename_conversation(
    conversation_id: str,
    body: ConversationRenameRequest,
    db: Session = Depends(get_db),
):
    """Rename an existing conversation."""
    conv = _get_conversation_or_404(db, conversation_id)
    conv.title = body.title
    conv.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(conv)

    count = db.query(Message).filter(Message.conversation_id == conv.id).count()
    return ConversationResponse(
        id=conv.id,
        title=conv.title,
        created_at=conv.created_at,
        updated_at=conv.updated_at,
        message_count=count,
    )


@router.delete("/{conversation_id}", status_code=204)
async def delete_conversation(conversation_id: str, db: Session = Depends(get_db)):
    """Delete a conversation and all its messages."""
    conv = _get_conversation_or_404(db, conversation_id)
    db.delete(conv)
    db.commit()
    return None


@router.post("/{conversation_id}/regenerate", response_model=ChatResponse)
async def regenerate_response(conversation_id: str, db: Session = Depends(get_db)):
    """
    Re-generate the last assistant response.

    1. Find the last user message.
    2. Delete the last assistant message.
    3. Re-process through the AI and return the new response.
    """
    conv = _get_conversation_or_404(db, conversation_id)

    # Grab messages ordered by creation
    messages = (
        db.query(Message)
        .filter(Message.conversation_id == conversation_id)
        .order_by(Message.created_at.asc())
        .all()
    )

    if not messages:
        raise HTTPException(status_code=400, detail="No messages to regenerate")

    # Find last user message
    last_user_msg = None
    last_assistant_msg = None
    for msg in reversed(messages):
        if msg.role == "assistant" and last_assistant_msg is None:
            last_assistant_msg = msg
        if msg.role == "user" and last_user_msg is None:
            last_user_msg = msg
        if last_user_msg and last_assistant_msg:
            break

    if not last_user_msg:
        raise HTTPException(status_code=400, detail="No user message found to regenerate from")

    # Delete the last assistant message
    if last_assistant_msg:
        db.delete(last_assistant_msg)
        db.commit()

    # Build conversation history (everything up to the last user message)
    history = []
    for msg in messages:
        if msg.id == last_user_msg.id:
            break
        if last_assistant_msg and msg.id == last_assistant_msg.id:
            continue
        history.append({"role": msg.role, "content": msg.content})

    # Generate a fresh response
    ai_response = await ai_service.generate_response(
        user_message=last_user_msg.content,
        conversation_history=history if history else None,
    )

    # Save the new assistant message
    new_msg = Message(
        conversation_id=conversation_id,
        role="assistant",
        content=ai_response,
    )
    db.add(new_msg)
    conv.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(new_msg)

    return ChatResponse(
        response=ai_response,
        conversation_id=conversation_id,
        message_id=new_msg.id,
    )
