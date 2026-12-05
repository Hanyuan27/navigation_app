"""Validate Route (design doc section 6): check a path against the map.

Used by the agent's validate_route tool and, as a safety net, on every
route the API returns. A path is valid only if every hop is a real edge,
nothing on it is closed, and an accessible route never uses stairs or escalators.
"""

from __future__ import annotations

from collections.abc import Collection
from dataclasses import dataclass, field

from .graph import STEP_KINDS, Graph


@dataclass
class RouteValidation:
    valid: bool
    issues: list[str] = field(default_factory=list)
    floors: list[int] = field(default_factory=list)
    uses_stairs: bool = False
    uses_elevator: bool = False


def validate_path(
    graph: Graph,
    path: list[str],
    accessible: bool = False,
    blocked: Collection[frozenset[str]] = (),
) -> RouteValidation:
    issues: list[str] = []
    floors: list[int] = []
    uses_stairs = uses_elevator = False

    if not path:
        return RouteValidation(False, ["The route is empty."])

    unknown = [n for n in path if n not in graph.nodes]
    if unknown:
        return RouteValidation(False, [f"Unknown map node(s): {', '.join(unknown)}."])

    for node_id in path:
        floor = graph.nodes[node_id].floor
        if not floors or floors[-1] != floor:
            floors.append(floor)

    for a, b in zip(path, path[1:]):
        edge = graph.edge_between(a, b)
        if edge is None:
            issues.append(f"{a} and {b} are not directly connected on the map.")
            continue
        if edge.blocked or edge.key in blocked:
            issues.append(f"The way between {graph.describe(a)} and {graph.describe(b)} is closed.")
        if edge.kind in STEP_KINDS:
            uses_stairs = True
            if accessible:
                issues.append(f"Accessible route uses {edge.kind} between {a} and {b}.")
        elif accessible and not edge.accessible:
            issues.append(f"Accessible route uses a non-accessible passage between {a} and {b}.")
        if edge.kind == "elevator":
            uses_elevator = True

    return RouteValidation(not issues, issues, floors, uses_stairs, uses_elevator)
