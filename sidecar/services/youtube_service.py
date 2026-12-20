"""
YouTube Service — yt-dlp wrapper.
Playlist analizi ve video indirme işlemlerini yönetir.
"""

import asyncio
from typing import Any
from utils.protocol import send_response, send_error


class YouTubeService:
    """YouTube playlist analizi ve indirme servisi."""

    async def analyze(self, url: str) -> dict[str, Any]:
        """
        URL'deki playlist veya videoyu analiz eder.
        yt-dlp'nin extract_info özelliğini kullanır.

        Returns:
            PlaylistInfo formatında dict
        """
        # TODO: yt-dlp.extract_info ile metadata çek
        # TODO: Thumbnail, duration, format listesi doldur
        raise NotImplementedError("YouTube analiz henüz implemente edilmedi")

    async def download(
        self,
        video_id: str,
        format_option: dict,
        options: dict,
    ) -> None:
        """
        Videoyu belirtilen formatta indirir.
        Progress hook ile gerçek zamanlı ilerleme bildirir.

        Args:
            video_id: YouTube video ID
            format_option: Seçilen format bilgisi
            options: İndirme ayarları (çıktı dizini, sponsorblock vb.)
        """
        # TODO: yt-dlp download hook'u ile indirme
        # TODO: Progress callback → stdout JSON-lines
        # TODO: SponsorBlock parametreleri
        raise NotImplementedError("YouTube indirme henüz implemente edilmedi")

    def _progress_hook(self, d: dict) -> None:
        """yt-dlp progress callback — her güncelleme stdout'a JSON olarak yazılır."""
        if d.get("status") == "downloading":
            send_response("progress", {
                "videoId": d.get("info_dict", {}).get("id", ""),
                "percent": d.get("downloaded_bytes", 0) / max(d.get("total_bytes", 1), 1) * 100,
                "speed": d.get("speed_str", ""),
                "eta": d.get("eta_str", ""),
            })
        elif d.get("status") == "finished":
            send_response("complete", {
                "videoId": d.get("info_dict", {}).get("id", ""),
                "filePath": d.get("filename", ""),
            })
