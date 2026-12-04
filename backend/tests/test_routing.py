"""Cross-floor routing, accessible mode and closures on the 2-floor building."""

import itertools

import pytest

from app.navigation.astar import WALKING_SPEED_MPS, edge_usable
from app.navigation.graph import Edge
from app.navigation.planner import RouteError, plan_route

F12_EAST_CORRIDOR = frozenset({"F12-C6", "F12-C7"})


def test_same_floor_route(graph):
    plan = plan_route(graph, "F1205", "F1201")
    assert plan.path[0] == "F1205-D" and plan.path[-1] == "F1201-D"
    assert plan.distance == 35.0
    assert plan.floors == [12]
    assert plan.validation.valid


def test_cross_floor_route_takes_nearby_stairs(graph):
    plan = plan_route(graph, "F1112", "F1207")
    assert plan.floors == [11, 12]
    assert plan.distance == 29.0
    assert plan.validation.uses_stairs and not plan.validation.uses_elevator
    assert "F11-STAIR-E" in plan.path and "F12-STAIR-E" in plan.path
    assert plan.walking_seconds == pytest.approx(29 / WALKING_SPEED_MPS, abs=0.1)


def test_accessible_route_takes_elevator(graph):
    plan = plan_route(graph, "F1112", "F1207", accessible=True)
    assert plan.validation.uses_elevator and not plan.validation.uses_stairs
    assert plan.distance == 52.0
    assert plan.walking_seconds == pytest.approx(52 / WALKING_SPEED_MPS + 30, abs=0.1)


def test_accessible_mode_never_uses_stairs_for_any_room_pair(graph):
    for a, b in itertools.permutations(sorted(graph.rooms), 2):
        plan = plan_route(graph, a, b, accessible=True)
        assert plan.validation.valid, (a, b)
        assert not plan.validation.uses_stairs, (a, b)


def test_mislabelled_stairs_are_still_avoided_in_accessible_mode():
    stairs = Edge("a", "b", 12, accessible=True, kind="stairs")
    assert edge_usable(stairs, accessible=False)
    assert not edge_usable(stairs, accessible=True)


def test_closed_corridor_reroutes_via_other_floor(graph):
    plan = plan_route(graph, "F1205", "F1207", blocked={F12_EAST_CORRIDOR})
    hops = {frozenset(h) for h in zip(plan.path, plan.path[1:])}
    assert F12_EAST_CORRIDOR not in hops
    assert plan.floors == [12, 11, 12]
    assert plan.distance == 68.0  # elevator down, east stairs back up


def test_closure_can_leave_no_step_free_route(graph):
    with pytest.raises(RouteError) as err:
        plan_route(graph, "F1205", "F1207", accessible=True, blocked={F12_EAST_CORRIDOR})
    assert err.value.code == "no_route"
    assert "No step-free route" in err.value.message


def test_unknown_destination(graph):
    with pytest.raises(RouteError) as err:
        plan_route(graph, "F1205", "F1299")
    assert err.value.code == "unknown_location"


def test_room_ids_are_case_insensitive(graph):
    assert plan_route(graph, "f1205", "f1201").distance == 35.0


def test_route_from_landmark_node(graph):
    plan = plan_route(graph, "F11-ELEV", "F1201")
    assert plan.start == "F11-ELEV"
    assert plan.floors == [11, 12]
