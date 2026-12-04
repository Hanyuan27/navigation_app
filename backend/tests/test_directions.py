"""Turn-by-turn text generated from A* routes."""

from app.navigation.planner import plan_route


def texts(plan):
    return [s.text for s in plan.steps]


def test_same_floor_uses_landmarks_then_side(graph):
    plan = plan_route(graph, "F1205", "F1201")
    assert texts(plan) == [
        "Start at F1205 on floor 12.",
        "Walk along the corridor past F1208 and the elevator (34 m).",
        "F1201 is on your right.",
    ]
    assert plan.steps[1].checkpoint == "You should pass F1208 on your left."


def test_cross_floor_by_stairs(graph):
    plan = plan_route(graph, "F1112", "F1207")
    assert texts(plan) == [
        "Start at F1112 on floor 11.",
        "Walk along the corridor toward the east stairs (9 m).",
        "Take the east stairs up to floor 12.",
        "Walk along the corridor to F1212 (7 m).",
        "F1207 is on your right.",
    ]
    assert plan.steps[2].checkpoint == "Door signs on floor 12 start with F12."


def test_accessible_route_by_elevator(graph):
    plan = plan_route(graph, "F1112", "F1207", accessible=True)
    assert texts(plan) == [
        "Start at F1112 on floor 11.",
        "Walk along the corridor past F1105 and F1110 (23 m).",
        "Turn right to the elevator.",
        "Take the elevator up to floor 12.",
        "Walk along the corridor past F1208 and F1205 (23 m).",
        "F1207 is on your left.",
    ]


def test_room_across_the_corridor(graph):
    plan = plan_route(graph, "F1201", "F1202")
    assert texts(plan)[-1] == "F1202 is just across the corridor (3 m)."


def test_already_there(graph):
    plan = plan_route(graph, "F1201", "F1201")
    assert texts(plan) == ["You are already at F1201."]


def test_going_down(graph):
    plan = plan_route(graph, "F1201", "F1101")
    assert "Take the west stairs down to floor 11." in texts(plan)
    assert texts(plan)[-1].startswith("F1101 is on your")


def test_step_distances_add_up(graph):
    plan = plan_route(graph, "F1112", "F1207", accessible=True)
    assert sum(s.distance for s in plan.steps) == plan.distance


def test_no_raw_node_ids_in_steps(graph):
    # F1208 sits next to the elevator: the first leg passes no door, so it must
    # name what it heads toward instead of a junction id like "F12-C4".
    plan = plan_route(graph, "F1208", "F1104")
    assert texts(plan) == [
        "Start at F1208 on floor 12.",
        "Walk along the corridor toward the elevator (5 m).",
        "Turn right to the elevator.",
        "Take the elevator down to floor 11.",
        "Walk along the corridor past F1106 (13 m).",
        "F1104 is on your left.",
    ]
    rooms = [r.id for r in graph.rooms.values()]
    for start in rooms:
        for goal in rooms:
            for accessible in (False, True):
                for step in plan_route(graph, start, goal, accessible=accessible).steps:
                    assert "-C" not in step.text, step.text  # junction ids look like F12-C4


def test_junction_described_by_nearest_landmark(graph):
    assert graph.describe("F12-C4") == "the corridor by the elevator"
    assert graph.describe("F12-C1").startswith("the corridor by F12")
