"""Runtime settings, read from environment variables or backend/.env.

See backend/.env.example for every variable.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
PROJECT_ROOT = BACKEND_DIR.parent
DEFAULT_DATA_DIR = PROJECT_ROOT / "data" / "floors"
DEFAULT_CAMPUS_FILE = PROJECT_ROOT / "data" / "campus.json"
FRONTEND_DIST = PROJECT_ROOT / "frontend" / "dist"


def _load_dotenv(path: Path) -> None:
    """Minimal .env reader (KEY=VALUE lines). Real environment variables win."""
    if not path.is_file():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        key, value = key.strip(), value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


@dataclass(frozen=True)
class Settings:
    data_dir: Path
    model: str
    cors_origins: tuple[str, ...]
    campus_file: Path = DEFAULT_CAMPUS_FILE


def load_settings() -> Settings:
    _load_dotenv(BACKEND_DIR / ".env")
    # Vite dev server (frontend) and Expo web (mobile, `npm start` then w).
    origins = os.environ.get(
        "NAV_CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:8081,http://127.0.0.1:8081",
    )
    return Settings(
        data_dir=Path(os.environ.get("NAV_DATA_DIR", str(DEFAULT_DATA_DIR))),
        model=os.environ.get("NAV_OPENAI_MODEL", "gpt-5.4-mini").strip(),
        cors_origins=tuple(o.strip() for o in origins.split(",") if o.strip()),
        campus_file=Path(os.environ.get("NAV_CAMPUS_FILE", str(DEFAULT_CAMPUS_FILE))),
    )
