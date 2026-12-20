"""
Ultimate Playlist Downloader — Python Sidecar
==============================================
stdin'den JSON-lines komutları alır, işler ve stdout'a JSON-lines yanıtları yazar.
Tauri Rust backend ile bu protokol üzerinden haberleşir.

Kullanım:
    python main.py

Protokol:
    stdin  → {"action": "analyze_playlist", "url": "..."}
    stdout ← {"type": "playlist_info", "data": {...}}
    stdout ← {"type": "progress", "videoId": "...", "percent": 45.2, ...}
"""

import sys
import json
import asyncio
from services.youtube_service import YouTubeService
from services.spotify_service import SpotifyService
from services.trimmer_service import TrimmerService
from utils.protocol import send_response, send_error, send_log


async def handle_command(command: dict) -> None:
    """Gelen komutu ilgili servise yönlendirir."""
    action = command.get("action")

    try:
        if action == "analyze_playlist":
            yt = YouTubeService()
            result = await yt.analyze(command["url"])
            send_response("playlist_info", result)

        elif action == "start_download":
            yt = YouTubeService()
            await yt.download(
                video_id=command["video_id"],
                format_option=command["format"],
                options=command["options"],
            )

        elif action == "cancel_download":
            # TODO: Aktif indirme sürecini iptal et
            send_log("info", f"Cancel requested for {command['video_id']}")

        elif action == "spotify_search":
            sp = SpotifyService()
            result = await sp.search_playlist(command["playlist_url"])
            send_response("playlist_info", result)

        elif action == "trim":
            trimmer = TrimmerService()
            await trimmer.trim(command["request"])

        else:
            send_error(message=f"Bilinmeyen action: {action}")

    except Exception as e:
        send_error(
            video_id=command.get("video_id"),
            message=str(e),
        )


async def main() -> None:
    """stdin'den satır satır JSON komutları okur ve işler."""
    send_log("info", "Sidecar başlatıldı")

    loop = asyncio.get_event_loop()

    while True:
        # stdin'den bir satır oku (blocking → thread'de çalıştır)
        line = await loop.run_in_executor(None, sys.stdin.readline)

        if not line:
            break  # stdin kapandı

        line = line.strip()
        if not line:
            continue

        try:
            command = json.loads(line)
            await handle_command(command)
        except json.JSONDecodeError as e:
            send_error(message=f"JSON parse hatası: {e}")


if __name__ == "__main__":
    asyncio.run(main())
