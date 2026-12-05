"""Class schedules: class rooms checked against the map, and schedule photos (OpenAI faked)."""

import base64
import importlib
import json

import pytest
from fastapi.testclient import TestClient

from app.llm import LLM
from app.main import app
from app.schedule import ScheduleReading, check_room, clock, named_building, week_days


@pytest.fixture(scope="module")
def client():
    return TestClient(app)


@pytest.mark.parametrize(
    ("text", "status", "room", "building", "floor"),
    [
        ("F1205", "mapped", "F1205", "F", 12),
        ("f-12O5", "mapped", "F1205", "F", 12),  # OCR-style misread
        ("Fiterman Hall 1205", "mapped", "F1205", "F", 12),  # building named, no letter
        ("S410", "unmapped", None, "MAIN", 4),  # a real room, not on the map yet
        ("F730A", "unmapped", None, "F", 7),
        ("F1299", "not_found", None, "F", 12),
        ("1205", "invalid", None, None, None),  # which building?
        ("X1205", "invalid", None, None, None),
        ("elevator", "invalid", None, None, None),  # a landmark is not a classroom
        ("Online", "empty", None, None, None),
        ("TBA", "empty", None, None, None),
        ("", "empty", None, None, None),
    ],
)
def test_check_room(graph, campus, text, status, room, building, floor):
    check = check_room(graph, campus, text)
    assert (check.status, check.room, check.building, check.floor) == (status, room, building, floor)
    assert check.message


def test_check_room_suggests_and_completes(graph, campus):
    missing = check_room(graph, campus, "F1299")
    assert missing.options and all(r.startswith("F12") for r in missing.options)
    assert "Did you mean" in missing.message
    assert check_room(graph, campus, "1205", building_hint="F").room == "F1205"
    assert "letter" in check_room(graph, campus, "1205").message


def test_check_room_on_traced_floors(shipped_graph, campus):
    two = check_room(shipped_graph, campus, "S531")
    assert two.status == "ambiguous" and two.options == ["S531A", "S531B"]
    assert check_room(shipped_graph, campus, "Main Building 535").room == "S535"
    suite = check_room(shipped_graph, campus, "F1330C")
    assert (suite.status, suite.room, suite.number) == ("mapped", "F1330", "F1330C")
    named = check_room(shipped_graph, campus, "Writing Center")
    assert named.status == "ambiguous" and len(named.options) == 3  # one per floor: pick, never guess
    assert check_room(shipped_graph, campus, "S710").status == "unmapped"


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("14:05", "14:05"),
        ("2:05 PM", "14:05"),
        ("2pm", "14:00"),
        ("9:00 a.m.", "09:00"),
        ("12:30 am", "00:30"),
        ("12 PM", "12:00"),
        ("9", ""),
        ("25:00", ""),
        ("noon", ""),
    ],
)
def test_clock(text, expected):
    assert clock(text) == expected


def test_days_and_building_names(campus):
    assert week_days(["Wed", "Mon", "Wed"]) == ["Mon", "Wed"]
    assert named_building(campus, "Fiterman Hall") == "F"
    assert named_building(campus, "main building") == "MAIN"
    assert named_building(campus, "Room 1205") is None


def test_reading_schema_suits_openai_strict_mode():
    schema = ScheduleReading.model_json_schema()
    objects = [schema, *schema.get("$defs", {}).values()]
    for obj in objects:
        assert obj["additionalProperties"] is False
        assert sorted(obj["required"]) == sorted(obj["properties"])


def test_schedule_rooms_endpoint(client):
    res = client.post("/api/schedule/rooms", json={"rooms": ["F1207", "S410", "online", "F1299"]})
    assert res.status_code == 200
    assert [c["status"] for c in res.json()] == ["mapped", "unmapped", "empty", "not_found"]
    assert res.json()[0]["room"] == "F1207"
    assert client.post("/api/schedule/rooms", json={"rooms": []}).status_code == 422


def test_schedule_photo_needs_openai(client):
    assert client.get("/api/health").json()["schedule_photo"]["available"] is False
    image = base64.b64encode(b"\xff\xd8\xff fake jpeg").decode()
    res = client.post("/api/schedule/image", json={"image_base64": image})
    assert res.status_code == 503
    assert "by hand" in res.json()["detail"]
    assert client.post("/api/schedule/image", json={"image_base64": "not base64!"}).status_code == 422


def _mock_reading(monkeypatch, text):
    main = importlib.import_module("app.main")
    monkeypatch.setenv("OPENAI_API_KEY", "test-credential")
    llm = LLM(main.settings)
    monkeypatch.setattr(main, "llm", llm)
    requests = []

    def create(**params):
        requests.append(params)
        return [{"type": "message", "content": [{"type": "output_text", "text": text}]}]

    monkeypatch.setattr(llm, "create", create)
    return requests


def test_schedule_photo_checks_every_room(client, monkeypatch):
    requests = _mock_reading(monkeypatch, json.dumps({
        "classes": [
            {"course": "MAT 206", "title": "Precalculus", "days": ["Wed", "Mon"], "start": "10:00", "end": "11:15",
             "room": "F-1205", "building": ""},
            {"course": "ENG 101", "title": "", "days": ["Tue", "Thu"], "start": "2:00 PM", "end": "3:15 PM",
             "room": "1207", "building": "Fiterman Hall"},
            {"course": "HIS 101", "title": "", "days": ["Fri"], "start": "09:00", "end": "10:15",
             "room": "S710", "building": ""},
            {"course": "CSC 101", "title": "", "days": ["Mon"], "start": "", "end": "", "room": "ONLINE", "building": ""},
            {"course": "", "title": "", "days": [], "start": "", "end": "", "room": "", "building": ""},
        ],
        "confidence": "medium",
    }))
    res = client.post("/api/schedule/image", json={"image_base64": "eA==", "media_type": "image/png"})
    assert res.status_code == 200
    body = res.json()
    classes = body["classes"]
    assert [c["course"] for c in classes] == ["MAT 206", "ENG 101", "HIS 101", "CSC 101"]  # blank row dropped
    assert classes[0]["days"] == ["Mon", "Wed"]
    assert (classes[1]["start"], classes[1]["end"]) == ("14:00", "15:15")
    assert [c["room"]["status"] for c in classes] == ["mapped", "mapped", "unmapped", "empty"]
    assert [c["room"]["room"] for c in classes[:2]] == ["F1205", "F1207"]
    assert (classes[2]["room"]["building"], classes[2]["room"]["floor"]) == ("MAIN", 7)
    assert body["message"].startswith("Found 4 classes.")
    assert client.get("/api/health").json()["schedule_photo"]["available"] is True
    route = client.post("/api/route", json={"start": "F1201", "goal": classes[1]["room"]["room"]})
    assert route.status_code == 200
    assert route.json()["goal_room"] == "F1207" and route.json()["validation"]["valid"]

    sent = requests[0]
    assert sent["text"]["format"]["strict"] is True and sent["text"]["format"]["name"] == "class_schedule"
    assert sent["input"][0]["content"][0]["image_url"].startswith("data:image/png;base64,")


def test_unusable_schedule_reading_is_a_503(client, monkeypatch):
    _mock_reading(monkeypatch, "not json")
    res = client.post("/api/schedule/image", json={"image_base64": "eA=="})
    assert res.status_code == 503
    assert "by hand" in res.json()["detail"]



def test_photo_preserves_separate_meetings_and_handles_printed_room_numbers(client, monkeypatch, shipped_graph):
    main = importlib.import_module("app.main")
    monkeypatch.setattr(main, "graph", shipped_graph)
    row = dict(course="MAT 206", title="", days=["Wed", "Mon"], start="9 AM", end="10 AM",
               room="F–501", building="")
    lab = dict(row, days=["Fri"], room="601", building="F")
    _mock_reading(monkeypatch, json.dumps({"classes": [row, row, lab], "confidence": "high"}))
    res = client.post("/api/schedule/image", json={"image_base64": "eA=="})
    assert res.status_code == 200
    classes = res.json()["classes"]
    assert [(c["days"], c["room"]["room"]) for c in classes] == [(["Mon", "Wed"], "F501"), (["Fri"], "F601")]
    assert classes[0]["room"]["text"] == "F–501"


def test_photo_limit_counts_distinct_nonblank_meetings(client, monkeypatch):
    monkeypatch.setattr("app.schedule.MAX_CLASSES", 1)
    row = dict(course="ENG 101", title="", days=[], start="", end="", room="", building="")
    rows = [dict(row, course=""), row, row, dict(row, course="MAT 206")]
    _mock_reading(monkeypatch, json.dumps({"classes": rows, "confidence": "low"}))
    body = client.post("/api/schedule/image", json={"image_base64": "eA=="}).json()
    assert [c["course"] for c in body["classes"]] == ["ENG 101"]
    assert "another screenshot" in body["message"]
