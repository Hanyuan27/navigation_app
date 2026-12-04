"""Door-sign / QR / landmark localization, including the design doc's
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
    assert locate(graph, "S1205").status == "unknown_building"
    result = locate(graph, "F1305")
    assert result.status == "not_found"
    assert "floor 13 is not mapped" in result.message


def test_qr_codes(graph):
    assert locate(graph, "CUNYNAV:F12-ELEV").candidates[0].node == "F12-ELEV"
    assert locate(graph, "https://example.edu/?at=F1205").candidates[0].node == "F1205-D"
    assert locate(graph, "CUNYNAV:NOWHERE").status == "not_found"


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
