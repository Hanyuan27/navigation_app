"""Shared Claude client (Anthropic Messages API).

The app works without it: routes always come from A*, and the offline agent
plus typed door-sign numbers cover every flow. Claude adds natural-language
understanding (the navigation agent) and reading door signs from photos.

Credentials are whatever the Anthropic SDK resolves: ANTHROPIC_API_KEY,
ANTHROPIC_AUTH_TOKEN, or an `ant auth login` profile.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

import anthropic

from .config import Settings

# Server-side refusal fallback: if the model declines, the API re-runs the
# request on a fallback model inside the same call.
FALLBACK_BETA = "server-side-fallback-2026-07-01"


class ClaudeUnavailable(RuntimeError):
    """Claude can't be used right now (offline mode, no credentials, API error)."""


def _credentials_present() -> bool:
    if os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_AUTH_TOKEN"):
        return True
    if os.environ.get("ANTHROPIC_PROFILE") or os.environ.get("ANTHROPIC_FEDERATION_RULE_ID"):
        return True
    return (Path.home() / ".config" / "anthropic").is_dir()


class LLM:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._client: anthropic.Anthropic | None = None
        self.disabled_reason: str | None = None
        if settings.agent_mode == "offline":
            self.disabled_reason = "NAV_AGENT_MODE is offline"
        elif settings.agent_mode == "auto" and not _credentials_present():
            self.disabled_reason = "no Anthropic credentials (set ANTHROPIC_API_KEY in backend/.env)"

    @property
    def available(self) -> bool:
        return self.disabled_reason is None

    @property
    def model(self) -> str:
        return self.settings.model

    def disable(self, reason: str) -> None:
        """Stop calling Claude after a failure that won't fix itself (bad key)."""
        self.disabled_reason = reason

    def _get_client(self) -> anthropic.Anthropic:
        if self.disabled_reason:
            raise ClaudeUnavailable(self.disabled_reason)
        if self._client is None:
            try:
                self._client = anthropic.Anthropic(timeout=60.0, max_retries=2)
            except anthropic.AnthropicError as exc:
                self.disable(f"could not create the Claude client: {exc}")
                raise ClaudeUnavailable(self.disabled_reason) from exc
        return self._client

    def create(self, **params: Any) -> Any:
        """One Messages API call with the app's model and refusal fallback."""
        return self._get_client().beta.messages.create(
            model=self.settings.model,
            betas=[FALLBACK_BETA],
            fallbacks="default",
            **params,
        )


def describe_api_error(exc: Exception) -> tuple[str, bool]:
    """(message for the user, whether to stop calling Claude for this run)."""
    if isinstance(exc, ClaudeUnavailable):
        return str(exc), False
    if isinstance(exc, (anthropic.AuthenticationError, anthropic.PermissionDeniedError)):
        return "Claude rejected the API credentials; check ANTHROPIC_API_KEY", True
    if isinstance(exc, anthropic.RateLimitError):
        return "Claude is rate-limited right now", False
    if isinstance(exc, anthropic.BadRequestError):
        return f"Claude rejected the request: {exc.message}", False
    if isinstance(exc, anthropic.APIStatusError):
        return f"Claude API error {exc.status_code}", False
    if isinstance(exc, anthropic.APIConnectionError):
        return "could not reach the Claude API (network)", False
    if isinstance(exc, anthropic.AnthropicError):
        return f"Claude client error: {exc}", False
    return f"unexpected error talking to Claude: {exc}", False
