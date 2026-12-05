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

from .graph import STEP_KINDS, Edge, Graph

# Assumed walking speed from the design doc, used for time estimates.
WALKING_SPEED_MPS = 1.2


@dataclass(frozen=True)
class RouteResult:
    path: list[str]
    edges: list[Edge]
    distance: float
    seconds: float


def edge_cost(edge: Edge, in_elevator: bool = False) -> float:
    # Consecutive elevator edges are one ride through intermediate mapped floors.
    wait = 0 if in_elevator and edge.kind == "elevator" else edge.wait_s
    return edge.distance + wait * WALKING_SPEED_MPS


def edge_usable(
    edge: Edge,
    accessible: bool = False,
    blocked: Collection[frozenset[str]] = (),
) -> bool:
    """False if the edge is closed, or if accessible mode forbids it.

    Accessible mode never uses stairs or escalators, even if an edge is mislabelled.
    """
    if edge.blocked or edge.key in blocked:
        return False
    if accessible and (not edge.accessible or edge.kind in STEP_KINDS):
        return False
    return True


def route_seconds(edges: list[Edge]) -> float:
    return sum(
        edge_cost(edge, i > 0 and edges[i - 1].kind == "elevator")
        for i, edge in enumerate(edges)
    ) / WALKING_SPEED_MPS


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
    # Reaching a landing on foot and arriving in the elevator have different onward costs.
    initial = (start, False)
    queue = [(heuristic(start), 0.0, next(tie), initial)]
    best = {initial: 0.0}
    parent: dict[tuple[str, bool], tuple[tuple[str, bool], Edge]] = {}

    while queue:
        _, cost, _, state = heapq.heappop(queue)
        if cost > best[state]:
            continue  # stale queue entry
        current, in_elevator = state

        if current == goal:
            path, edges = [goal], []
            while state != initial:
                state, edge = parent[state]
                path.append(state[0])
                edges.append(edge)
            path.reverse()
            edges.reverse()
            distance = sum(e.distance for e in edges)
            return RouteResult(path, edges, distance, route_seconds(edges))

        for edge in graph.adjacency.get(current, []):
            if not edge_usable(edge, accessible, blocked):
                continue
            neighbor = edge.other(current)
            onward = (neighbor, edge.kind == "elevator")
            new_cost = cost + edge_cost(edge, in_elevator)
            if new_cost < best.get(onward, math.inf):
                best[onward] = new_cost
                parent[onward] = (state, edge)
                heapq.heappush(queue, (new_cost + heuristic(neighbor), new_cost, next(tie), onward))

    return None
