"""
Spotify Service — Spotify API metadata + YouTube eşleştirme.
Spotify playlist'inden şarkı bilgilerini çeker ve YouTube'da en iyi eşleşmeyi bulur.
"""

from typing import Any


class SpotifyService:
    """Spotify playlist analizi ve YouTube eşleştirme servisi."""

    async def search_playlist(self, playlist_url: str) -> dict[str, Any]:
        """
        Spotify playlist URL'sinden şarkı listesini çeker.
        Her şarkı için YouTube'da en iyi eşleşmeyi bulur.

        Akış:
        1. spotipy ile Spotify API'den playlist metadata + track listesi çek
        2. Her track için ytmusicapi ile YouTube Music'te ara
        3. En iyi eşleşmeyi bul ve PlaylistInfo formatında döndür

        Returns:
            PlaylistInfo formatında dict (source: "spotify")
        """
        # TODO: spotipy ile Spotify API bağlantısı
        # TODO: ytmusicapi ile YouTube eşleştirme
        # TODO: Metadata gömme (mutagen) altyapısı
        raise NotImplementedError("Spotify servisi henüz implemente edilmedi")

    async def _match_on_youtube(self, track_name: str, artist: str) -> dict | None:
        """
        Verilen şarkı ismi ve sanatçı ile YouTube'da arama yapar.

        Args:
            track_name: Şarkı adı
            artist: Sanatçı adı

        Returns:
            Eşleşen YouTube video bilgisi veya None
        """
        # TODO: ytmusicapi.search() kullan
        raise NotImplementedError()
