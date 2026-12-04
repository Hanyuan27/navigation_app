"""Building graph loaded from the floor JSON files in data/floors/.

The same JSON also drives the 3D and 2D views in the frontend (through
GET /api/building), so the route and the model always share one set of
coordinates (design doc section 3).

Floor file format (one file per floor):
- building, floor, elevation (meters; every node on the floor gets z = elevation)
- outline: building footprint polygon [[x, y], ...]
- rooms: {id, name, type, x, y, width, depth, entrance} - x/y is the room's
  south-west corner, width runs along x, depth along y; entrance is a node id
- areas (optional): non-destination spaces drawn in 3D (stairs, elevators)
- nodes: {id, x, y, type, label?, room?} - door, junction, stairs, elevator, ...
- edges: {from, to, accessible, distance?, type?, blocked?, wait_s?}
  Edges are undirected. distance defaults to the straight-line distance.
  Cross-floor edges link stairs/elevator nodes on different floors and must
  say type "stairs" or "elevator". They may reference nodes in other floor
  files: all files are loaded before any edge is added.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

VERTICAL_KINDS = frozenset({"stairs", "elevator"})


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
    x: float
    y: float
    width: float
    depth: float
    entrance: str

    @property
    def center(self) -> tuple[float, float]:
        return (self.x + self.width / 2, self.y + self.depth / 2)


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

    def describe(self, node_id: str) -> str:
        """Short human label for a node, e.g. 'F1205' or 'the east stairs'."""
        node = self.nodes[node_id]
        room = self.room_at(node_id)
        if room:
            return room.id
        if node.type in ("stairs", "elevator"):
            return f"the {node.label or node.type}"
        if node.label:
            return node.label
        # A bare corridor junction: name it after the closest thing a person can see.
        visible = [
            n
            for n in self.nodes.values()
            if n.type in ("door", "stairs", "elevator") and n.floor == node.floor and n.building == node.building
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


def _room_from_json(raw: dict[str, Any], building: str, floor: int) -> Room:
    return Room(
        id=str(raw["id"]),
        name=str(raw.get("name", raw["id"])),
        type=str(raw.get("type", "room")),
        building=building,
        floor=floor,
        x=float(raw["x"]),
        y=float(raw["y"]),
        width=float(raw["width"]),
        depth=float(raw["depth"]),
        entrance=str(raw["entrance"]),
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
            room = _room_from_json(raw, building, floor)
            if room.id in graph.rooms:
                raise FloorDataError(f"{path.name}: duplicate room id {room.id}")
            graph.rooms[room.id] = room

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
