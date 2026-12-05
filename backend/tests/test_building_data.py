"""The shipped floor data and the digitizing checks."""

import json

import pytest

from app.campus import Campus, CampusBuilding, CampusDataError, load_campus
from app.navigation.checks import check_campus, check_graph
from app.navigation.graph import FloorDataError, load_graph


def test_shipped_data_has_no_problems(graph, campus):
    assert check_graph(graph) == []
    assert check_campus(graph, campus) == []


def test_campus_check_catches_a_room_in_the_wrong_building(graph):
    other = CampusBuilding("F", "Fiterman Hall", "", ("G",), "G100", (40.7, -74.0), radius_m=50)
    issues = check_campus(graph, Campus("test", (other,)))
    assert any("F1205" in i.message and i.level == "error" for i in issues)


def test_campus_file_rejects_shared_prefixes(tmp_path):
    building = {"name": "A", "room_prefixes": ["F"], "center": [40.7, -74.0], "radius_m": 50}
    path = tmp_path / "campus.json"
    path.write_text(json.dumps({"buildings": [{"id": "A", **building}, {"id": "B", **building}]}), encoding="utf-8")
    with pytest.raises(CampusDataError, match="already used"):
        load_campus(path)


def test_hackathon_scope_two_floors_10_to_20_rooms(graph):
    assert graph.floor_numbers() == [11, 12]
    assert 10 <= len(graph.rooms) <= 20


def test_floor_elevation_sets_node_height(graph):
    assert graph.nodes["F11-C0"].z == 0
    assert graph.nodes["F12-C0"].z == 4


def test_stairs_and_elevator_links(graph):
    stairs = [e for e in graph.edges if e.kind == "stairs"]
    elevators = [e for e in graph.edges if e.kind == "elevator"]
    assert len(stairs) == 2 and all(not e.accessible for e in stairs)
    assert len(elevators) == 1 and all(e.accessible and e.wait_s > 0 for e in elevators)


def _write_floor(tmp_path, **overrides):
    floor = {
        "building": "T",
        "floor": 1,
        "elevation": 0,
        "rooms": [{"id": "T101", "x": 0, "y": 1, "width": 4, "depth": 4, "entrance": "T101-D"}],
        "nodes": [
            {"id": "J1", "x": 0, "y": 0, "type": "junction"},
            {"id": "J2", "x": 10, "y": 0, "type": "junction"},
            {"id": "T101-D", "x": 2, "y": 1, "type": "door", "room": "T101"},
        ],
        "edges": [
            {"from": "J1", "to": "J2", "distance": 10, "accessible": True},
            {"from": "J1", "to": "T101-D", "accessible": True},
        ],
    }
    floor.update(overrides)
    (tmp_path / "t1.json").write_text(json.dumps(floor), encoding="utf-8")


def test_missing_distance_defaults_to_straight_line(tmp_path):
    _write_floor(tmp_path)
    graph = load_graph(tmp_path)
    assert graph.edge_between("J1", "T101-D").distance == pytest.approx(5**0.5)
    assert check_graph(graph) == []


def test_checks_catch_digitizing_mistakes(tmp_path):
    _write_floor(
        tmp_path,
        rooms=[{"id": "T101", "x": 0, "y": 3, "width": 4, "depth": 4, "entrance": "T101-D"}],  # door off the wall
        edges=[
            {"from": "J1", "to": "J2", "distance": 8, "accessible": True},  # shorter than 10 m straight line
            {"from": "J1", "to": "T101-D", "accessible": True},
            {"from": "J2", "to": "T101-D", "accessible": True, "type": "stairs"},  # accessible stairs
        ],
    )
    messages = " | ".join(i.message for i in check_graph(load_graph(tmp_path)))
    assert "shorter than the straight line" in messages
    assert "stairs can never be accessible" in messages
    assert "not on the room's walls" in messages


def test_loader_rejects_unknown_node(tmp_path):
    _write_floor(tmp_path, edges=[{"from": "J1", "to": "GHOST", "accessible": True}])
    with pytest.raises(FloorDataError, match="unknown node GHOST"):
        load_graph(tmp_path)


def test_loader_requires_accessible_flag(tmp_path):
    _write_floor(tmp_path, edges=[{"from": "J1", "to": "J2", "distance": 10}])
    with pytest.raises(FloorDataError, match="accessible"):
        load_graph(tmp_path)


def test_loader_rejects_duplicate_ids(tmp_path):
    _write_floor(tmp_path)
    (tmp_path / "t2.json").write_text(
        json.dumps({"building": "T", "floor": 2, "nodes": [{"id": "J1", "x": 0, "y": 0}], "edges": []}),
        encoding="utf-8",
    )
    with pytest.raises(FloorDataError, match="duplicate node id J1"):
        load_graph(tmp_path)


def test_polygon_rooms_load_with_their_bounding_box(tmp_path):
    # An L-shaped room: the door sits on the inner corner's wall, not on the bounding box.
    l_room = {"id": "T101", "polygon": [[0, 1], [6, 1], [6, 3], [2, 3], [2, 6], [0, 6]], "entrance": "T101-D"}
    _write_floor(tmp_path, rooms=[l_room], nodes=[
        {"id": "J1", "x": 0, "y": 0, "type": "junction"},
        {"id": "J2", "x": 10, "y": 0, "type": "junction"},
        {"id": "T101-D", "x": 4, "y": 3, "type": "door", "room": "T101"},
    ])
    graph = load_graph(tmp_path)
    room = graph.rooms["T101"]
    assert (room.x, room.y, room.width, room.depth) == (0, 1, 6, 5)
    assert check_graph(graph) == []


def test_open_rooms_have_their_entrance_inside(tmp_path):
    # A lounge without walls: its entrance may be in the middle of it, but not outside it.
    lounge = {"id": "T-LOUNGE", "name": "Lounge", "type": "lounge", "open": True, "x": 0, "y": 1, "width": 6, "depth": 6, "entrance": "T-LOUNGE-D"}
    nodes = [
        {"id": "J1", "x": 0, "y": 0, "type": "junction"},
        {"id": "J2", "x": 10, "y": 0, "type": "junction"},
        {"id": "T-LOUNGE-D", "x": 3, "y": 4, "type": "door", "room": "T-LOUNGE"},
    ]
    edges = [{"from": "J1", "to": "J2", "distance": 10, "accessible": True}, {"from": "J1", "to": "T-LOUNGE-D", "accessible": True}]
    _write_floor(tmp_path, rooms=[lounge], nodes=nodes, edges=edges)
    graph = load_graph(tmp_path)
    assert graph.rooms["T-LOUNGE"].open and check_graph(graph) == []
    nodes[2] = {**nodes[2], "x": 9}
    _write_floor(tmp_path, rooms=[lounge], nodes=nodes, edges=edges)
    assert "outside the open room" in " | ".join(i.message for i in check_graph(load_graph(tmp_path)))


def test_loader_rejects_a_bad_polygon(tmp_path):
    _write_floor(tmp_path, rooms=[{"id": "T101", "polygon": [[0, 1], [4, 1]], "entrance": "T101-D"}])
    with pytest.raises(FloorDataError, match="polygon"):
        load_graph(tmp_path)


def test_checks_catch_wrong_floor_numbers_and_accessible_escalators(tmp_path):
    _write_floor(
        tmp_path,
        rooms=[{"id": "T201", "x": 0, "y": 1, "width": 4, "depth": 4, "entrance": "T101-D"}],  # floor 2 number on floor 1
        edges=[
            {"from": "J1", "to": "J2", "distance": 10, "accessible": True, "type": "escalator"},
            {"from": "J1", "to": "T101-D", "accessible": True},
        ],
    )
    messages = " | ".join(i.message for i in check_graph(load_graph(tmp_path)))
    assert "escalator can never be accessible" in messages
    assert "its number says floor 2" in messages


def test_each_building_is_checked_on_its_own(tmp_path):
    _write_floor(tmp_path)
    (tmp_path / "u1.json").write_text(
        json.dumps({
            "building": "U",
            "floor": 1,
            "rooms": [{"id": "U101", "x": 0, "y": 1, "width": 4, "depth": 4, "entrance": "U101-D"}],
            "nodes": [{"id": "UJ", "x": 2, "y": 0}, {"id": "U101-D", "x": 2, "y": 1, "type": "door", "room": "U101"}],
            "edges": [{"from": "UJ", "to": "U101-D", "accessible": True}],
        }),
        encoding="utf-8",
    )
    # Two separate buildings are fine: routes never leave a building.
    assert check_graph(load_graph(tmp_path)) == []
