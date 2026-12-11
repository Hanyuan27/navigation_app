"""Syllabi: professors' offices checked against the map, and office hours read from a
photo or a PDF (OpenAI faked)."""

import importlib
import json

import pytest
from fastapi.testclient import TestClient

from app.llm import LLM
from app.main import app
from app.syllabus import OfficeHourReading, SyllabusReading, email_in, office_hours

PDF_BASE64 = "JVBERi0="  # "%PDF-"


@pytest.fixture(scope="module")
def client():
    return TestClient(app)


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


def _person(**fields):
    return {"name": "", "email": "", "office": "", "building": "", "office_hours": [], "hours_note": "", **fields}


def test_reading_schema_suits_openai_strict_mode():
    schema = SyllabusReading.model_json_schema()
    objects = [schema, *schema.get("$defs", {}).values()]
    assert len(objects) == 3  # the syllabus, an instructor, an office-hour range
    for obj in objects:
        assert obj["additionalProperties"] is False
        assert sorted(obj["required"]) == sorted(obj["properties"])


def test_email_and_office_hours_are_cleaned():
    assert email_in("mailto:ARuiz@bmcc.cuny.edu") == "ARuiz@bmcc.cuny.edu"
    assert email_in("Email: ana.ruiz@bmcc.cuny.edu (preferred)") == "ana.ruiz@bmcc.cuny.edu"
    assert email_in("see Brightspace") == ""
    slots = office_hours([
        OfficeHourReading(days=["Wed", "Mon"], start="2:00 PM", end="3 PM"),
        OfficeHourReading(days=["Mon", "Wed"], start="14:00", end="15:00"),  # the same range again
        OfficeHourReading(days=[], start="", end=""),  # nothing to show
        OfficeHourReading(days=["Thu"], start="", end=""),  # a day without a printed time
    ])
    assert [(s.days, s.start, s.end) for s in slots] == [(["Mon", "Wed"], "14:00", "15:00"), (["Thu"], "", "")]


def test_syllabus_photo_needs_openai(client):
    assert client.get("/api/health").json()["syllabus_photo"]["available"] is False
    res = client.post("/api/syllabus/image", json={"image_base64": PDF_BASE64, "media_type": "application/pdf"})
    assert res.status_code == 503
    assert "by hand" in res.json()["detail"]
    assert client.post("/api/syllabus/image", json={"image_base64": "not base64!"}).status_code == 422


def test_syllabus_photo_checks_every_office(client, monkeypatch):
    requests = _mock_reading(monkeypatch, json.dumps({
        "course": " MAT 206 ",
        "title": "Precalculus",
        "instructors": [
            _person(name="Dr. Ana  Ruiz", email="mailto:ARuiz@bmcc.cuny.edu", office="F-1205",
                    office_hours=[{"days": ["Wed", "Mon"], "start": "2:00 PM", "end": "3:00 PM"},
                                  {"days": ["Thu"], "start": "11:00", "end": "12:00"}],
                    hours_note="also by appointment"),
            _person(name="Kim Park", office="1207", building="Fiterman Hall"),  # no letter, building named
            _person(name="Sam Lee", email="not an email", office="S710",  # a real office, floor not mapped
                    office_hours=[{"days": ["Fri"], "start": "09:00", "end": "10:00"}]),
            _person(name="Tutor", office="Zoom", office_hours=[{"days": ["Tue"], "start": "17:00", "end": "18:00"}]),
            _person(),  # nothing readable
        ],
        "confidence": "medium",
    }))
    res = client.post("/api/syllabus/image", json={"image_base64": "eA==", "media_type": "image/png"})
    assert res.status_code == 200
    body = res.json()
    assert (body["course"], body["title"]) == ("MAT 206", "Precalculus")
    people = body["instructors"]
    assert [p["name"] for p in people] == ["Dr. Ana Ruiz", "Kim Park", "Sam Lee", "Tutor"]  # blank entry dropped
    assert [p["office"]["status"] for p in people] == ["mapped", "mapped", "unmapped", "empty"]
    assert [p["office"]["room"] for p in people[:2]] == ["F1205", "F1207"]
    assert (people[2]["office"]["building"], people[2]["office"]["floor"]) == ("MAIN", 7)
    assert (people[0]["email"], people[2]["email"]) == ("ARuiz@bmcc.cuny.edu", "")
    assert people[0]["hours"] == [
        {"days": ["Mon", "Wed"], "start": "14:00", "end": "15:00"},
        {"days": ["Thu"], "start": "11:00", "end": "12:00"},
    ]
    assert people[0]["hours_note"] == "also by appointment"
    assert body["message"].startswith("Found 4 instructors. 2 offices on the map. 1 on a floor that is not mapped yet.")
    assert "1 without office hours." in body["message"]
    assert client.get("/api/health").json()["syllabus_photo"]["available"] is True

    # An office on the map is a destination like any room: the A* route reaches it.
    route = client.post("/api/route", json={"start": "F1201", "goal": people[0]["office"]["room"]})
    assert route.status_code == 200
    assert route.json()["goal_room"] == "F1205" and route.json()["validation"]["valid"]

    sent = requests[0]
    assert sent["text"]["format"]["strict"] is True and sent["text"]["format"]["name"] == "syllabus"
    assert sent["input"][0]["content"][0]["image_url"].startswith("data:image/png;base64,")


def test_syllabus_pdf_is_sent_as_a_file(client, monkeypatch):
    requests = _mock_reading(monkeypatch, json.dumps({"course": "", "title": "", "instructors": [], "confidence": "low"}))
    res = client.post("/api/syllabus/image", json={"image_base64": PDF_BASE64, "media_type": "application/pdf"})
    assert res.status_code == 200
    assert res.json()["instructors"] == [] and "by hand" in res.json()["message"]
    part = requests[0]["input"][0]["content"][0]
    assert part["type"] == "input_file" and part["file_data"] == f"data:application/pdf;base64,{PDF_BASE64}"
    other = client.post("/api/syllabus/image", json={"image_base64": "eA==", "media_type": "text/plain"})
    assert other.status_code == 422 and "PDF" in other.json()["detail"]


def test_only_syllabi_accept_pdfs(client, monkeypatch):
    _mock_reading(monkeypatch, "{}")
    pdf = {"image_base64": PDF_BASE64, "media_type": "application/pdf"}
    assert client.post("/api/schedule/image", json=pdf).status_code == 422
    assert client.post("/api/locate/image", json=pdf).status_code == 422


def test_unusable_syllabus_reading_is_a_503(client, monkeypatch):
    _mock_reading(monkeypatch, "not json")
    res = client.post("/api/syllabus/image", json={"image_base64": "eA=="})
    assert res.status_code == 503
    assert "by hand" in res.json()["detail"]


def test_syllabus_limit_counts_distinct_instructors(client, monkeypatch):
    monkeypatch.setattr("app.syllabus.MAX_INSTRUCTORS", 1)
    ana = _person(name="Dr. Ana Ruiz")
    _mock_reading(monkeypatch, json.dumps({
        "course": "", "title": "", "instructors": [ana, ana, _person(name="Kim Park")], "confidence": "high",
    }))
    body = client.post("/api/syllabus/image", json={"image_base64": "eA=="}).json()
    assert [p["name"] for p in body["instructors"]] == ["Dr. Ana Ruiz"]
    assert "Only the first 1 instructors" in body["message"]
