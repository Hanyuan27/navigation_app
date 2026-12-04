"""HTTP API (no OpenAI key: conftest)."""

import base64
import importlib
import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app.llm import LLM
from app.main import app


@pytest.fixture(scope="module")
def client():
    return TestClient(app)


def test_health(client):
    body = client.get("/api/health").json()
    assert body["status"] == "ok"
    assert body["agent"]["available"] is False and "OPENAI_API_KEY" in body["agent"]["reason"]
    assert body["floors"] == [11, 12]
    assert body["rooms"] == 20
    assert body["data_errors"] == 0


def test_building_is_the_single_geometry_source(client):
    body = client.get("/api/building").json()
    assert [f["floor"] for f in body["floors"]] == [11, 12]
    floor12 = body["floors"][1]
    assert {r["id"] for r in floor12["rooms"]} >= {"F1201", "F1205", "F1207"}
    assert all(e["from"] and e["to"] for e in floor12["edges"])
    assert {e["kind"] for e in body["links"]} == {"stairs", "elevator"}
    assert "qr_prefix" not in body


def test_building_lists_the_campus_buildings(client):
    campus = {b["id"]: b for b in client.get("/api/building").json()["campus"]["buildings"]}
    assert campus["F"]["name"] == "Fiterman Hall" and campus["F"]["room_prefixes"] == ["F"]
    assert campus["F"]["mapped_floors"] == [11, 12] and len(campus["F"]["outline"]) >= 3
    assert campus["MAIN"]["room_prefixes"] == ["N", "S"] and campus["MAIN"]["mapped_floors"] == []
    assert campus["MAIN"]["radius_m"] > 0


def test_route(client):
    res = client.post("/api/route", json={"start": "F1112", "goal": "F1207", "accessible": True})
    assert res.status_code == 200
    body = res.json()
    assert body["validation"]["uses_elevator"] and not body["validation"]["uses_stairs"]
    assert body["segments"][0]["from"] == "F1112-D"
    assert body["steps"][0]["kind"] == "start"


def test_route_with_closure_and_errors(client):
    closed = client.post(
        "/api/route",
        json={"start": "F1205", "goal": "F1207", "accessible": True, "blocked_edges": [["F12-C6", "F12-C7"]]},
    )
    assert closed.status_code == 404
    assert "No step-free route" in closed.json()["detail"]
    assert client.post("/api/route", json={"start": "F1205", "goal": "F9999"}).status_code == 404


def test_rooms_and_search(client):
    assert len(client.get("/api/rooms").json()) == 20
    assert client.get("/api/rooms/search", params={"q": "computer lab"}).json()[0]["room"]["id"] == "F1207"


def test_locate(client):
    body = client.post("/api/locate", json={"text": "F12O5"}).json()
    assert body["status"] == "exact" and body["candidates"][0]["node"] == "F1205-D"
    assert (body["building"], body["floor"]) == ("F", 12)
    mismatch = client.post("/api/locate", json={"text": "F1205", "floor_hint": 11}).json()
    assert mismatch["status"] == "floor_mismatch"


@pytest.mark.parametrize(
    ("payload", "status", "building", "floor"),
    [
        ({"text": "S410"}, "unmapped", "MAIN", 4),
        ({"text": "n751"}, "unmapped", "MAIN", 7),
        ({"text": "F730A"}, "unmapped", "F", 7),
        ({"text": "1205", "building_hint": "F"}, "exact", "F", 12),
        ({"text": "410", "building_hint": "MAIN"}, "unmapped", "MAIN", 4),
        ({"text": "1205"}, "not_found", None, None),
    ],
)
def test_locate_finds_building_and_floor_from_the_room_number(client, payload, status, building, floor):
    body = client.post("/api/locate", json=payload).json()
    assert (body["status"], body["building"], body["floor"]) == (status, building, floor)


def test_locate_image_needs_openai(client):
    image = base64.b64encode(b"\xff\xd8\xff fake jpeg").decode()
    res = client.post("/api/locate/image", json={"image_base64": image})
    assert res.status_code == 503
    assert "Type the room number" in res.json()["detail"]
    assert client.post("/api/locate/image", json={"image_base64": "not base64!"}).status_code == 422
    assert client.post("/api/locate/scene", json={"image_base64": image}).status_code == 503


def test_openai_reads_door_sign_without_confirming_the_start(client, monkeypatch):
    main = importlib.import_module("app.main")
    monkeypatch.setenv("OPENAI_API_KEY", "test-credential")
    llm = LLM(main.settings)
    monkeypatch.setattr(main, "llm", llm)

    def mock_post(url, *, headers, json, timeout):
        assert url == "https://api.openai.com/v1/responses"
        assert headers["Authorization"] == "Bearer test-credential"
        assert json["store"] is False
        assert json["text"]["format"]["strict"] is True
        assert json["input"][0]["content"][0]["image_url"].startswith("data:image/jpeg;base64,")
        return httpx.Response(200, request=httpx.Request("POST", url), json={
            "status": "completed",
            "output": [{
                "type": "message",
                "content": [{
                    "type": "output_text",
                    "text": '{"room_number":"1205","other_text":"","confidence":"high"}',
                }],
            }],
        })

    monkeypatch.setattr(httpx, "post", mock_post)
    image = base64.b64encode(b"mock jpeg").decode()
    res = client.post("/api/locate/image", json={"image_base64": image, "building_hint": "F"})
    assert res.status_code == 200
    body = res.json()
    assert body["needs_confirmation"] is True and body["candidates"][0]["node"] == "F1205-D"
    assert (body["building"], body["floor"]) == ("F", 12)
    assert body["reading"]["confidence"] == "high"


def _mock_scene(monkeypatch, clues, addresses=()):
    main = importlib.import_module("app.main")
    monkeypatch.setenv("OPENAI_API_KEY", "test-credential")
    llm = LLM(main.settings)
    monkeypatch.setattr(main, "llm", llm)
    requests = []
    responses = iter([(clues, []), *addresses])

    def create(**params):
        requests.append(params)
        data, annotations = next(responses)
        return [{"type": "message", "content": [
            {"type": "output_text", "text": json.dumps(data), "annotations": annotations}
        ]}]

    monkeypatch.setattr(llm, "create", create)
    return requests


def test_scene_photo_maps_multiple_indoor_clues_to_floor_coordinates(client, monkeypatch, graph):
    requests = _mock_scene(monkeypatch, {
        "environment": "indoor", "room_numbers": ["F 11I2", "F1105"], "floor": 11,
        "landmark": "", "public_place": "", "address_clue": "",
    })
    res = client.post("/api/locate/scene", json={"image_base64": "eA=="})
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ambiguous" and body["needs_confirmation"]
    assert {c["room"] for c in body["candidates"]} == {"F1112", "F1105"}
    for candidate in body["candidates"]:
        point = graph.nodes[candidate["node"]]
        assert (candidate["building"], candidate["floor"], candidate["x"], candidate["y"]) == (
            point.building, point.floor, point.x, point.y,
        )
    assert len(requests) == 1 and "tools" not in requests[0]


@pytest.mark.parametrize("has_source", [True, False])
def test_scene_photo_resolves_outdoor_address_only_with_citation(client, monkeypatch, has_source):
    citation = {"type": "url_citation", "url": "https://example.org/visit", "title": "Venue information"}
    requests = _mock_scene(monkeypatch, {
        "environment": "outdoor", "room_numbers": ["F1112"], "floor": None,
        "landmark": "", "public_place": "Example Museum", "address_clue": "123 Example Street",
    }, [({"place": "Example Museum", "address": "123 Example Street, Example City"}, [citation] if has_source else [])])
    res = client.post("/api/locate/scene", json={"image_base64": "eA=="})
    assert res.status_code == 200
    body = res.json()
    assert body["candidates"] == []
    assert requests[1]["tools"][0]["type"] == "web_search"
    assert "base64" not in requests[1]["input"]
    if has_source:
        assert body["status"] == "address"
        assert body["address"]["address"] == "123 Example Street, Example City"
        assert body["address"]["sources"][0]["url"] == citation["url"]
    else:
        assert body["status"] == "not_found" and body["address"] is None
        assert "123 Example Street" in body["observations"]


def test_agent_needs_openai(client):
    res = client.post("/api/agent", json={"message": "take me to the computer lab", "current_location": "F1205"})
    assert res.status_code == 503
    assert "type the nearest room number" in res.json()["detail"]
