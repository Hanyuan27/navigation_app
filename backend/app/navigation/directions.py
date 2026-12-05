"""Turn-by-turn directions from an A* route. Deterministic: no LLM involved.

A door sign tells us where the user is, not which way they face (design doc
section 5). So the first walk after the start, and after every floor change,
is described by landmarks the user can see ("past F1208 and the elevator"),
and only later legs use left/right. Walk steps carry a checkpoint ("you
should pass F1208 on your left") so the user can re-confirm their position
at key points instead of relying on live tracking.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

from .graph import LANDMARK_TYPES, Edge, Graph

STUB_MAX_M = 4.5  # door/stairs/elevator connector treated as "step into the corridor" (wide halls too)
MOVER_TYPES = ("stairs", "elevator", "escalator")
NEARBY_M = 5.0  # whole route this short: "just across the corridor"
TURN_DEG = 35.0
BACK_DEG = 150.0


@dataclass(frozen=True)
class Step:
    kind: str  # start | walk | floor_change | arrive
    text: str
    floor: int
    node: str
    distance: float = 0.0
    checkpoint: str | None = None


@dataclass(frozen=True)
class _Seg:
    a: str
    b: str
    edge: Edge
    vec: tuple[float, float]

    @property
    def length(self) -> float:
        return self.edge.distance


@dataclass(frozen=True)
class _Landmark:
    name: str
    side: str


def _unit(dx: float, dy: float) -> tuple[float, float]:
    norm = math.hypot(dx, dy)
    return (dx / norm, dy / norm) if norm else (0.0, 0.0)


def _signed_angle(h: tuple[float, float], v: tuple[float, float]) -> float:
    """Degrees to turn from heading h to direction v; positive = left (x east, y north)."""
    cross = h[0] * v[1] - h[1] * v[0]
    dot = h[0] * v[0] + h[1] * v[1]
    return math.degrees(math.atan2(cross, dot))


def _turn(h: tuple[float, float], v: tuple[float, float]) -> str:
    angle = _signed_angle(h, v)
    if abs(angle) <= TURN_DEG:
        return "straight"
    if abs(angle) >= BACK_DEG:
        return "back"
    return "left" if angle > 0 else "right"


def _side(h: tuple[float, float], v: tuple[float, float]) -> str:
    angle = _signed_angle(h, v)
    if abs(angle) <= TURN_DEG:
        return "ahead"
    if abs(angle) >= BACK_DEG:
        return "behind"
    return "left" if angle > 0 else "right"


def _meters(m: float) -> str:
    return f"{max(1, math.floor(m + 0.5))} m"


def _join(names: list[str]) -> str:
    return names[0] if len(names) == 1 else f"{', '.join(names[:-1])} and {names[-1]}"


def _sentence(text: str) -> str:
    """Capitalize a sentence that starts with a name: 'the South Lounge is ...' -> 'The South Lounge is ...'."""
    return text[:1].upper() + text[1:]


def _door_signs(graph: Graph, building: str, floor: int) -> str | None:
    """'Door signs on floor 5 start with N5 or S5.' from the room numbers on that floor."""
    prefixes = sorted({r.id[0] for r in graph.rooms.values() if r.building == building and r.floor == floor and r.numbered})
    if not prefixes:
        return None
    return f"Door signs on floor {floor} start with {' or '.join(p + str(floor) for p in prefixes)}."


def _landmarks(
    graph: Graph, leg: list[_Seg], heading: tuple[float, float], skip_nodes: set[str], skip_rooms: set[str]
) -> tuple[list[_Landmark], list[_Landmark]]:
    """Doors, stairs and elevators along a leg: (passed on the way, at the leg's end)."""
    passed: list[_Landmark] = []
    at_end: list[_Landmark] = []
    seen: set[str] = set()
    for k, seg in enumerate(leg):
        hub = graph.nodes[seg.b]
        for edge in graph.adjacency[seg.b]:
            if edge.vertical:
                continue
            other = graph.nodes[edge.other(seg.b)]
            if other.id in skip_nodes or other.type not in LANDMARK_TYPES:
                continue
            room = graph.room_at(other.id)
            if room is not None and room.id in skip_rooms:
                continue
            name = graph.describe(other.id)
            if name in seen:
                continue
            seen.add(name)
            side = _side(heading, _unit(other.x - hub.x, other.y - hub.y))
            (at_end if k == len(leg) - 1 else passed).append(_Landmark(name, side))
    return passed, at_end


def _next_landmark(graph: Graph, rest: list[str]) -> str | None:
    """The first door, stairs or elevator still ahead on the path: something to walk toward."""
    for node_id in rest:
        if graph.nodes[node_id].type in LANDMARK_TYPES:
            return graph.describe(node_id)
    return None


def build_directions(graph: Graph, path: list[str], edges: list[Edge]) -> list[Step]:
    if not path:
        return []
    start, goal = graph.nodes[path[0]], graph.nodes[path[-1]]
    goal_name = graph.describe(goal.id)

    if len(path) == 1:
        return [Step("arrive", f"You are already at {goal_name}.", goal.floor, goal.id)]

    steps = [Step("start", f"Start at {graph.describe(start.id)} on floor {start.floor}.", start.floor, start.id)]

    total = sum(e.distance for e in edges)
    if total <= NEARBY_M and not any(e.vertical for e in edges):
        steps.append(
            Step("arrive", _sentence(f"{goal_name} is just across the corridor ({_meters(total)})."), goal.floor, goal.id, total)
        )
        return steps

    segs = [
        _Seg(a, b, e, _unit(graph.nodes[b].x - graph.nodes[a].x, graph.nodes[b].y - graph.nodes[a].y))
        for a, b, e in zip(path, path[1:], edges)
    ]
    on_path = set(path)
    goal_room = graph.room_at(goal.id)
    skip_rooms = {r.id for r in (graph.room_at(start.id), goal_room) if r}

    def is_arrival_stub(k: int) -> bool:
        # An open room (a lounge without walls) is not "on your left": the route ends inside it.
        s = segs[k]
        return (
            k == len(segs) - 1
            and not s.edge.vertical
            and s.length <= STUB_MAX_M
            and graph.nodes[s.b].type == "door"
            and not (goal_room is not None and goal_room.open)
        )

    heading: tuple[float, float] | None = None  # None = we don't know which way the user faces
    carry = 0.0  # stub meters folded into the next walk step
    i = 0
    while i < len(segs):
        seg = segs[i]

        if seg.edge.vertical:
            j = i
            while j + 1 < len(segs) and segs[j + 1].edge.kind == seg.edge.kind:
                j += 1
            low, high = graph.nodes[seg.a], graph.nodes[segs[j].b]
            direction = "up" if high.z > low.z else "down"
            steps.append(
                Step(
                    "floor_change",
                    f"Take {graph.describe(seg.a)} {direction} to floor {high.floor}.",
                    low.floor,
                    seg.a,
                    sum(s.length for s in segs[i : j + 1]),
                    _door_signs(graph, high.building, high.floor),
                )
            )
            heading, carry = None, 0.0
            i = j + 1
            continue

        if heading is not None and is_arrival_stub(i):
            side = _side(heading, seg.vec)
            where = "straight ahead" if side == "ahead" else f"on your {side}"
            steps.append(Step("arrive", _sentence(f"{goal_name} is {where}."), goal.floor, seg.a, seg.length))
            i += 1
            continue

        is_stub = (
            heading is None
            and seg.length <= STUB_MAX_M
            and graph.nodes[seg.a].type in LANDMARK_TYPES
            and i + 1 < len(segs)
            and not segs[i + 1].edge.vertical
        )
        if is_stub:
            carry += seg.length
            i += 1
            continue

        j = i
        while (
            j + 1 < len(segs)
            and not segs[j + 1].edge.vertical
            and not is_arrival_stub(j + 1)
            and abs(_signed_angle(segs[j].vec, segs[j + 1].vec)) <= TURN_DEG
        ):
            j += 1
        leg = segs[i : j + 1]
        length = sum(s.length for s in leg) + carry
        carry = 0.0
        leg_heading = _unit(sum(s.vec[0] * s.length for s in leg), sum(s.vec[1] * s.length for s in leg))
        passed, at_end = _landmarks(graph, leg, leg_heading, on_path, skip_rooms)
        names = [m.name for m in passed[:2]]
        end = graph.nodes[leg[-1].b]
        entering = end.type in MOVER_TYPES and j + 1 < len(segs) and segs[j + 1].edge.vertical

        if heading is None:
            if names:
                text = f"Walk along the corridor past {_join(names)} ({_meters(length)})."
            elif at_end and not entering:
                text = f"Walk along the corridor to {at_end[0].name} ({_meters(length)})."
            else:
                target = _next_landmark(graph, path[j + 1 :]) or graph.describe(end.id)
                text = f"Walk along the corridor toward {target} ({_meters(length)})."
        else:
            turn = _turn(heading, leg_heading)
            if entering and length <= STUB_MAX_M:
                lead = {"straight": "Continue", "back": "Turn around", "left": "Turn left", "right": "Turn right"}
                text = f"{lead[turn]} to {graph.describe(end.id)}."
            else:
                lead = {
                    "straight": "Continue straight",
                    "back": "Turn around and walk",
                    "left": "Turn left and walk",
                    "right": "Turn right and walk",
                }
                text = f"{lead[turn]} {_meters(length)}" + (f", past {_join(names)}." if names else ".")

        # The way leads through another room (the Writing Center is inside S510).
        through = [graph.room_at(s.b) for s in leg if s.b != goal.id and graph.nodes[s.b].type == "door"]
        if through := [r.title for r in through if r is not None]:
            text = f"{text[:-1]}, through {_join(through)}."

        checkpoint = None
        sided = next((m for m in passed if m.side in ("left", "right")), None)
        if sided:
            checkpoint = f"You should pass {sided.name} on your {sided.side}."
        else:
            sided = next((m for m in at_end if m.side in ("left", "right")), None)
            if sided:
                checkpoint = f"You should reach {sided.name} on your {sided.side}."

        steps.append(Step("walk", text, graph.nodes[leg[0].a].floor, leg[0].a, length, checkpoint))
        heading = leg_heading
        i = j + 1

    if steps[-1].kind != "arrive":
        steps.append(Step("arrive", f"You have arrived at {goal_name}.", goal.floor, goal.id))
    return steps
