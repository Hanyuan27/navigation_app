"""HTTP API (Claude disabled by conftest)."""

import base64

import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture(scope="module")
def client():
    return TestClient(app)


def test_health(client):
    body = client.get("/api/health").json()
    assert body["status"] == "ok"
    assert body["agent"]["mode"] == "offline"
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
    assert body["qr_prefix"] == "CUNYNAV:"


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
    mismatch = client.post("/api/locate", json={"text": "F1205", "floor_hint": 11}).json()
    assert mismatch["status"] == "floor_mismatch"


def test_locate_image_needs_claude(client):
    image = base64.b64encode(b"\xff\xd8\xff fake jpeg").decode()
    res = client.post("/api/locate/image", json={"image_base64": image})
    assert res.status_code == 503
    assert "Type the number" in res.json()["detail"]
    assert client.post("/api/locate/image", json={"image_base64": "not base64!"}).status_code == 422


def test_agent_offline(client):
    res = client.post("/api/agent", json={"message": "take me to the computer lab", "current_location": "F1205"})
    body = res.json()
    assert res.status_code == 200
    assert body["mode"] == "offline"
    assert body["route"]["goal_room"] == "F1207"
    assert [t["tool"] for t in body["trace"]][-2:] == ["calculate_route", "validate_route"]
