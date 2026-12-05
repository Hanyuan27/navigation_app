"""Consistency checks for digitized floor data (design doc: AI extraction +
manual verification). Run `python scripts/validate_floors.py` after editing
data/floors/*.json; tests also assert the shipped data has no errors.

Errors break routing guarantees; warnings point at likely digitizing mistakes.
"""

from __future__ import annotations

import math
from collections import deque
from dataclasses import dataclass

from ..campus import Campus
from .astar import astar
from .graph import STEP_KINDS, Graph, distance_to_boundary, point_in_polygon

DISTANCE_TOLERANCE_M = 1e-6
LONG_EDGE_RATIO = 1.5  # corridor edge much longer than the straight line: likely a typo
ENTRANCE_TOLERANCE_M = 0.3


@dataclass(frozen=True)
class Issue:
    level: str  # "error" | "warning"
    message: str


def _number_floor(room_id: str) -> int | None:
    """Floor encoded in a room number: F1301 -> 13, N599 -> 5, S531A -> 5."""
    digits = room_id[1:].rstrip("ABCDEFGHIJKLMNOPQRSTUVWXYZ")
    return int(digits[:-2]) if len(digits) >= 3 and digits.isdigit() else None


def check_graph(graph: Graph) -> list[Issue]:
    issues: list[Issue] = []

    def error(msg: str) -> None:
        issues.append(Issue("error", msg))

    def warning(msg: str) -> None:
        issues.append(Issue("warning", msg))

    for edge in graph.edges:
        a, b = graph.nodes[edge.a], graph.nodes[edge.b]
        straight = math.dist(a.xyz, b.xyz)
        label = f"edge {edge.a}-{edge.b}"
        if edge.distance + DISTANCE_TOLERANCE_M < straight:
            error(f"{label}: distance {edge.distance} m is shorter than the straight line ({straight:.2f} m); A* needs distance >= straight line")
        if edge.kind in STEP_KINDS and edge.accessible:
            error(f"{label}: {edge.kind} can never be accessible")
        if a.building != b.building:
            error(f"{label}: links building {a.building} to building {b.building}")
        if a.floor != b.floor and not edge.vertical:
            error(f"{label}: links floors {a.floor} and {b.floor} but is not type stairs/elevator/escalator")
        if edge.vertical and a.floor == b.floor:
            warning(f"{label}: type {edge.kind} but both ends are on floor {a.floor}")
        if not edge.vertical and straight > 0 and edge.distance > LONG_EDGE_RATIO * straight:
            warning(f"{label}: distance {edge.distance} m is much longer than the straight line ({straight:.2f} m)")
        if edge.wait_s < 0:
            error(f"{label}: wait_s cannot be negative")

    for room in graph.rooms.values():
        door = graph.nodes[room.entrance]
        if door.floor != room.floor or door.building != room.building:
            error(f"room {room.id}: entrance {door.id} is on floor {door.building}{door.floor}, room is on floor {room.building}{room.floor}")
        elif room.open:
            # An open room has no walls: its entrance may be anywhere in it, not outside.
            if not point_in_polygon(door.x, door.y, room.outline) and distance_to_boundary(door.x, door.y, room.outline) > ENTRANCE_TOLERANCE_M:
                warning(f"room {room.id}: entrance {door.id} ({door.x}, {door.y}) is outside the open room")
        elif distance_to_boundary(door.x, door.y, room.outline) > ENTRANCE_TOLERANCE_M:
            warning(f"room {room.id}: entrance {door.id} ({door.x}, {door.y}) is not on the room's walls")
        if not graph.adjacency.get(room.entrance):
            error(f"room {room.id}: entrance {door.id} has no edges")
        number_floor = _number_floor(room.id) if room.numbered else None
        if number_floor is not None and number_floor != room.floor:
            warning(f"room {room.id}: its number says floor {number_floor}, but it is on floor {room.floor}")

    # Each building should be one connected graph (routes never leave a building).
    by_building: dict[str, list[str]] = {}
    for node in graph.nodes.values():
        by_building.setdefault(node.building, []).append(node.id)
    for building, members in sorted(by_building.items()):
        seen = {members[0]}
        queue = deque([members[0]])
        while queue:
            current = queue.popleft()
            for edge in graph.adjacency[current]:
                other = edge.other(current)
                if other not in seen:
                    seen.add(other)
                    queue.append(other)
        unreachable = sorted(set(members) - seen)
        if unreachable:
            error(f"building {building}: not connected to the rest of the building: {', '.join(unreachable[:10])}")

        # Step-free access: every room should be reachable without stairs.
        rooms = sorted((r for r in graph.rooms.values() if r.building == building), key=lambda r: r.id)
        if rooms:
            hub = rooms[0]
            for room in rooms[1:]:
                if astar(graph, hub.entrance, room.entrance, accessible=True) is None:
                    warning(f"room {room.id}: no step-free route from {hub.id}")

    return issues


def check_campus(graph: Graph, campus: Campus) -> list[Issue]:
    """Floors and rooms must agree with data/campus.json: the room-number prefix is
    how a typed or photographed number finds its building and floor."""
    if not campus.buildings:
        return [Issue("warning", "no campus.json: room numbers are matched by prefix only")]
    issues: list[Issue] = []
    for floor in graph.floors:
        if campus.by_id(floor.building) is None:
            issues.append(Issue("error", f"{floor.source}: building {floor.building} is not in campus.json"))
    for room in graph.rooms.values():
        owner = campus.for_prefix(room.id)
        if owner is None or owner.id != room.building:
            expected = owner.name if owner else "no campus building"
            issues.append(Issue("error", f"room {room.id}: its prefix belongs to {expected}, but it is in building {room.building}"))
    return issues
