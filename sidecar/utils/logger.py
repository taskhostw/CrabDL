"""
Dosyaya loglama modülü.
Hata ayıklama için sidecar loglarını dosyaya yazar (stdout protokolü bozulmasın diye).
"""

import logging
import os
from pathlib import Path


def setup_logger(name: str = "sidecar") -> logging.Logger:
    """
    Dosya tabanlı logger oluşturur.
    Loglar kullanıcının AppData dizinine yazılır.
    """
    log_dir = Path(os.getenv("APPDATA", ".")) / "UltimatePlaylistDownloader" / "logs"
    log_dir.mkdir(parents=True, exist_ok=True)

    logger = logging.getLogger(name)
    logger.setLevel(logging.DEBUG)

    handler = logging.FileHandler(log_dir / "sidecar.log", encoding="utf-8")
    handler.setFormatter(
        logging.Formatter("%(asctime)s [%(levelname)s] %(name)s: %(message)s")
    )
    logger.addHandler(handler)

    return logger
