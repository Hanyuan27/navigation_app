"""Rule-based stand-in for the Claude agent, used when no Anthropic
credentials are configured (or Claude is unreachable).

It understands the common request shapes ("I'm at F1205, take me to F1201",
"where is the computer lab without stairs") and calls the same four tools,
so the whole app keeps working in a demo with no network.
"""

from __future__ import annotations

import re

from ..localization.signs import LocateResult, parse_floor, room_tokens
from ..navigation.planner import RouteError, RoutePlan, plan_route
from .reply import AgentReply, ChatTurn
from .tools import NavigationTools

ACCESSIBLE_CUES = (
    "without stairs", "no stairs", "avoid stairs", "avoiding stairs", "not the stairs", "step-free",
    "step free", "wheelchair", "accessible", "crutches", "stroller", "mobility", "can't climb",
    "cannot climb", "can't use stairs", "by elevator", "by the elevator", "take the elevator",
    "use the elevator", "using the elevator", "via the elevator", "via elevator", "need the elevator",
    "need an elevator", "无障碍", "轮椅", "坐电梯", "乘电梯", "用电梯", "不走楼梯", "不能走楼梯",
)
_START_CUE = re.compile(
    r"(?:\bi'?m\b|\bi am\b|\bat\b|\bfrom\b|\bnear\b|\bnext to\b|\boutside\b|\bby\b|\bbeside\b|在|从)"
    r"\s*(?:the\s+)?(?:room\s+)?$",
    re.IGNORECASE,
)
_GOAL_CUE = re.compile(
    r"(?:\bto\b|\bfind\b|\bwhere is\b|\bwhere's\b|\breach\b|\bfor\b|去|到|找)\s*(?:the\s+)?(?:room\s+)?$",
    re.IGNORECASE,
)
_LANDMARK_START = re.compile(
    r"(?:\bat\b|\bfrom\b|\bnear\b|\bnext to\b|\bbeside\b|在|从)\s*(?:the\s+)?"
    r"((?:east |west )?(?:elevator|lift|stairs|staircase|stairwell)|电梯|楼梯)",
    re.IGNORECASE,
)
_ROOM_SPAN = re.compile(r"(?<![A-Za-z])[A-Za-z]\s*[-.]?\s*[0-9OoIlSBZG]{3,4}(?![0-9A-Za-z])")


def _classify_tokens(text: str) -> tuple[str | None, str | None, list[str], list[tuple[int, int]]]:
    """Room numbers in text as (start, goal, unlabeled, spans of all of them).

    A number right after "at / from / near / I'm" is the start, after
    "to / find / where is" the goal.
    """
    start = goal = None
    unlabeled: list[str] = []
    spans: list[tuple[int, int]] = []
    for match in _ROOM_SPAN.finditer(text):
        tokens = room_tokens(match.group(0))
        if not tokens:
            continue
        token = tokens[0]
        spans.append(match.span())
        before = text[max(0, match.start() - 24) : match.start()]
        if start is None and _START_CUE.search(before):
            start = token
        elif goal is None and _GOAL_CUE.search(before):
            goal = token
        elif token not in unlabeled and token not in (start, goal):
            unlabeled.append(token)
    return start, goal, unlabeled, spans


def _closest(tools: NavigationTools, start: str, rooms: list[str], accessible: bool) -> str | None:
    """The room with the shortest route from start (e.g. the nearest restroom)."""
    best: tuple[float, str] | None = None
    for room in rooms:
        try:
            plan = plan_route(tools.ctx.graph, start, room, accessible, tools.ctx.blocked)
        except RouteError:
            continue
        if best is None or plan.walking_seconds < best[0]:
            best = (plan.walking_seconds, room)
    return best[1] if best else None


def run_offline_agent(tools: NavigationTools, message: str, history: list[ChatTurn]) -> AgentReply:
    ctx = tools.ctx
    text = message.strip()
    accessible = ctx.accessible or any(cue in text.lower() for cue in ACCESSIBLE_CUES)
    floor_hint = parse_floor(text)

    def reply(
        out: str,
        plan: RoutePlan | None = None,
        location: LocateResult | None = None,
        goal_room: str | None = None,
    ) -> AgentReply:
        return AgentReply(
            "offline", out, plan=plan, location=location, goal_room=goal_room, accessible=accessible, trace=tools.trace
        )

    start_token, goal_token, unlabeled, spans = _classify_tokens(text)
    if goal_token is None and unlabeled:
        if start_token is None and len(unlabeled) >= 2:
            start_token, goal_token = unlabeled[0], unlabeled[1]
        else:
            goal_token = unlabeled[-1]
    elif start_token is None and unlabeled:
        start_token = unlabeled[0]

    # ----- where is the user? ---------------------------------------------
    start_node: str | None = None
    landmark = None if start_token else _LANDMARK_START.search(text)
    if start_token or landmark:
        sign = start_token or (landmark.group(1) if landmark else "")
        located = tools.locate_user(sign, floor_hint)
        if located["status"] != "exact":
            return reply(located["message"], location=tools.last_location)
        start_node = located["candidates"][0]["node"]
    elif ctx.current_location:
        start_node = ctx.current_location

    # ----- where to? --------------------------------------------------------
    goal_room: str | None = None
    if goal_token:
        found = tools.find_room(goal_token)
        if not found["matches"]:
            suggestion = tools.locate_user(goal_token, None)
            return reply(suggestion["message"].replace("There is no room", "I can't find room"))
        goal_room = found["matches"][0]["room"]
    else:
        query = text
        for a, b in sorted(spans, reverse=True):
            query = query[:a] + " " + query[b:]
        if landmark:
            query = query.replace(landmark.group(0), " ")
        matches = tools.find_room(query)["matches"]
        if matches:
            top = matches[0]
            goal_room = top["room"]
            twins = [m["room"] for m in matches if m["name"] == top["name"]]
            if start_node and len(twins) > 1:
                goal_room = _closest(tools, start_node, twins, accessible) or goal_room

    if goal_room is None:
        return reply(
            'Where would you like to go? Give me a room number like F1201 or a place like "computer lab".'
        )
    if start_node is None:
        return reply(
            "Where are you now? Scan or type the number on the nearest door sign (for example F1205) "
            f"and I'll route you to {goal_room}.",
            goal_room=goal_room,
        )

    # ----- route + validate -------------------------------------------------
    route, is_error = tools.calculate_route(start_node, goal_room, accessible)
    if is_error:
        hint = " You can turn off step-free mode or reopen a closed corridor." if accessible else ""
        return reply(route["message"] + hint, goal_room=goal_room)
    check = tools.validate_route(route["path"], accessible)
    if not check["valid"]:
        return reply("I found a route but it failed validation: " + "; ".join(check["issues"]), goal_room=goal_room)

    plan = tools.plans[-1]
    first = next((s.text for s in plan.steps if s.kind in ("walk", "floor_change")), plan.steps[-1].text)
    kind = "step-free route" if plan.accessible else "route"
    return reply(
        f"Here is your {kind} from {plan.start_label} to {plan.goal_label}: {plan.summary}. First: {first}",
        plan=plan,
        goal_room=goal_room,
    )
