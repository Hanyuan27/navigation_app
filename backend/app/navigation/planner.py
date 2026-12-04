"""One entry point for routing, shared by the REST API and the agent tools,
so both always return the same deterministic plan.
"""

from __future__ import annotations

from collections.abc import Collection, Iterable
from dataclasses import dataclass, field

from .astar import astar
from .directions import Step, build_directions
from .graph import Graph
from .validation import RouteValidation, validate_path


class RouteError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code  # "unknown_location" | "no_route"
        self.message = message


@dataclass(frozen=True)
class Segment:
    start: str
    end: str
    kind: str
    distance: float


@dataclass
class RoutePlan:
    start: str
    start_label: str
    goal: str
    goal_label: str
    goal_room: str | None
    accessible: bool
    path: list[str]
    segments: list[Segment]
    distance: float
    walking_seconds: float
    steps: list[Step]
    validation: RouteValidation
    floors: list[int] = field(default_factory=list)

    @property
    def summary(self) -> str:
        minutes = max(1, round(self.walking_seconds / 60))
        if len(self.floors) > 1:
            via = "elevator" if self.validation.uses_elevator else "stairs"
            floors = f"floor {self.floors[0]} to {self.floors[-1]} by {via}"
        else:
            floors = f"stays on floor {self.floors[0]}"
        return f"{round(self.distance)} m, about {minutes} min, {floors}"


def blocked_set(pairs: Iterable[Iterable[str]]) -> set[frozenset[str]]:
    return {frozenset(p) for p in pairs}


def _resolve(graph: Graph, ref: str, role: str) -> str:
    try:
        return graph.resolve(ref)
    except KeyError:
        raise RouteError("unknown_location", f"Unknown {role} '{ref}': not a room or map point.") from None


def plan_route(
    graph: Graph,
    start_ref: str,
    goal_ref: str,
    accessible: bool = False,
    blocked: Collection[frozenset[str]] = (),
) -> RoutePlan:
    start = _resolve(graph, start_ref, "start")
    goal = _resolve(graph, goal_ref, "destination")

    result = astar(graph, start, goal, accessible=accessible, blocked=blocked)
    if result is None:
        if accessible and astar(graph, start, goal, accessible=False, blocked=blocked) is not None:
            raise RouteError(
                "no_route",
                f"No step-free route from {graph.describe(start)} to {graph.describe(goal)}: "
                "every way there uses stairs or a closed passage.",
            )
        reason = " with the current closures" if blocked or any(e.blocked for e in graph.edges) else ""
        raise RouteError(
            "no_route", f"No route from {graph.describe(start)} to {graph.describe(goal)}{reason}."
        )

    validation = validate_path(graph, result.path, accessible, blocked)
    goal_room = graph.room_at(goal)
    return RoutePlan(
        start=start,
        start_label=graph.describe(start),
        goal=goal,
        goal_label=graph.describe(goal),
        goal_room=goal_room.id if goal_room else None,
        accessible=accessible,
        path=result.path,
        segments=[
            Segment(a, b, e.kind, e.distance) for a, b, e in zip(result.path, result.path[1:], result.edges)
        ],
        distance=round(result.distance, 2),
        walking_seconds=round(result.seconds, 1),
        steps=build_directions(graph, result.path, result.edges),
        validation=validation,
        floors=validation.floors,
    )
