"""The navigation agent's tools (design doc section 6).

| Tool            | Does                                         |
|-----------------|----------------------------------------------|
| find_room       | look a destination up in the room database   |
| locate_user     | door sign / landmark -> map position, building and floor |
| calculate_route | deterministic A* route (the only route source)|
| validate_route  | check a path: real edges, no closures, no stairs in accessible mode |

The LLM only decides which tool to call with which arguments. Every tool
is deterministic and validates its own input.
"""

from __future__ import annotations

from collections.abc import Collection
from dataclasses import dataclass, field
from typing import Any

from ..campus import Campus
from ..localization.signs import LocateResult, find_rooms, locate
from ..navigation.graph import Graph
from ..navigation.planner import RouteError, RoutePlan, plan_route
from ..navigation.validation import validate_path

# OpenAI Responses API function definitions.
TOOL_DEFINITIONS: list[dict[str, Any]] = [
    {
        "type": "function",
        "name": "find_room",
        "description": (
            "Look up a destination in the building's room database by room number (e.g. 'F1304'), "
            "name ('computer lab') or type ('restroom'). Call this whenever the user names a place "
            "they want to reach, before calculating a route. An empty match list means the place "
            "is not on the map: tell the user instead of guessing."
        ),
        "strict": True,
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Room number, name or type as the user said it"}
            },
            "required": ["query"],
            "additionalProperties": False,
        },
    },
    {
        "type": "function",
        "name": "locate_user",
        "description": (
            "Turn what the user sees where they stand (the number on the nearest door sign such as "
            "'F1205' or 'S410', or a landmark like 'elevator') into a position on the map, with its "
            "building and floor. "
            "Call this when the user tells you where they are and the app context has no confirmed "
            "location. If the status is not 'exact' (unknown sign, floor mismatch, several matches), "
            "ask the user to check instead of picking one yourself."
        ),
        "strict": True,
        "parameters": {
            "type": "object",
            "properties": {
                "sign_text": {
                    "type": "string",
                    "description": "Text on the nearest door sign, or a landmark name",
                },
                "floor_hint": {
                    "anyOf": [{"type": "integer"}, {"type": "null"}],
                    "description": "Floor number the user says they are on, or null",
                },
            },
            "required": ["sign_text", "floor_hint"],
            "additionalProperties": False,
        },
    },
    {
        "type": "function",
        "name": "calculate_route",
        "description": (
            "Compute the shortest walking route with the building's deterministic A* planner. This "
            "is the only source of routes, distances and directions: call it once you know the start "
            "and the destination. Set accessible=true when the user must avoid stairs (wheelchair, "
            "crutches, stroller, injury, or they ask for the elevator). Corridor closures reported by "
            "the app are applied automatically."
        ),
        "strict": True,
        "parameters": {
            "type": "object",
            "properties": {
                "start": {"type": "string", "description": "Room number or map node id where the user is"},
                "goal": {"type": "string", "description": "Destination room number or map node id"},
                "accessible": {"type": "boolean", "description": "True for a step-free route (no stairs)"},
            },
            "required": ["start", "goal", "accessible"],
            "additionalProperties": False,
        },
    },
    {
        "type": "function",
        "name": "validate_route",
        "description": (
            "Check a route before presenting it: every hop must be a real passage on the map, nothing "
            "may be closed, and an accessible route may not use stairs. Always call this with the exact "
            "path calculate_route returned, and only present routes that come back valid."
        ),
        "strict": True,
        "parameters": {
            "type": "object",
            "properties": {
                "path": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "Node ids exactly as in calculate_route's path",
                },
                "accessible": {"type": "boolean", "description": "Whether the route must be step-free"},
            },
            "required": ["path", "accessible"],
            "additionalProperties": False,
        },
    },
]


@dataclass
class AgentContext:
    graph: Graph
    current_location: str | None = None  # node or room id the user confirmed in the app
    accessible: bool = False  # app's step-free toggle; overrides the model
    blocked: Collection[frozenset[str]] = field(default_factory=set)
    campus: Campus = field(default_factory=Campus)
    building: str | None = None  # campus building the user chose (completes bare room numbers)


@dataclass
class TraceEntry:
    tool: str
    input: dict[str, Any]
    ok: bool
    summary: str


def plan_to_tool_result(plan: RoutePlan) -> dict[str, Any]:
    return {
        "ok": True,
        "start": plan.start,
        "start_label": plan.start_label,
        "goal": plan.goal,
        "goal_label": plan.goal_label,
        "accessible": plan.accessible,
        "path": plan.path,
        "distance_m": plan.distance,
        "walking_seconds": plan.walking_seconds,
        "floors": plan.floors,
        "uses_stairs": plan.validation.uses_stairs,
        "uses_elevator": plan.validation.uses_elevator,
        "summary": plan.summary,
        "steps": [s.text for s in plan.steps],
    }


def locate_to_tool_result(result: LocateResult) -> dict[str, Any]:
    return {
        "status": result.status,
        "message": result.message,
        "building": result.building,
        "floor": result.floor,
        "candidates": [
            {"node": c.node, "room": c.room, "floor": c.floor, "label": c.label} for c in result.candidates
        ],
        "needs_confirmation": result.needs_confirmation,
    }


class NavigationTools:
    """Runs tools for one agent request and records what happened."""

    def __init__(self, ctx: AgentContext) -> None:
        self.ctx = ctx
        self.trace: list[TraceEntry] = []
        self.plans: list[RoutePlan] = []
        self.validated_plan: RoutePlan | None = None
        self.last_location: LocateResult | None = None

    def _record(self, tool: str, args: dict[str, Any], ok: bool, summary: str) -> None:
        self.trace.append(TraceEntry(tool, args, ok, summary))

    def _known_location(self) -> bool:
        return bool(self.ctx.current_location) and self.ctx.graph.find_id(self.ctx.current_location or "") is not None

    # ----- the four tools -------------------------------------------------
    def find_room(self, query: str) -> dict[str, Any]:
        # Rooms in the user's building first (routes never leave a building), nearest floors first.
        here = self.ctx.graph.nodes.get(self.ctx.graph.resolve(self.ctx.current_location)) if self._known_location() else None
        matches = find_rooms(
            self.ctx.graph,
            query,
            building=here.building if here else self.ctx.building,
            floor=here.floor if here else None,
        )
        result: dict[str, Any] = {
            "query": query,
            "matches": [
                {"room": m.room.id, "name": m.room.name, "type": m.room.type, "floor": m.room.floor, "building": m.room.building}
                for m in matches
            ],
        }
        if not matches:
            result["note"] = "No room matches. Ask the user to check the room number or name."
        summary = ", ".join(m.room.id for m in matches) or "no match"
        self._record("find_room", {"query": query}, bool(matches), summary)
        return result

    def locate_user(self, sign_text: str, floor_hint: int | None = None) -> dict[str, Any]:
        result = locate(self.ctx.graph, sign_text, floor_hint, self.ctx.building, self.ctx.campus)
        self.last_location = result
        summary = f"{result.status}: {result.candidates[0].label}" if result.candidates else result.status
        self._record(
            "locate_user", {"sign_text": sign_text, "floor_hint": floor_hint}, result.status == "exact", summary
        )
        return locate_to_tool_result(result)

    def calculate_route(self, start: str, goal: str, accessible: bool) -> tuple[dict[str, Any], bool]:
        forced = self.ctx.accessible and not accessible
        use_accessible = accessible or self.ctx.accessible
        args = {"start": start, "goal": goal, "accessible": accessible}
        try:
            plan = plan_route(self.ctx.graph, start, goal, use_accessible, self.ctx.blocked)
        except RouteError as err:
            self._record("calculate_route", args, False, err.message)
            return {"ok": False, "error": err.code, "message": err.message}, True
        self.plans.append(plan)
        result = plan_to_tool_result(plan)
        if forced:
            result["note"] = "The app's step-free setting is on, so this route avoids stairs."
        self._record("calculate_route", args, True, plan.summary)
        return result, False

    def validate_route(self, path: list[str], accessible: bool) -> dict[str, Any]:
        use_accessible = accessible or self.ctx.accessible
        check = validate_path(self.ctx.graph, path, use_accessible, self.ctx.blocked)
        self.validated_plan = None
        if check.valid:
            self.validated_plan = next(
                (plan for plan in reversed(self.plans) if plan.path == path and plan.accessible == use_accessible),
                None,
            )
        summary = "valid" if check.valid else "; ".join(check.issues)
        self._record("validate_route", {"path": path, "accessible": accessible}, check.valid, summary)
        return {
            "valid": check.valid,
            "issues": check.issues,
            "floors": check.floors,
            "uses_stairs": check.uses_stairs,
            "uses_elevator": check.uses_elevator,
        }

    # ----- dispatch for model tool calls ---------------------------------
    def execute(self, name: str, args: Any) -> tuple[dict[str, Any], bool]:
        """Run a tool call from the model. Returns (result, is_error)."""
        if not isinstance(args, dict):
            return {"error": "Tool input must be a JSON object."}, True
        try:
            if name == "find_room":
                return self.find_room(_str(args, "query")), False
            if name == "locate_user":
                hint = args.get("floor_hint")
                if hint is not None and not isinstance(hint, int):
                    raise ValueError("floor_hint must be an integer or null")
                return self.locate_user(_str(args, "sign_text"), hint), False
            if name == "calculate_route":
                return self.calculate_route(_str(args, "start"), _str(args, "goal"), _bool(args, "accessible"))
            if name == "validate_route":
                path = args.get("path")
                if not isinstance(path, list) or not all(isinstance(p, str) for p in path):
                    raise ValueError("path must be a list of node id strings")
                return self.validate_route(path, _bool(args, "accessible")), False
        except ValueError as exc:
            self._record(name, args, False, str(exc))
            return {"error": str(exc)}, True
        return {"error": f"Unknown tool {name!r}."}, True


def _str(args: dict[str, Any], key: str) -> str:
    value = args.get(key)
    if not isinstance(value, str):
        raise ValueError(f"{key} must be a string")
    return value


def _bool(args: dict[str, Any], key: str) -> bool:
    value = args.get(key)
    if not isinstance(value, bool):
        raise ValueError(f"{key} must be true or false")
    return value
