"""
Video / Track veri modelleri.
"""

from dataclasses import dataclass, field
from typing import Optional


@dataclass
class FormatOption:
    format_id: str
    ext: str
    type: str  # "video" | "audio"
    resolution: Optional[str] = None
    quality: Optional[str] = None
    filesize_approx: Optional[int] = None


@dataclass
class VideoInfo:
    id: str
    title: str
    thumbnail: str
    duration: int  # saniye
    channel: str
    url: str
    available_formats: list[FormatOption] = field(default_factory=list)


@dataclass
class PlaylistInfo:
    id: str
    title: str
    thumbnail: str
    channel: str
    url: str
    video_count: int
    videos: list[VideoInfo]
    source: str  # "youtube" | "spotify"
