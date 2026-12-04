"""A* shortest path over the building graph (design doc section 4).

Routes are always computed here, never by the LLM.

Edge cost is the walking distance plus any waiting time (elevators) turned
into meters at walking speed, so A* minimizes travel time. The heuristic is
the 3D straight-line distance to the goal. Every edge's distance is at least
its straight-line length (checked by navigation.checks), so the heuristic
never overestimates and A* returns a shortest route.
"""

from __future__ import annotations

import heapq
import itertools
import math
from collections.abc import Collection
from dataclasses import dataclass

from .graph import Edge, Graph

# Assumed walking speed from the design doc, used for time estimates.
WALKING_SPEED_MPS = 1.2


@dataclass(frozen=True)
class RouteResult:
    path: list[str]
    edges: list[Edge]
    distance: float
    seconds: float


def edge_cost(edge: Edge) -> float:
    return edge.distance + edge.wait_s * WALKING_SPEED_MPS


def edge_usable(
    edge: Edge,
    accessible: bool = False,
    blocked: Collection[frozenset[str]] = (),
) -> bool:
    """False if the edge is closed, or if accessible mode forbids it.

    Accessible mode never uses stairs, even if an edge is mislabelled.
    """
    if edge.blocked or edge.key in blocked:
        return False
    if accessible and (not edge.accessible or edge.kind == "stairs"):
        return False
    return True


def route_seconds(edges: list[Edge]) -> float:
    return sum(e.distance for e in edges) / WALKING_SPEED_MPS + sum(e.wait_s for e in edges)


def astar(
    graph: Graph,
    start: str,
    goal: str,
    accessible: bool = False,
    blocked: Collection[frozenset[str]] = (),
) -> RouteResult | None:
    """Shortest route between two node ids, or None if the goal is unreachable.

    accessible: only use step-free edges (no stairs).
    blocked: extra edges to treat as closed, e.g. {frozenset({"B", "C"})}.
    """
    if start not in graph.nodes or goal not in graph.nodes:
        raise KeyError(start if start not in graph.nodes else goal)

    target = graph.nodes[goal].xyz

    def heuristic(node_id: str) -> float:
        return math.dist(graph.nodes[node_id].xyz, target)

    tie = itertools.count()  # keeps heap order deterministic on equal costs
    queue: list[tuple[float, float, int, str]] = [(heuristic(start), 0.0, next(tie), start)]
    best: dict[str, float] = {start: 0.0}
    parent: dict[str, tuple[str, Edge]] = {}

    while queue:
        _, cost, _, current = heapq.heappop(queue)
        if cost > best[current]:
            continue  # stale queue entry

        if current == goal:
            path, edges = [goal], []
            while path[-1] != start:
                prev, edge = parent[path[-1]]
                path.append(prev)
                edges.append(edge)
            path.reverse()
            edges.reverse()
            distance = sum(e.distance for e in edges)
            return RouteResult(path, edges, distance, route_seconds(edges))

        for edge in graph.adjacency.get(current, []):
            if not edge_usable(edge, accessible, blocked):
                continue
            neighbor = edge.other(current)
            new_cost = cost + edge_cost(edge)
            if new_cost < best.get(neighbor, math.inf):
                best[neighbor] = new_cost
                parent[neighbor] = (current, edge)
                heapq.heappush(queue, (new_cost + heuristic(neighbor), new_cost, next(tie), neighbor))

    return None
