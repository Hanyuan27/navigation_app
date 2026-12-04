"""Result types shared by the Claude agent and the offline agent."""

from __future__ import annotations

from dataclasses import dataclass, field

from ..localization.signs import LocateResult
from ..navigation.planner import RoutePlan
from .tools import TraceEntry


@dataclass(frozen=True)
class ChatTurn:
    role: str  # "user" | "assistant"
    text: str


@dataclass
class AgentReply:
    mode: str  # "claude" | "offline"
    reply: str
    plan: RoutePlan | None = None
    location: LocateResult | None = None  # a position the user still has to confirm
    goal_room: str | None = None
    accessible: bool = False
    trace: list[TraceEntry] = field(default_factory=list)
    notice: str | None = None
