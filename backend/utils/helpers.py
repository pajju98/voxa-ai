"""Utility helpers for SmartVoice."""


def truncate(text: str, max_length: int = 50) -> str:
    """Return *text* truncated to *max_length* characters with an ellipsis."""
    if len(text) <= max_length:
        return text
    return text[: max_length - 1].rstrip() + "…"
