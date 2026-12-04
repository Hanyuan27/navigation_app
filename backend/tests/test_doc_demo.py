"""A* reproduces the results table in the design doc (section 4)."""

import pytest

from app.navigation.astar import WALKING_SPEED_MPS, astar


@pytest.mark.parametrize(
    "goal, path, distance",
    [
        ("F1201", ["S", "A", "B", "C", "F1201"], 38.5),
        ("F1202", ["S", "A", "B", "F1202"], 27.5),
        ("F1203", ["S", "A", "F1203"], 16.5),
    ],
)
def test_doc_results_table(doc_graph, goal, path, distance):
    result = astar(doc_graph, "S", goal)
    assert result is not None
    assert result.path == path
    assert result.distance == distance


def test_closed_corridor_reroutes(doc_graph):
    result = astar(doc_graph, "S", "F1201", blocked={frozenset({"B", "C"})})
    assert result is not None
    assert result.distance == 51.5  # doc: S -> A -> B -> E -> F -> C -> F1201 (or an equal-length detour)
    hops = {frozenset(hop) for hop in zip(result.path, result.path[1:])}
    assert frozenset({"B", "C"}) not in hops


def test_walking_time_uses_doc_speed(doc_graph):
    result = astar(doc_graph, "S", "F1201")
    assert result is not None
    assert result.seconds == pytest.approx(38.5 / WALKING_SPEED_MPS)


def test_unreachable_goal_returns_none(doc_graph):
    assert astar(doc_graph, "S", "F1201", blocked={frozenset({"C", "F1201"})}) is None


def test_unknown_node_raises(doc_graph):
    with pytest.raises(KeyError):
        astar(doc_graph, "S", "NOPE")
