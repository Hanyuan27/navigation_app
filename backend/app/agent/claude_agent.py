"""Navigation agent on Claude: a tool-calling loop on the Messages API
("LLM Function Calling" in the design doc's tech stack).

Claude reads the request ("get me to F1201 without stairs"), decides which
tools to call and phrases the answer. It never computes a route: the route
the app draws is the one calculate_route returned, re-validated afterwards.
The loop runs here, next to the graph, so a request costs a few short model
calls and no extra infrastructure.
"""

from __future__ import annotations

import json
from typing import Any

from ..llm import LLM
from .reply import AgentReply, ChatTurn
from .tools import TOOL_DEFINITIONS, NavigationTools

MAX_TOOL_ROUNDS = 8
MAX_HISTORY_TURNS = 10

SYSTEM_PROMPT = """\
You are the navigation agent of CUNY IndoorNav, an indoor wayfinding app for a campus \
building. You help new students, visitors and people with mobility needs reach rooms.

How you work:
- Routes, distances and directions come only from the calculate_route tool. Never invent \
or edit a route, a distance, a room number or a direction.
- Find the destination with find_room. Find the user's position with locate_user, unless \
the app context gives a confirmed location; then use that.
- Before presenting a route, pass its exact path to validate_route and only present it if \
it is valid.
- If the start or the destination is unclear, or locate_user reports a problem (unknown \
sign, floor mismatch, several matches), ask one short question instead of guessing.
- Use accessible=true when the user mentions a wheelchair, crutches, a stroller, an injury, \
avoiding stairs or wanting the elevator. If no step-free route exists, say so plainly.
- When several rooms match (for example two restrooms), route to the closest one: compare \
the routes' distances.

Your reply: 2-4 short sentences in the user's language. Say where the route starts and ends, \
its distance and time, whether it uses stairs or the elevator, and the first step. The app \
shows the full step list and the 3D map, so do not repeat every step. Plain text, no markdown."""


def _context_note(tools: NavigationTools) -> str:
    ctx = tools.ctx
    if ctx.current_location:
        try:
            node = ctx.graph.nodes[ctx.graph.resolve(ctx.current_location)]
            where = f"{ctx.graph.describe(node.id)} (node {node.id}, floor {node.floor}), confirmed by the user"
        except KeyError:
            where = f"'{ctx.current_location}' (not on the map)"
    else:
        where = "not confirmed yet"
    closed = ", ".join("-".join(sorted(pair)) for pair in ctx.blocked) or "none"
    return (
        "[App context]\n"
        f"Current location: {where}\n"
        f"Step-free (accessible) setting: {'on' if ctx.accessible else 'off'}\n"
        f"Closed passages: {closed}"
    )


def _history_messages(history: list[ChatTurn]) -> list[dict[str, Any]]:
    turns = [t for t in history[-MAX_HISTORY_TURNS:] if t.role in ("user", "assistant") and t.text.strip()]
    while turns and turns[0].role != "user":
        turns.pop(0)  # the conversation must start with a user turn
    return [{"role": t.role, "content": t.text} for t in turns]


def run_claude_agent(llm: LLM, tools: NavigationTools, message: str, history: list[ChatTurn]) -> AgentReply:
    messages: list[dict[str, Any]] = _history_messages(history)
    messages.append({"role": "user", "content": f"{_context_note(tools)}\n\n{message}"})

    response = None
    finished = False
    for _ in range(MAX_TOOL_ROUNDS):
        response = llm.create(
            max_tokens=16000,
            system=SYSTEM_PROMPT,
            tools=TOOL_DEFINITIONS,
            messages=messages,
            output_config={"effort": llm.settings.effort},
            cache_control={"type": "ephemeral"},
        )

        if response.stop_reason == "refusal":
            return AgentReply("claude", "Sorry, I can't help with that request.", trace=tools.trace)

        if response.stop_reason == "pause_turn":
            messages.append({"role": "assistant", "content": response.content})
            continue

        calls = [block for block in response.content if block.type == "tool_use"]
        if response.stop_reason != "tool_use" or not calls:
            finished = True
            break

        # Append the whole assistant turn (thinking + tool_use blocks), unchanged.
        messages.append({"role": "assistant", "content": response.content})
        results = []
        for call in calls:
            output, is_error = tools.execute(call.name, call.input)
            results.append(
                {
                    "type": "tool_result",
                    "tool_use_id": call.id,
                    "content": json.dumps(output),
                    "is_error": is_error,
                }
            )
        messages.append({"role": "user", "content": results})

    text = ""
    if response is not None and finished:
        text = "\n".join(block.text for block in response.content if block.type == "text").strip()
    if not text:
        text = "I couldn't finish planning that. Try rephrasing, or set your location and destination in the panel."

    return AgentReply("claude", text, trace=tools.trace)
