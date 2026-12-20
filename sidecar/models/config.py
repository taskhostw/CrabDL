"""
İndirme konfigürasyon modeli.
"""

from dataclasses import dataclass


@dataclass
class DownloadConfig:
    output_dir: str
    format_id: str
    ext: str
    sponsorblock: bool = False
    concurrent_limit: int = 3
