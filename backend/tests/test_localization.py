"""Door-sign / landmark localization, including the design doc's
"wrong door sign" and "wrong floor" test cases (section 8, phase 5)."""

import pytest

from app.localization.signs import find_rooms, locate, parse_floor, room_tokens


def test_exact_door_sign(graph):
    result = locate(graph, "F1205")
    assert result.status == "exact"
    assert result.candidates[0].node == "F1205-D"
    assert result.needs_confirmation


@pytest.mark.parametrize("text", ["f-1205", "F 12O5", "Room F1205 Classroom", "我在F1205"])
def test_messy_sign_text_is_normalized(graph, text):
    result = locate(graph, text)
    assert result.status == "exact"
    assert result.candidates[0].room == "F1205"


def test_wrong_door_sign_suggests_nearby_numbers(graph):
    result = locate(graph, "F1209")
    assert result.status == "not_found"
    rooms = [c.room for c in result.candidates]
    assert "F1208" in rooms and "F1210" in rooms
    assert "There is no room F1209" in result.message


def test_wrong_floor_is_flagged(graph):
    result = locate(graph, "F1205", floor_hint=11)
    assert result.status == "floor_mismatch"
    assert "floor 12" in result.message and "floor 11" in result.message


def test_floor_parsed_from_text(graph):
    assert parse_floor("I'm on the 11th floor") == 11
    assert parse_floor("floor 12 by F1205") == 12
    assert parse_floor("我在12楼") == 12
    assert locate(graph, "F1205, I'm on floor 11").status == "floor_mismatch"


def test_unmapped_building_and_floor(graph):
    assert locate(graph, "S1205").status == "unknown_building"  # no campus data: S is unknown
    result = locate(graph, "F1305")
    assert (result.status, result.building, result.floor) == ("unmapped", "F", 13)
    assert "floor 13" in result.message and "mapped floors: 11, 12" in result.message
    assert result.candidates == []


# ----- campus: the room number names the building and the floor ----------------
@pytest.mark.parametrize(
    ("text", "status", "building", "floor"),
    [
        ("F1205", "exact", "F", 12),
        ("S410", "unmapped", "MAIN", 4),
        ("N751", "unmapped", "MAIN", 7),
        ("F-930A", "unmapped", "F", 9),
        ("F730A", "unmapped", "F", 7),
        ("F1209", "not_found", "F", 12),
    ],
)
def test_room_number_gives_building_and_floor(graph, campus, text, status, building, floor):
    result = locate(graph, text, campus=campus)
    assert (result.status, result.building, result.floor) == (status, building, floor)


def test_unmapped_messages_name_the_building(graph, campus):
    assert "Main Building" in locate(graph, "S410", campus=campus).message
    assert "This building isn't on the indoor map yet" in locate(graph, "S410", campus=campus).message
    fiterman = locate(graph, "F730A", campus=campus)
    assert fiterman.normalized == "F730A" and "Fiterman Hall" in fiterman.message
    assert "Fiterman Hall" in locate(graph, "F1205", campus=campus).message


def test_bare_number_uses_the_chosen_building(graph, campus):
    exact = locate(graph, "1205", building_hint="F", campus=campus)
    assert exact.status == "exact" and exact.candidates[0].room == "F1205"
    # Main Building numbers start with N or S, but both put 410 on floor 4.
    main = locate(graph, "410", building_hint="MAIN", campus=campus)
    assert (main.status, main.building, main.floor, main.normalized) == ("unmapped", "MAIN", 4, None)
    assert "Room 410" in main.message
    unknown = locate(graph, "1205", campus=campus)
    # The examples come from campus.json: one mapped room per building.
    assert unknown.status == "not_found" and "F1301" in unknown.message and "S535" in unknown.message


def test_unknown_prefix_explains_the_campus_letters(graph, campus):
    result = locate(graph, "X100", campus=campus)
    assert result.status == "unknown_building"
    assert "Fiterman Hall rooms start with F" in result.message and "N or S" in result.message


def test_room_tokens_keep_suffix_letters():
    assert room_tokens("F-930A and S 410") == ["F930A", "S410"]
    assert room_tokens("F730B") == ["F730B"]  # a suffix, not a misread 8


def test_landmarks_need_a_floor(graph):
    ambiguous = locate(graph, "next to the elevator")
    assert ambiguous.status == "ambiguous"
    assert {c.node for c in ambiguous.candidates} == {"F11-ELEV", "F12-ELEV"}
    exact = locate(graph, "elevator on floor 11")
    assert exact.status == "exact" and exact.candidates[0].node == "F11-ELEV"


def test_empty_and_nonsense(graph):
    assert locate(graph, "  ").status == "empty"
    assert locate(graph, "purple banana").status == "not_found"


def test_room_tokens_ignore_words():
    assert room_tokens("BOSS office") == []
    assert room_tokens("from F1205 to f1201") == ["F1205", "F1201"]


def test_find_rooms_by_name_type_and_number(graph):
    assert find_rooms(graph, "computer lab")[0].room.id == "F1207"
    assert {m.room.id for m in find_rooms(graph, "bathroom")} == {"F1106", "F1206"}
    assert find_rooms(graph, "1201")[0].room.id == "F1201"
    assert find_rooms(graph, "厕所")[0].room.type == "restroom"
    assert find_rooms(graph, "zzz") == []
