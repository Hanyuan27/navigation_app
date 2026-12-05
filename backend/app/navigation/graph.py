"""Building graph loaded from the floor JSON files in data/floors/.

The same JSON also drives the 3D and 2D views in the frontend (through
GET /api/building), so the route and the model always share one set of
coordinates (design doc section 3).

Floor file format (one file per floor):
- building, floor, elevation (meters; every node on the floor gets z = elevation)
- outline: building footprint polygon [[x, y], ...]
- rooms: {id, name?, label?, type, entrance} plus a shape: either x, y, width,
  depth (x/y is the south-west corner, width runs along x, depth along y) or
  polygon [[x, y], ...]. entrance is a node id. A room whose id is a room
  number (F1301, S531A) is "numbered"; other ids (F13-SOUTH-LOUNGE) are rooms
  without a number on the door, shown by name. label is an optional short
  map label (defaults to the name). open: true marks a space without walls
  (a lounge you walk through); its entrance may be anywhere inside it.
- areas (optional): non-destination spaces drawn in 3D and 2D (stairs,
  elevators, escalators, elevator lobbies, unlabeled spaces), with the same
  shape fields, an optional door [x, y] and an optional open: true (no walls)
- nodes: {id, x, y, type, label?, room?} - door, junction, stairs, elevator, escalator
- edges: {from, to, accessible, distance?, type?, blocked?, wait_s?}
  Edges are undirected. distance defaults to the straight-line distance.
  Cross-floor edges link stairs/elevator/escalator nodes on different floors
  and must say type "stairs", "elevator" or "escalator". They may reference
  nodes in other floor files: all files are loaded before any edge is added.
"""

from __future__ import annotations

import json
import math
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

VERTICAL_KINDS = frozenset({"stairs", "elevator", "escalator"})
STEP_KINDS = frozenset({"stairs", "escalator"})  # never step-free
LANDMARK_TYPES = frozenset({"door", "stairs", "elevator", "escalator"})  # things a person can see
# A room number as printed on a door sign: building letter, digits, optional suffix.
ROOM_NUMBER = re.compile(r"[A-Z]\d{3,4}[A-Z]?")

Point = tuple[float, float]


class FloorDataError(ValueError):
    """Floor JSON is malformed in a way that would break routing."""


@dataclass(frozen=True)
class Node:
    id: str
    x: float
    y: float
    z: float
    floor: int
    building: str
    type: str
    label: str | None = None
    room: str | None = None

    @property
    def xyz(self) -> tuple[float, float, float]:
        return (self.x, self.y, self.z)


@dataclass(frozen=True)
class Room:
    id: str
    name: str
    type: str
    building: str
    floor: int
    x: float  # bounding box; the polygon, when given, is the real shape
    y: float
    width: float
    depth: float
    entrance: str
    polygon: tuple[Point, ...] | None = None
    label: str | None = None
    open: bool = False  # no walls: a lounge or hall people walk through

    @property
    def numbered(self) -> bool:
        """True when the id is the number on the door sign (F1301), not a name-based id."""
        return ROOM_NUMBER.fullmatch(self.id) is not None

    @property
    def outline(self) -> tuple[Point, ...]:
        if self.polygon:
            return self.polygon
        x0, y0, x1, y1 = self.x, self.y, self.x + self.width, self.y + self.depth
        return ((x0, y0), (x1, y0), (x1, y1), (x0, y1))

    @property
    def center(self) -> Point:
        """A point inside the room, for labels."""
        return label_point(self.outline)

    @property
    def title(self) -> str:
        """How a person refers to the room: 'F1301', 'S533 Media Center' or 'the South Lounge'."""
        if not self.numbered:
            return f"the {self.name}"
        return self.id if self.name in ("", self.id) else f"{self.id} {self.name}"


def polygon_area(points: tuple[Point, ...] | list[Point]) -> float:
    """Signed area (shoelace): positive when counter-clockwise."""
    return sum(ax * by - bx * ay for (ax, ay), (bx, by) in zip(points, [*points[1:], points[0]])) / 2


def point_in_polygon(x: float, y: float, points: tuple[Point, ...] | list[Point]) -> bool:
    inside = False
    for (ax, ay), (bx, by) in zip(points, [*points[1:], points[0]]):
        if (ay > y) != (by > y) and x < ax + (y - ay) * (bx - ax) / (by - ay):
            inside = not inside
    return inside


def distance_to_boundary(x: float, y: float, points: tuple[Point, ...] | list[Point]) -> float:
    best = math.inf
    for (ax, ay), (bx, by) in zip(points, [*points[1:], points[0]]):
        dx, dy = bx - ax, by - ay
        length2 = dx * dx + dy * dy
        t = 0.0 if length2 == 0 else max(0.0, min(1.0, ((x - ax) * dx + (y - ay) * dy) / length2))
        best = min(best, math.hypot(x - (ax + t * dx), y - (ay + t * dy)))
    return best


def label_point(points: tuple[Point, ...] | list[Point]) -> Point:
    """The centroid when it lies inside the shape (rectangles, most rooms); otherwise the
    middle of the widest horizontal run through the shape, so L-shaped rooms get a label
    inside them."""
    area = polygon_area(points)
    if abs(area) > 1e-9:
        pairs = list(zip(points, [*points[1:], points[0]]))
        cx = sum((ax + bx) * (ax * by - bx * ay) for (ax, ay), (bx, by) in pairs) / (6 * area)
        cy = sum((ay + by) * (ax * by - bx * ay) for (ax, ay), (bx, by) in pairs) / (6 * area)
        if point_in_polygon(cx, cy, points):
            return (cx, cy)
    ys = sorted({p[1] for p in points})
    best: tuple[float, Point] | None = None
    for y0, y1 in zip(ys, ys[1:]):
        y = (y0 + y1) / 2
        xs = sorted(
            ax + (y - ay) * (bx - ax) / (by - ay)
            for (ax, ay), (bx, by) in zip(points, [*points[1:], points[0]])
            if (ay > y) != (by > y)
        )
        for left, right in zip(xs[::2], xs[1::2]):
            if best is None or right - left > best[0]:
                best = (right - left, ((left + right) / 2, y))
    if best:
        return best[1]
    return (sum(p[0] for p in points) / len(points), sum(p[1] for p in points) / len(points))


def parse_shape(raw: dict[str, Any], where: str) -> tuple[float, float, float, float, tuple[Point, ...] | None]:
    """x, y, width, depth and the polygon (if any) of a room or area."""
    if "polygon" in raw:
        try:
            polygon = tuple((float(x), float(y)) for x, y in raw["polygon"])
        except (TypeError, ValueError):
            raise FloorDataError(f"{where}: polygon must be a list of [x, y] points") from None
        if len(polygon) < 3 or abs(polygon_area(polygon)) < 1e-6:
            raise FloorDataError(f"{where}: polygon needs at least 3 points and a non-zero area")
        xs, ys = [p[0] for p in polygon], [p[1] for p in polygon]
        return min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys), polygon
    try:
        return float(raw["x"]), float(raw["y"]), float(raw["width"]), float(raw["depth"]), None
    except KeyError as exc:
        raise FloorDataError(f"{where}: needs a polygon or x, y, width and depth (missing {exc.args[0]!r})") from None


@dataclass(frozen=True)
class Edge:
    a: str
    b: str
    distance: float
    accessible: bool
    kind: str = "corridor"
    blocked: bool = False
    wait_s: float = 0.0

    @property
    def key(self) -> frozenset[str]:
        return frozenset((self.a, self.b))

    @property
    def vertical(self) -> bool:
        return self.kind in VERTICAL_KINDS

    def other(self, node_id: str) -> str:
        return self.b if node_id == self.a else self.a


@dataclass(frozen=True)
class Floor:
    building: str
    floor: int
    elevation: float
    source: str
    data: dict[str, Any]


@dataclass
class Graph:
    floors: list[Floor] = field(default_factory=list)
    nodes: dict[str, Node] = field(default_factory=dict)
    rooms: dict[str, Room] = field(default_factory=dict)
    edges: list[Edge] = field(default_factory=list)
    adjacency: dict[str, list[Edge]] = field(default_factory=dict)
    _edge_index: dict[frozenset[str], Edge] = field(default_factory=dict, repr=False)

    # ----- building -------------------------------------------------------
    def add_node(self, node: Node) -> None:
        self.nodes[node.id] = node
        self.adjacency.setdefault(node.id, [])

    def add_edge(self, edge: Edge) -> None:
        self.edges.append(edge)
        self.adjacency[edge.a].append(edge)
        self.adjacency[edge.b].append(edge)
        known = self._edge_index.get(edge.key)
        if known is None or edge.distance < known.distance:
            self._edge_index[edge.key] = edge

    # ----- lookups --------------------------------------------------------
    def edge_between(self, a: str, b: str) -> Edge | None:
        return self._edge_index.get(frozenset((a, b)))

    def floor_numbers(self) -> list[int]:
        return sorted({f.floor for f in self.floors})

    def find_id(self, ref: str) -> str | None:
        """Exact room or node id for ref, ignoring case and surrounding spaces."""
        ref = ref.strip()
        if ref in self.rooms or ref in self.nodes:
            return ref
        folded = ref.upper()
        for key in (*self.rooms, *self.nodes):
            if key.upper() == folded:
                return key
        return None

    def resolve(self, ref: str) -> str:
        """Room id -> its entrance node; node id -> itself. KeyError if unknown."""
        key = self.find_id(ref)
        if key is None:
            raise KeyError(ref)
        room = self.rooms.get(key)
        return room.entrance if room else key

    def room_at(self, node_id: str) -> Room | None:
        """The room whose entrance is node_id, if any."""
        node = self.nodes.get(node_id)
        if node and node.room and node.room in self.rooms:
            return self.rooms[node.room]
        for room in self.rooms.values():
            if room.entrance == node_id:
                return room
        return None

    def neighbors_of_type(self, node_id: str, node_type: str) -> list[Node]:
        out = []
        for edge in self.adjacency.get(node_id, []):
            other = self.nodes[edge.other(node_id)]
            if other.type == node_type and not edge.vertical:
                out.append(other)
        return out

    def building_name(self, building: str) -> str:
        """The building's name from its floor files, e.g. 'Fiterman Hall'."""
        for floor in self.floors:
            if floor.building == building and floor.data.get("building_name"):
                return str(floor.data["building_name"])
        return f"building {building}"

    def describe(self, node_id: str) -> str:
        """Short human label for a node, e.g. 'F1205', 'the South Lounge' or 'the east stairs'."""
        node = self.nodes[node_id]
        room = self.room_at(node_id)
        if room:
            return room.id if room.numbered else room.title
        if node.type in ("stairs", "elevator", "escalator"):
            label = node.label or node.type
            return label if label[:1].isupper() else f"the {label}"  # "Stair A", but "the west stairs"
        if node.label:
            return node.label
        # A bare corridor junction: name it after the closest thing a person can see.
        visible = [
            n
            for n in self.nodes.values()
            if n.type in LANDMARK_TYPES and n.floor == node.floor and n.building == node.building
        ]
        if visible:
            nearest = min(visible, key=lambda n: (math.dist(n.xyz, node.xyz), n.id))
            return f"the corridor by {self.describe(nearest.id)}"
        return node_id


def _node_from_json(raw: dict[str, Any], building: str, floor: int, elevation: float) -> Node:
    return Node(
        id=str(raw["id"]),
        x=float(raw["x"]),
        y=float(raw["y"]),
        z=float(raw.get("z", elevation)),
        floor=floor,
        building=building,
        type=str(raw.get("type", "junction")),
        label=raw.get("label"),
        room=raw.get("room"),
    )


def _room_from_json(raw: dict[str, Any], building: str, floor: int, source: str) -> Room:
    room_id = str(raw["id"])
    x, y, width, depth, polygon = parse_shape(raw, f"{source}: room {room_id}")
    return Room(
        id=room_id,
        name=str(raw.get("name", room_id)),
        type=str(raw.get("type", "room")),
        building=building,
        floor=floor,
        x=x,
        y=y,
        width=width,
        depth=depth,
        entrance=str(raw["entrance"]),
        polygon=polygon,
        label=str(raw["label"]) if raw.get("label") else None,
        open=bool(raw.get("open", False)),
    )


def load_graph(data_dir: Path) -> Graph:
    """Load every *.json floor file in data_dir into one graph."""
    files = sorted(Path(data_dir).glob("*.json"))
    if not files:
        raise FloorDataError(f"No floor JSON files found in {data_dir}")

    graph = Graph()
    pending: list[tuple[str, dict[str, Any]]] = []
    seen_floors: set[tuple[str, int]] = set()

    for path in files:
        data = json.loads(path.read_text(encoding="utf-8"))
        try:
            building, floor = str(data["building"]), int(data["floor"])
        except KeyError as exc:
            raise FloorDataError(f"{path.name}: missing {exc.args[0]!r}") from None
        if (building, floor) in seen_floors:
            raise FloorDataError(f"{path.name}: floor {building}{floor} is defined twice")
        seen_floors.add((building, floor))
        elevation = float(data.get("elevation", 0.0))
        graph.floors.append(Floor(building, floor, elevation, path.name, data))

        for raw in data.get("nodes", []):
            node = _node_from_json(raw, building, floor, elevation)
            if node.id in graph.nodes:
                raise FloorDataError(f"{path.name}: duplicate node id {node.id}")
            graph.add_node(node)

        for raw in data.get("rooms", []):
            room = _room_from_json(raw, building, floor, path.name)
            if room.id in graph.rooms:
                raise FloorDataError(f"{path.name}: duplicate room id {room.id}")
            graph.rooms[room.id] = room
        for raw in data.get("areas", []):
            parse_shape(raw, f"{path.name}: area {raw.get('id', '?')}")

        pending.extend((path.name, raw) for raw in data.get("edges", []))

    # Second pass: edges may point at nodes defined in other floor files.
    for source, raw in pending:
        a, b = str(raw["from"]), str(raw["to"])
        for end in (a, b):
            if end not in graph.nodes:
                raise FloorDataError(f"{source}: edge {a}-{b} uses unknown node {end}")
        if "accessible" not in raw:
            raise FloorDataError(f"{source}: edge {a}-{b} must say whether it is accessible")
        straight = math.dist(graph.nodes[a].xyz, graph.nodes[b].xyz)
        graph.add_edge(
            Edge(
                a=a,
                b=b,
                distance=float(raw.get("distance", straight)),
                accessible=bool(raw["accessible"]),
                kind=str(raw.get("type", "corridor")),
                blocked=bool(raw.get("blocked", False)),
                wait_s=float(raw.get("wait_s", 0.0)),
            )
        )

    for room in graph.rooms.values():
        if room.entrance not in graph.nodes:
            raise FloorDataError(f"room {room.id}: entrance {room.entrance} is not a node")

    graph.floors.sort(key=lambda f: (f.building, f.floor))
    return graph
