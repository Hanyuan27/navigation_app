"""Shipped floor plans, including Fiterman levels 5 and 6 modeled from level 4."""

import json
from collections import Counter

import pytest
from fastapi.testclient import TestClient

from app import main
from app.localization.signs import find_rooms, locate
from app.navigation.checks import check_campus, check_graph
from app.navigation.graph import point_in_polygon
from app.navigation.planner import RouteError, plan_route
from app.navigation.validation import validate_path

FLOORS = [("F", 1), ("F", 4), ("F", 5), ("F", 6), ("F", 13), ("F", 14), ("MAIN", 4), ("MAIN", 5), ("MAIN", 6)]


def texts(plan):
    return [s.text for s in plan.steps]


def movers(plan):
    """Kinds of the floor changes along a route, in order."""
    return [s.kind for s in plan.segments if s.kind != "corridor"]


def test_traced_floors_have_no_problems(shipped_graph, campus):
    assert check_graph(shipped_graph) == []
    assert check_campus(shipped_graph, campus) == []


def test_floors_of_each_building(shipped_graph):
    assert [(f.building, f.floor) for f in shipped_graph.floors] == FLOORS
    rooms = Counter((r.building, r.floor) for r in shipped_graph.rooms.values())
    assert rooms == {("F", 1): 2, ("F", 4): 15, ("F", 5): 15, ("F", 6): 15, ("F", 13): 13, ("F", 14): 14, ("MAIN", 4): 45, ("MAIN", 5): 45, ("MAIN", 6): 44}
    assert {f"F4{n:02d}" for n in range(1, 13)} | {"F4-LOUNGE", "F4-WOMENS-RESTROOM", "F4-MENS-RESTROOM"} <= set(shipped_graph.rooms)
    assert {"F1301", "F1306", "F1330", "N599", "N553", "S510", "S535", "S531A", "S531B"} <= set(shipped_graph.rooms)
    assert {"F1401", "F1402", "F1404", "F1405", "F1406", "F1451", "F1452", "F14-PANTRY"} <= set(shipped_graph.rooms)
    assert {"N499", "N451", "N450", "S438", "S410", "N699", "N652", "N651", "N650", "S631A"} <= set(shipped_graph.rooms)
    # Where the plans differ from floor to floor.
    assert {"N598", "N496", "N696"} <= set(shipped_graph.rooms)  # first room of the diagonal wing
    assert shipped_graph.rooms["N450"].name == "Computer Lab" and shipped_graph.rooms["N451"].type == "room"
    assert "S638" not in shipped_graph.rooms and "F1405" in shipped_graph.rooms
    # The pantry shares the number 1405 on the level 14 plan: it is stored by name.
    assert not shipped_graph.rooms["F14-PANTRY"].numbered and shipped_graph.rooms["F14-PANTRY"].title == "the Pantry"


def test_floors_line_up_and_are_linked(shipped_graph):
    mapped = {b: sorted(f.floor for f in shipped_graph.floors if f.building == b) for b in ("F", "MAIN")}
    pairs: Counter = Counter()
    for edge in shipped_graph.edges:
        if not edge.vertical:
            continue
        a, b = shipped_graph.nodes[edge.a], shipped_graph.nodes[edge.b]
        assert (a.x, a.y) == (b.x, b.y), f"{edge.a}-{edge.b} is not straight up and down"
        assert a.building == b.building
        # To the next mapped floor, past any floors in between that are not mapped (Fiterman 6 to 13).
        floors = mapped[a.building]
        assert abs(floors.index(a.floor) - floors.index(b.floor)) == 1
        assert edge.accessible == (edge.kind == "elevator")
        pairs[(a.building, min(a.floor, b.floor), edge.kind)] += 1
    assert pairs == {
        ("F", 1, "elevator"): 4,
        ("F", 4, "elevator"): 4, ("F", 4, "stairs"): 3, ("F", 4, "escalator"): 1,
        ("F", 5, "elevator"): 4, ("F", 5, "stairs"): 3, ("F", 5, "escalator"): 1,
        ("F", 6, "elevator"): 2,  # the two rows of high-rise elevators (cars 7-12)
        ("F", 13, "elevator"): 2, ("F", 13, "stairs"): 2,  # the high-rise elevators, Stair B, the spiral staircase
        ("MAIN", 4, "elevator"): 2, ("MAIN", 4, "stairs"): 4, ("MAIN", 4, "escalator"): 2,
        ("MAIN", 5, "elevator"): 2, ("MAIN", 5, "stairs"): 4, ("MAIN", 5, "escalator"): 2,
    }
    # Only the high-rise elevators span the seven floors from 6 to 13.
    express = [e for e in shipped_graph.edges if e.vertical and {shipped_graph.nodes[n].floor for n in (e.a, e.b)} == {6, 13}]
    assert sorted(sorted((e.a, e.b)) for e in express) == [["F13-ELEV-1", "F6-ELEV-1"], ["F13-ELEV-2", "F6-ELEV-2"]]
    assert all(e.distance == 28 and e.wait_s == 30 for e in express)
    unlinked = [f"F{f}-ELEV-{row}" for f in (13, 14) for row in (3, 4)]
    for node in unlinked + ["F13-STAIR-A", "F14-STAIR-A"]:
        assert not any(e.vertical for e in shipped_graph.adjacency[node]), node
    # One coordinate system per building: shared walls line up between floors.
    assert shipped_graph.rooms["F1401"].outline == shipped_graph.rooms["F1301"].outline
    assert shipped_graph.rooms["S431A"].outline == shipped_graph.rooms["S531A"].outline == shipped_graph.rooms["S631A"].outline
    # The high-rise cars are the same shafts on floors 4, 13 and 14.
    cars = {
        f.floor: {a["id"].split("-", 1)[1]: (a["x"], a["y"], a["width"], a["depth"], a["label"]) for a in f.data["areas"] if a["type"] == "elevator"}
        for f in shipped_graph.floors
        if f.building == "F"
    }
    high_rise = [f"ELEV-{row}{col}" for row in (1, 2) for col in "ABC"]
    assert [cars[4][c] for c in high_rise] == [cars[13][c] for c in high_rise] == [cars[14][c] for c in high_rise]
    assert all(sorted(int(label) for *_, label in cars[f].values()) == list(range(1, 13)) for f in (4, 5, 6, 13, 14))


@pytest.mark.parametrize("level", [5, 6])
def test_fiterman_repeated_layout(shipped_graph, level):
    floors = {f.floor: f.data for f in shipped_graph.floors if f.building == "F"}
    model = floors[level]
    assert model["elevation"] == floors[4]["elevation"] + 4 * (level - 4)
    for key in ("outline", "rooms", "areas", "nodes"):
        expected = json.loads(json.dumps(floors[4][key]).replace('"F4', f'"F{level}'))
        assert model[key] == expected


def test_polygon_rooms_keep_their_shape(shipped_graph):
    l_shaped = shipped_graph.rooms["F1307"]  # wraps around F1358
    assert l_shaped.polygon is not None and len(l_shaped.polygon) == 6
    assert point_in_polygon(*l_shaped.center, l_shaped.polygon)
    lrc = shipped_graph.rooms["S510"]
    x, y = lrc.center
    assert point_in_polygon(x, y, lrc.polygon)
    assert lrc.x <= x <= lrc.x + lrc.width and lrc.y <= y <= lrc.y + lrc.depth
    assert shipped_graph.rooms["F1301"].polygon is None  # rectangles stay x/y/width/depth
    # N552 wraps a small walled room on floors 5 and 6; floor 4 draws N452 without it.
    assert len(shipped_graph.rooms["N552"].polygon) == 9 and len(shipped_graph.rooms["N452"].polygon) == 7
    assert point_in_polygon(*shipped_graph.rooms["N652"].center, shipped_graph.rooms["N652"].polygon)
    # The lounge on floor 4 wraps around the spiral staircase along the slanted east wall.
    lounge = shipped_graph.rooms["F4-LOUNGE"]
    assert lounge.open and len(lounge.polygon) > 20 and point_in_polygon(*lounge.center, lounge.polygon)
    assert not shipped_graph.rooms["F401"].open


def test_rooms_without_a_number_are_named(shipped_graph):
    lounge = shipped_graph.rooms["F13-SOUTH-LOUNGE"]
    assert not lounge.numbered and lounge.title == "the South Lounge"
    assert shipped_graph.describe(lounge.entrance) == "the South Lounge"
    assert shipped_graph.rooms["S531A"].numbered and shipped_graph.rooms["N553"].title == "N553 Computer Lab"
    assert shipped_graph.describe("F13-STAIR-A") == "Stair A"  # a name, no article
    assert shipped_graph.describe("MAIN5-ESC-N") == "the north escalator"
    assert shipped_graph.describe("MAIN6-STAIRS-S") == "the stairs by S637"


@pytest.mark.parametrize(
    ("start", "goal"),
    [
        ("F1301", "F1304"), ("F13-SOUTH-LOUNGE", "F13-ROOF-TERRACE"), ("F1406", "F1402"), ("F1452", "F14-ROOF-TERRACE"),
        ("F412", "F404"), ("F4-WOMENS-RESTROOM", "F408"), ("F4-MENS-RESTROOM", "F402"), ("F401", "F4-LOUNGE"),
        ("N599", "S510"), ("N591", "S536"), ("S531A", "N553"), ("N499", "S410"), ("N651", "S631A"),
    ],
)
def test_routes_on_one_floor(shipped_graph, start, goal):
    for accessible in (False, True):
        plan = plan_route(shipped_graph, start, goal, accessible=accessible)
        assert plan.validation.valid and not plan.validation.uses_stairs
        assert len(plan.floors) == 1
        assert validate_path(shipped_graph, plan.path, accessible).valid


@pytest.mark.parametrize(
    ("start", "goal", "floors"),
    [
        ("F1301", "F1402", [13, 14]),
        ("F14-PANTRY", "F13-SOUTH-LOUNGE", [14, 13]),
        ("F401", "F512", [4, 5]), ("F507", "F607", [5, 6]), ("F412", "F601", [4, 5, 6]),
        ("F409", "F1306", [4, 5, 6, 13]),
        ("F1401", "F4-MENS-RESTROOM", [14, 13, 6, 5, 4]),
        ("N599", "S610", [5, 6]),
        ("S431A", "N653", [4, 5, 6]),
        ("S633", "S433", [6, 5, 4]),
    ],
)
def test_routes_between_floors(shipped_graph, start, goal, floors):
    plain = plan_route(shipped_graph, start, goal)
    step_free = plan_route(shipped_graph, start, goal, accessible=True)
    for plan in (plain, step_free):
        assert plan.validation.valid and plan.floors == floors
        assert validate_path(shipped_graph, plan.path, plan.accessible).valid
    assert set(movers(step_free)) == {"elevator"} and not step_free.validation.uses_stairs
    assert plain.walking_seconds <= step_free.walking_seconds  # A* minimizes time; stairs may win
    assert f"floor {floors[0]} to {floors[-1]} by " in plain.summary


def test_escalators_are_used_but_never_step_free(shipped_graph):
    plain = plan_route(shipped_graph, "N599", "S610")
    assert movers(plain) == ["escalator"] and plain.summary.endswith("floor 5 to 6 by escalator")
    assert "Take the south escalator up to floor 6." in texts(plain)
    step_free = plan_route(shipped_graph, "N599", "S610", accessible=True)
    assert movers(step_free) == ["elevator"] and "Take the north elevator up to floor 6." in texts(step_free)


def test_every_room_is_reachable_and_described_without_node_ids(shipped_graph):
    for building in ("F", "MAIN"):
        rooms = sorted(r.id for r in shipped_graph.rooms.values() if r.building == building)
        for goal in rooms:
            plan = plan_route(shipped_graph, rooms[0], goal, accessible=True)
            for step in plan.steps:
                assert "-C" not in step.text and "-D" not in step.text, step.text


def test_directions_on_fiterman_13(shipped_graph):
    plan = plan_route(shipped_graph, "F13-SOUTH-LOUNGE", "F13-MENS-RESTROOM")
    assert texts(plan) == [
        "Start at the South Lounge on floor 13.",
        "Walk along the corridor past the spiral staircase (11 m).",
        "Turn right and walk 15 m, past the Women's Restroom and F1358.",
        "The Men's Restroom is on your left.",
    ]


def test_directions_between_fiterman_floors(shipped_graph):
    # The low-rise elevators are nearer to F1404, but only the high-rise ones stop on 13 and 14.
    plan = plan_route(shipped_graph, "F1404", "F1306", accessible=True)
    assert texts(plan) == [
        "Start at F1404 on floor 14.",
        "Walk along the corridor past F1405 and the Men's Restroom (14 m).",
        "Turn right and walk 7 m.",
        "Turn right to the high-rise elevators 7–12.",
        "Take the high-rise elevators 7–12 down to floor 13.",
        "Walk along the corridor toward F1306 (9 m).",
        "Turn left and walk 2 m, past F1307.",
        "F1306 is on your right.",
    ]
    assert plan.summary.endswith("floor 14 to 13 by elevator")


def test_first_floor_lobbies(shipped_graph):
    assert plan_route(shipped_graph, "F1-HIGH-LOBBY", "F1401", accessible=True).floors == [1, 4, 5, 6, 13, 14]
    assert plan_route(shipped_graph, "F1-LOW-LOBBY", "F409", accessible=True).floors == [1, 4]


def test_one_wait_for_a_continuous_elevator_ride(shipped_graph):
    plan = plan_route(shipped_graph, "F4-ELEV-1", "F6-ELEV-1", accessible=True)
    assert plan.walking_seconds == round(30 + 8 / 1.2, 1)
    assert texts(plan).count("Take the high-rise elevators 7–12 up to floor 6.") == 1


def test_fiterman_floor_4_to_13_by_the_high_rise_elevators(shipped_graph):
    for accessible in (False, True):
        plan = plan_route(shipped_graph, "F401", "F1301", accessible=accessible)
        assert plan.floors == [4, 5, 6, 13] and movers(plan) == ["elevator"] * 3
        assert {"F4-ELEV-1", "F4-ELEV-2"} & set(plan.path) and not {"F4-ELEV-3", "F4-ELEV-4"} & set(plan.path)
        assert "Take the high-rise elevators 7–12 up to floor 13." in texts(plan)
        assert plan.summary.endswith("floor 4 to 13 by elevator")


def test_directions_on_fiterman_4(shipped_graph):
    plan = plan_route(shipped_graph, "F412", "F404")
    assert texts(plan) == [
        "Start at F412 on floor 4.",
        "Walk along the corridor past Stair A and F411 (15 m).",
        "Turn left and walk 23 m, past the escalators and the Men's Restroom.",
        "Turn right and walk 14 m, past the high-rise elevators 7–12.",
        "F404 is straight ahead.",
    ]
    # The lounge has no walls: a route ends in it, not beside it.
    lounge = plan_route(shipped_graph, "F409", "F4-LOUNGE")
    assert texts(lounge)[-1] == "You have arrived at the West & North Lounge."


def test_writing_center_is_reached_through_the_learning_resource_center(shipped_graph):
    plan = plan_route(shipped_graph, "S531A", "S5-WRITING-CENTER")
    assert "S510-D" in plan.path
    assert any("through S510 Learning Resource Center" in t for t in texts(plan))
    assert texts(plan)[-1] == "You have arrived at the Writing Center."


def test_no_route_between_buildings(shipped_graph):
    with pytest.raises(RouteError) as err:
        plan_route(shipped_graph, "F1306", "S510")
    assert err.value.code == "no_route"
    assert "Fiterman Hall" in err.value.message and "the Main Building" in err.value.message
    assert "Routes stay inside one building" in err.value.message


def test_suite_and_suffix_numbers(shipped_graph, campus):
    suite = locate(shipped_graph, "F1330C", campus=campus)
    assert suite.status == "exact" and suite.candidates[0].room == "F1330"
    assert "part of F1330 Offices 1330A-N" in suite.message
    both = locate(shipped_graph, "S531", campus=campus)
    assert both.status == "ambiguous" and [c.room for c in both.candidates] == ["S531A", "S531B"]
    bare = locate(shipped_graph, "531", building_hint="MAIN", campus=campus)
    assert bare.status == "ambiguous" and (bare.building, bare.floor) == ("MAIN", 5)
    assert [m.room.id for m in find_rooms(shipped_graph, "531")] == ["S531A", "S531B"]
    upper = locate(shipped_graph, "N650", campus=campus)
    assert upper.status == "exact" and (upper.building, upper.floor) == ("MAIN", 6)


def test_named_rooms_and_landmarks(shipped_graph, campus):
    lounge = locate(shipped_graph, "south lounge", campus=campus)
    assert lounge.candidates[0].room == "F13-SOUTH-LOUNGE" and lounge.candidates[0].label == "South Lounge"
    upstairs = locate(shipped_graph, "the south lounge on floor 14", campus=campus)
    assert upstairs.candidates[0].room == "F14-SOUTH-LOUNGE"
    # A landmark on every floor: ask which floor, unless the user said it.
    stair = locate(shipped_graph, "I'm at Stair A", campus=campus)
    assert stair.status == "ambiguous" and [c.node for c in stair.candidates] == [f"F{f}-STAIR-A" for f in (4, 5, 6, 13, 14)]
    stair = locate(shipped_graph, "I'm at Stair A on floor 13", campus=campus)
    assert stair.status == "exact" and stair.candidates[0].node == "F13-STAIR-A"
    assert stair.message == "You are at Stair A on floor 13."
    escalators = locate(shipped_graph, "escalator", campus=campus)
    assert {c.node for c in escalators.candidates} == {f"MAIN{f}-ESC-{s}" for f in (4, 5, 6) for s in "NS"} | {f"F{f}-ESCALATORS" for f in (4, 5, 6)}
    escalators = locate(shipped_graph, "escalator", floor_hint=6, campus=campus)
    assert {c.node for c in escalators.candidates} == {"MAIN6-ESC-N", "MAIN6-ESC-S", "F6-ESCALATORS"}


def test_room_search_stays_in_the_chosen_building(shipped_graph, campus):
    result = locate(shipped_graph, "restroom", building_hint="MAIN", campus=campus)
    assert result.candidates and all(shipped_graph.nodes[c.node].building == "MAIN" for c in result.candidates)
    fiterman = find_rooms(shipped_graph, "restroom", building="F")
    assert len(fiterman) == 5 and {m.room.id for m in fiterman} <= {f"F{f}-{w}-RESTROOM" for f in (4, 5, 6, 13, 14) for w in ("WOMENS", "MENS")}


def test_room_search_puts_the_users_floor_first(shipped_graph):
    # Twelve restrooms on three floors: the five returned start with the user's floor.
    for floor in (4, 5, 6):
        found = find_rooms(shipped_graph, "restroom", building="MAIN", floor=floor)
        assert [m.room.floor for m in found[:4]] == [floor] * 4
    assert find_rooms(shipped_graph, "writing center", building="MAIN", floor=6)[0].room.id == "S6-WRITING-CENTER"
    assert find_rooms(shipped_graph, "men's restroom", building="F", floor=14)[0].room.id == "F14-MENS-RESTROOM"
    assert find_rooms(shipped_graph, "men's restroom", building="F", floor=4)[0].room.id == "F4-MENS-RESTROOM"


def test_unmapped_floor_of_a_traced_building(shipped_graph, campus):
    result = locate(shipped_graph, "F1205", campus=campus)
    assert (result.status, result.building, result.floor) == ("unmapped", "F", 12)
    assert "mapped floors: 1, 4, 5, 6, 13, 14" in result.message
    four = locate(shipped_graph, "F407", campus=campus)
    assert four.status == "exact" and (four.building, four.floor) == ("F", 4)
    main_floor = locate(shipped_graph, "S710", campus=campus)
    assert (main_floor.status, main_floor.floor) == ("unmapped", 7) and "mapped floors: 4, 5, 6" in main_floor.message


def test_api_serves_shapes_and_names(shipped_graph, campus, monkeypatch):
    monkeypatch.setattr(main, "graph", shipped_graph)
    client = TestClient(main.app)
    body = client.get("/api/building").json()
    floors = {(f["building"], f["floor"]): f for f in body["floors"]}
    assert list(floors) == FLOORS
    core = floors[("F", 1)]
    assert core["partial"]
    def centers(floor):
        return {int(a["label"]): (round(a["x"] + a["width"] / 2, 5), round(a["y"] + a["depth"] / 2, 5))
                for a in floor["areas"] if a["type"] == "elevator"}
    shafts = centers(core)
    assert sorted(shafts, key=lambda n: (-shafts[n][1], shafts[n][0])) == [10, 11, 12, 7, 8, 9, 4, 5, 6, 1, 2, 3]
    assert all(centers(floors[("F", f)]) == shafts for f in (4, 5, 6, 13, 14))
    for car in core["areas"]:
        x, _ = shafts[int(car["label"])]
        assert car["door"][0] == car["rear_door"][0] == x
        assert sorted([car["door"][1], car["rear_door"][1]]) == pytest.approx([car["y"], car["y"] + car["depth"]])
    rooms = {r["id"]: r for r in floors[("MAIN", 5)]["rooms"]}
    assert len(rooms["N552"]["polygon"]) == 9 and rooms["N569"]["polygon"] is None
    assert rooms["N569"]["numbered"] and not rooms["N5-RESTROOM-1"]["numbered"]
    assert rooms["N5-RESTROOM-1"]["label"] == "Restroom"
    areas = {a["id"]: a for a in floors[("F", 13)]["areas"]}
    assert areas["F13-SPIRAL"]["polygon"] and areas["F13-ELEV-1A"]["label"] == "10" and areas["F13-ELEV-4C"]["label"] == "3"
    assert {a["type"] for a in floors[("MAIN", 5)]["areas"]} == {"stairs", "elevator", "escalator", "space"}
    # Open shapes have no walls: the lounge and the elevator lobbies.
    four = floors[("F", 4)]
    assert [r["id"] for r in four["rooms"] if r["open"]] == ["F4-LOUNGE"]
    assert [a["id"] for a in four["areas"] if a["open"]] == ["F4-HIGH-RISE-LOBBY", "F4-LOW-RISE-LOBBY"]
    assert {a["type"] for a in four["areas"] if a["open"]} == {"lobby"} and not areas["F13-ELEV-1A"]["open"]
    assert len(body["links"]) == 4 + 8 + 8 + 2 + 4 + 8 + 8
    assert {link["kind"] for link in body["links"]} == {"stairs", "elevator", "escalator"}
    campus_floors = {b["id"]: b["mapped_floors"] for b in body["campus"]["buildings"]}
    assert campus_floors == {"F": [1, 4, 5, 6, 13, 14], "MAIN": [4, 5, 6]}
    # The destination search keeps to the building on the map, the user's floor first.
    found = client.get("/api/rooms/search", params={"q": "restroom", "building": "MAIN", "floor": 6}).json()
    assert len(found) >= 4 and {m["room"]["building"] for m in found} == {"MAIN"}
    assert [m["room"]["floor"] for m in found[:4]] == [6, 6, 6, 6]
