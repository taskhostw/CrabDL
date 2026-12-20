"""
Trimmer Service — FFmpeg wrapper.
Ses ve video dosyalarını kırpma, dönüştürme işlemleri.
"""

import asyncio
from utils.protocol import send_response, send_error


class TrimmerService:
    """FFmpeg tabanlı medya kırpma servisi."""

    async def trim(self, request: dict) -> None:
        """
        Dosyayı verilen başlangıç/bitiş zamanları arasında kırpar.

        Args:
            request: {
                "input_path": str,
                "output_path": str,
                "start_time": float (saniye),
                "end_time": float (saniye),
                "output_format": str
            }
        """
        # TODO: subprocess ile ffmpeg çalıştır
        # TODO: -ss / -to parametreleri
        # TODO: Progress parse edip stdout'a yaz
        raise NotImplementedError("Trimmer henüz implemente edilmedi")

    async def convert_to_gif(self, input_path: str, output_path: str,
                              start_time: float, duration: float) -> None:
        """
        Video'dan GIF oluşturur (opsiyonel özellik — Faz 2).

        Args:
            input_path: Kaynak video dosyası
            output_path: Çıktı GIF dosyası
            start_time: Başlangıç zamanı (saniye)
            duration: Süre (saniye)
        """
        # TODO: ffmpeg -i input -ss start -t duration -vf "fps=15,scale=480:-1" output.gif
        raise NotImplementedError("GIF dönüştürücü henüz implemente edilmedi")
