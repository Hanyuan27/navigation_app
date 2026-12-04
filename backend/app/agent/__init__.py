"""Navigation AI agent (design doc section 6).

run_agent() runs the OpenAI tool loop. Without OpenAI it raises
LLMUnavailable: the API answers 503 and the app falls back to typed room
numbers, which need no AI. The returned route comes from A* and is
re-validated here.
"""

from __future__ import annotations

from ..llm import LLM, LLMUnavailable
from ..navigation.validation import validate_path
from .openai_agent import run_openai_agent
from .reply import AgentReply, ChatTurn
from .tools import AgentContext, NavigationTools

__all__ = ["AgentContext", "AgentReply", "ChatTurn", "run_agent"]


def _finish(reply: AgentReply, tools: NavigationTools) -> AgentReply:
    """Re-check a selected route before returning it."""
    if reply.plan is not None:
        check = validate_path(tools.ctx.graph, reply.plan.path, reply.plan.accessible, tools.ctx.blocked)
        if not check.valid:
            reply.plan = None
            reply.notice = "The route did not pass validation and was not shown: " + "; ".join(check.issues)
        else:
            reply.accessible = reply.plan.accessible
            reply.goal_room = reply.plan.goal_room or reply.goal_room
    if reply.location is None and tools.last_location is not None and tools.last_location.status != "exact":
        reply.location = tools.last_location
    return reply


def run_agent(llm: LLM, ctx: AgentContext, message: str, history: list[ChatTurn]) -> AgentReply:
    """Answer a navigation request. Raises LLMUnavailable when OpenAI is not configured or fails."""
    if not llm.available:
        raise LLMUnavailable(llm.disabled_reason or "OpenAI is not configured")
    tools = NavigationTools(ctx)
    return _finish(run_openai_agent(llm, tools, message, history), tools)
