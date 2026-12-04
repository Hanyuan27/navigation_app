"""FastAPI entry point. Run from backend/: uvicorn app.main:app --reload --port 8000"""

from __future__ import annotations

import binascii
import base64

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from .agent import AgentContext, ChatTurn, run_agent
from .campus import load_campus
from .config import FRONTEND_DIST, load_settings
from .llm import LLM, LLMUnavailable
from .localization.scene import locate_scene
from .localization.signs import find_rooms, locate
from .localization.vision import read_door_sign
from .navigation.checks import check_campus, check_graph
from .navigation.graph import load_graph
from .navigation.planner import RouteError, blocked_set, plan_route
from .schemas import (
    AgentOut,
    AgentRequest,
    AgentStatus,
    BuildingOut,
    HealthOut,
    ImageLocateRequest,
    LocateOut,
    LocateRequest,
    PhotoRequest,
    RoomMatchOut,
    RoomOut,
    SceneLocateOut,
    RoutePlanOut,
    RouteRequest,
    agent_out,
    building_out,
    locate_out,
    plan_out,
    room_out,
    scene_locate_out,
)

settings = load_settings()
graph = load_graph(settings.data_dir)
campus = load_campus(settings.campus_file)
data_issues = check_graph(graph) + check_campus(graph, campus)
llm = LLM(settings)

app = FastAPI(
    title="CUNY IndoorNav API",
    version="0.3.0",
    description=(
        "Indoor campus navigation: the nearest room number (typed or photographed) gives the building "
        "and floor, A* gives the route, and a tool-calling OpenAI agent answers questions."
    ),
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.cors_origins),
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health", response_model=HealthOut)
def health() -> HealthOut:
    return HealthOut(
        status="ok",
        agent=AgentStatus(
            available=llm.available,
            model=llm.model if llm.available else None,
            reason=llm.disabled_reason,
        ),
        floors=graph.floor_numbers(),
        rooms=len(graph.rooms),
        data_errors=sum(1 for i in data_issues if i.level == "error"),
        data_warnings=sum(1 for i in data_issues if i.level == "warning"),
    )


@app.get("/api/building", response_model=BuildingOut)
def building() -> BuildingOut:
    """Every floor's rooms, nodes and edges (the single source for the 3D and 2D views) and the campus buildings."""
    return building_out(graph, campus)


@app.get("/api/rooms", response_model=list[RoomOut])
def rooms() -> list[RoomOut]:
    return [room_out(r) for r in sorted(graph.rooms.values(), key=lambda r: r.id)]


@app.get("/api/rooms/search", response_model=list[RoomMatchOut])
def search_rooms(q: str = Query(min_length=1, max_length=200)) -> list[RoomMatchOut]:
    return [RoomMatchOut(room=room_out(m.room), score=m.score, reason=m.reason) for m in find_rooms(graph, q)]


@app.post("/api/route", response_model=RoutePlanOut)
def route(req: RouteRequest) -> RoutePlanOut:
    try:
        plan = plan_route(graph, req.start, req.goal, req.accessible, blocked_set(req.blocked_edges))
    except RouteError as err:
        raise HTTPException(404, err.message) from None
    return plan_out(plan)


@app.post("/api/locate", response_model=LocateOut)
def locate_text(req: LocateRequest) -> LocateOut:
    """Nearest room number (or a landmark) -> building, floor and candidate positions to confirm."""
    return locate_out(locate(graph, req.text, req.floor_hint, req.building_hint, campus))


def _check_photo(req: PhotoRequest) -> None:
    try:
        base64.b64decode(req.image_base64, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(422, "image_base64 is not valid base64") from None
    if not llm.available:
        raise HTTPException(
            503, f"Reading photos needs OpenAI ({llm.disabled_reason}). Type the room number on the nearest door instead."
        )


@app.post("/api/locate/image", response_model=LocateOut)
def locate_image(req: ImageLocateRequest) -> LocateOut:
    """Photo of a door sign -> OpenAI reads it -> matched against the map."""
    _check_photo(req)
    try:
        reading = read_door_sign(llm, req.image_base64, req.media_type)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from None
    except LLMUnavailable as exc:
        raise HTTPException(503, f"Could not read the sign: {exc}. Type the number on the sign instead.") from None

    if not reading.room_number:
        result = locate(graph, "", req.floor_hint, req.building_hint, campus)
        result.message = "No room number was readable in the photo. Try again closer to the sign, or type the number."
        return locate_out(result, reading)
    result = locate(graph, reading.room_number, req.floor_hint, req.building_hint, campus)
    if reading.confidence == "low":
        result.message += " (The photo was hard to read; please double-check.)"
    return locate_out(result, reading)


@app.post("/api/locate/scene", response_model=SceneLocateOut)
def locate_scene_photo(req: PhotoRequest) -> SceneLocateOut:
    """Read a photo for indoor map clues or a sourced outdoor address."""
    _check_photo(req)
    try:
        return scene_locate_out(graph, locate_scene(graph, llm, req.image_base64, req.media_type))
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from None
    except LLMUnavailable as exc:
        raise HTTPException(503, f"Could not locate the photo: {exc}. Type the room number on the nearest door instead.") from None


@app.post("/api/agent", response_model=AgentOut)
def agent(req: AgentRequest) -> AgentOut:
    """Natural-language navigation request handled by the tool-calling agent."""
    ctx = AgentContext(
        graph=graph,
        current_location=req.current_location,
        accessible=req.accessible,
        blocked=blocked_set(req.blocked_edges),
        campus=campus,
        building=req.building,
    )
    history = [ChatTurn(t.role, t.text) for t in req.history]
    try:
        reply = run_agent(llm, ctx, req.message, history)
    except LLMUnavailable as exc:
        raise HTTPException(
            503, f"The assistant needs OpenAI ({exc}). You can still type the nearest room number and pick a destination."
        ) from None
    return agent_out(reply)


# Serve the built frontend (npm run build) so one process can run the demo.
if FRONTEND_DIST.is_dir():
    app.mount("/", StaticFiles(directory=FRONTEND_DIST, html=True), name="frontend")
