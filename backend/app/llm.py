"""Server-side client for the OpenAI Responses API."""

from __future__ import annotations

import os
from typing import Any

import httpx

from .config import Settings

RESPONSES_URL = "https://api.openai.com/v1/responses"


class LLMUnavailable(RuntimeError):
    """A cloud response could not be used."""


class LLM:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._api_key = os.environ.get("OPENAI_API_KEY", "").strip()
        self.disabled_reason: str | None = None
        if settings.agent_mode == "offline":
            self.disabled_reason = "NAV_AGENT_MODE is offline"
        elif not self._api_key:
            self.disabled_reason = "set OPENAI_API_KEY in backend/.env"

    @property
    def available(self) -> bool:
        return self.disabled_reason is None

    @property
    def model(self) -> str:
        return self.settings.model

    def create(self, **params: Any) -> list[dict[str, Any]]:
        """Return completed output items, keeping provider errors and keys server-side."""
        if self.disabled_reason:
            raise LLMUnavailable(self.disabled_reason)

        try:
            response = httpx.post(
                RESPONSES_URL,
                headers={"Authorization": f"Bearer {self._api_key}"},
                json={"model": self.model, "store": False, **params},
                timeout=30.0,
            )
            response.raise_for_status()
            body = response.json()
        except httpx.HTTPStatusError as exc:
            code = exc.response.status_code
            if code == 401:
                self.disabled_reason = "OpenAI rejected the configured credential"
                raise LLMUnavailable(self.disabled_reason) from None
            if code == 429:
                raise LLMUnavailable("OpenAI request limit reached") from None
            raise LLMUnavailable(f"OpenAI returned HTTP {code}") from None
        except httpx.RequestError:
            raise LLMUnavailable("could not reach OpenAI") from None
        except ValueError:
            raise LLMUnavailable("OpenAI returned an unreadable response") from None

        if not isinstance(body, dict) or body.get("status") != "completed":
            raise LLMUnavailable("OpenAI did not complete the request")
        output = body.get("output")
        if not isinstance(output, list) or not all(isinstance(item, dict) for item in output):
            raise LLMUnavailable("OpenAI returned an unreadable response")
        return output


def output_text(output: list[dict[str, Any]]) -> str:
    parts = [
        part["text"]
        for item in output
        if item.get("type") == "message"
        for part in item.get("content", [])
        if part.get("type") == "output_text" and isinstance(part.get("text"), str)
    ]
    return "\n".join(parts).strip()
