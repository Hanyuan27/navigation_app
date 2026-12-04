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
FRONTEND_DIST = PROJECT_ROOT / "frontend" / "dist"

AGENT_MODES = ("auto", "claude", "offline")
EFFORT_LEVELS = ("low", "medium", "high", "xhigh", "max")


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
    agent_mode: str
    model: str
    effort: str
    cors_origins: tuple[str, ...]


def load_settings() -> Settings:
    _load_dotenv(BACKEND_DIR / ".env")

    agent_mode = os.environ.get("NAV_AGENT_MODE", "auto").strip().lower()
    if agent_mode not in AGENT_MODES:
        raise ValueError(f"NAV_AGENT_MODE must be one of {AGENT_MODES}, got {agent_mode!r}")

    effort = os.environ.get("NAV_AGENT_EFFORT", "low").strip().lower()
    if effort not in EFFORT_LEVELS:
        raise ValueError(f"NAV_AGENT_EFFORT must be one of {EFFORT_LEVELS}, got {effort!r}")

    origins = os.environ.get(
        "NAV_CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
    )
    return Settings(
        data_dir=Path(os.environ.get("NAV_DATA_DIR", str(DEFAULT_DATA_DIR))),
        agent_mode=agent_mode,
        model=os.environ.get("NAV_CLAUDE_MODEL", "claude-opus-5-5").strip(),
        effort=effort,
        cors_origins=tuple(o.strip() for o in origins.split(",") if o.strip()),
    )
