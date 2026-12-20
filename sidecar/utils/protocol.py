"""
JSON-lines protokolü.
Tauri Rust backend ile stdin/stdout üzerinden haberleşme.
"""

import sys
import json
from typing import Any, Optional


def send_response(response_type: str, data: Any) -> None:
    """stdout'a JSON-lines yanıtı yazar."""
    msg = json.dumps({"type": response_type, "data": data}, ensure_ascii=False)
    sys.stdout.write(msg + "\n")
    sys.stdout.flush()


def send_error(message: str, video_id: Optional[str] = None) -> None:
    """stdout'a hata yanıtı yazar."""
    payload: dict[str, Any] = {"type": "error", "message": message}
    if video_id:
        payload["videoId"] = video_id
    msg = json.dumps(payload, ensure_ascii=False)
    sys.stdout.write(msg + "\n")
    sys.stdout.flush()


def send_log(level: str, message: str) -> None:
    """stdout'a log mesajı yazar."""
    msg = json.dumps({"type": "log", "level": level, "message": message}, ensure_ascii=False)
    sys.stdout.write(msg + "\n")
    sys.stdout.flush()
