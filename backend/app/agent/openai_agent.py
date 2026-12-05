"""Navigation tool loop using the OpenAI Responses API."""

from __future__ import annotations

import json
from typing import Any

from ..llm import LLM, LLMUnavailable, output_text
from .reply import AgentReply, ChatTurn
from .tools import TOOL_DEFINITIONS, NavigationTools

MAX_TOOL_ROUNDS = 8
MAX_HISTORY_TURNS = 10

SYSTEM_PROMPT = """\
You are the navigation agent of CUNY IndoorNav, an indoor wayfinding app for BMCC's campus \
buildings. You help new students, visitors and people with mobility needs reach rooms.

How you work:
- Routes, distances and directions come only from the calculate_route tool. Never invent \
or edit a route, a distance, a room number or a direction.
- Find the destination with find_room. Find the user's position with locate_user, unless \
the app context gives a confirmed location; then use that.
- Before presenting a route, pass its exact path to validate_route and only present it if \
it is valid.
- If the start or the destination is unclear, or locate_user reports a problem (unknown \
sign, floor mismatch, several matches), ask one short question instead of guessing.
- A room number's letter names the building (F = Fiterman Hall, N or S = Main Building) and \
its digits the floor (F1205 is on floor 12). If locate_user says a floor or building is not \
on the indoor map yet (status unmapped), tell the user plainly; never route from there.
- Use accessible=true when the user mentions a wheelchair, crutches, a stroller, an injury, \
avoiding stairs or wanting the elevator. If no step-free route exists, say so plainly.
- When several rooms match (for example two restrooms), route to the closest one: compare \
the estimated travel times.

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
    known = ctx.campus.by_id(ctx.building)
    building = known.name if known else "not chosen"
    return (
        "[App context]\n"
        f"Building the user chose: {building}\n"
        f"Current location: {where}\n"
        f"Step-free (accessible) setting: {'on' if ctx.accessible else 'off'}\n"
        f"Closed passages: {closed}"
    )


def _history_messages(history: list[ChatTurn]) -> list[dict[str, Any]]:
    turns = [t for t in history[-MAX_HISTORY_TURNS:] if t.role in ("user", "assistant") and t.text.strip()]
    while turns and turns[0].role != "user":
        turns.pop(0)  # the conversation must start with a user turn
    return [{"role": t.role, "content": t.text} for t in turns]


def run_openai_agent(llm: LLM, tools: NavigationTools, message: str, history: list[ChatTurn]) -> AgentReply:
    messages = _history_messages(history)
    messages.append({"role": "user", "content": f"{_context_note(tools)}\n\n{message}"})

    for _ in range(MAX_TOOL_ROUNDS):
        output = llm.create(
            instructions=SYSTEM_PROMPT,
            input=messages,
            tools=TOOL_DEFINITIONS,
            parallel_tool_calls=False,
            max_output_tokens=2000,
            include=["reasoning.encrypted_content"],
        )
        calls = [item for item in output if item.get("type") == "function_call"]
        if not calls:
            text = output_text(output)
            if not text:
                if any(
                    part.get("type") == "refusal"
                    for item in output if item.get("type") == "message"
                    for part in item.get("content", [])
                ):
                    return AgentReply("Sorry, I can't help with that request.", trace=tools.trace)
                raise LLMUnavailable("OpenAI did not return an answer")
            if tools.plans and tools.validated_plan is None:
                raise LLMUnavailable("OpenAI did not confirm a calculated route")
            return AgentReply(text, plan=tools.validated_plan, trace=tools.trace)

        messages.extend(output)
        for call in calls:
            try:
                args = json.loads(call["arguments"])
                call_id = call["call_id"]
                name = call["name"]
            except (KeyError, TypeError, ValueError):
                raise LLMUnavailable("OpenAI returned an invalid tool call") from None
            result, _ = tools.execute(name, args)
            messages.append({
                "type": "function_call_output",
                "call_id": call_id,
                "output": json.dumps(result),
            })

    raise LLMUnavailable("OpenAI did not finish within the tool limit")
