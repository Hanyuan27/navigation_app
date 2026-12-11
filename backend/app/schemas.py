"""API request/response models. Keep frontend/src/types.ts in sync."""

from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from .agent import AgentReply
from .campus import Campus
from .schedule import RoomCheck, ScheduleImport
from .syllabus import SyllabusImport
from .localization.scene import SceneAddress, SceneLocation
from .localization.signs import LocateResult
from .localization.vision import SignReading
from .navigation.graph import Edge, Graph, Node, Room, parse_shape
from .navigation.planner import RoutePlan

EdgePair = tuple[str, str]


# ----- building data (single source for the 3D/2D views) -----------------
class NodeOut(BaseModel):
    id: str
    x: float
    y: float
    z: float
    floor: int
    building: str
    type: str
    label: str | None = None
    room: str | None = None


class RoomOut(BaseModel):
    id: str
    name: str
    type: str
    building: str
    floor: int
    x: float = Field(description="Bounding box: south-west corner, width along x, depth along y")
    y: float
    width: float
    depth: float
    polygon: list[tuple[float, float]] | None = Field(default=None, description="Real shape when not a rectangle")
    entrance: str
    numbered: bool = Field(description="The id is the number on the door sign; otherwise show the name")
    label: str | None = Field(default=None, description="Short map label, if different from the name")
    open: bool = Field(default=False, description="Open space without walls, such as a lounge")


class AreaOut(BaseModel):
    id: str
    type: str = Field(description="stairs | elevator | escalator | lobby | space")
    label: str
    x: float
    y: float
    width: float
    depth: float
    polygon: list[tuple[float, float]] | None = None
    door: tuple[float, float] | None = None
    rear_door: tuple[float, float] | None = None
    open: bool = Field(default=False, description="No walls, such as an elevator lobby")


class EdgeOut(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_: str = Field(alias="from")
    to: str
    distance: float
    accessible: bool
    kind: str
    blocked: bool
    wait_s: float


class FloorOut(BaseModel):
    partial: bool = False
    building: str
    building_name: str
    floor: int
    elevation: float
    outline: list[tuple[float, float]]
    rooms: list[RoomOut]
    areas: list[AreaOut]
    nodes: list[NodeOut]
    edges: list[EdgeOut]


class CampusBuildingOut(BaseModel):
    id: str
    name: str
    address: str
    room_prefixes: list[str] = Field(description="Room-number letters of this building, e.g. ['N', 'S']")
    example_room: str
    center: tuple[float, float] = Field(description="[latitude, longitude]")
    outline: list[tuple[float, float]] = Field(description="Footprint as [latitude, longitude] points; may be empty")
    radius_m: float = Field(description="Approximate footprint radius when there is no outline")
    mapped_floors: list[int] = Field(description="Floors of this building on the indoor map")


class CampusOut(BaseModel):
    name: str
    buildings: list[CampusBuildingOut]


class BuildingOut(BaseModel):
    floors: list[FloorOut]
    links: list[EdgeOut] = Field(description="Edges between floors (stairs, elevators)")
    campus: CampusOut = Field(description="Campus buildings: names, room prefixes and geographic footprints")


# ----- routing ----------------------------------------------------------------
class RouteRequest(BaseModel):
    start: str = Field(description="Room number or node id", examples=["F1301"])
    goal: str = Field(description="Room number or node id", examples=["F1304"])
    accessible: bool = False
    blocked_edges: list[EdgePair] = Field(default_factory=list, description="Extra closed passages")


class StepOut(BaseModel):
    kind: str
    text: str
    floor: int
    node: str
    distance: float
    checkpoint: str | None = None


class SegmentOut(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_: str = Field(alias="from")
    to: str
    kind: str
    distance: float


class ValidationOut(BaseModel):
    valid: bool
    issues: list[str]
    floors: list[int]
    uses_stairs: bool
    uses_elevator: bool


class RoutePlanOut(BaseModel):
    start: str
    start_label: str
    goal: str
    goal_label: str
    goal_room: str | None
    accessible: bool
    path: list[str]
    segments: list[SegmentOut]
    distance: float
    walking_seconds: float
    floors: list[int]
    summary: str
    steps: list[StepOut]
    validation: ValidationOut


# ----- localization ------------------------------------------------------------
class LocateRequest(BaseModel):
    text: str = Field(description="Room number on the nearest door, or a landmark", examples=["F1301"])
    floor_hint: int | None = Field(default=None, description="Floor the user says they are on")
    building_hint: str | None = Field(
        default=None, max_length=20, description="Campus building the user chose; completes numbers typed without a letter"
    )


class PhotoRequest(BaseModel):
    image_base64: str = Field(min_length=1, max_length=12_000_000, description="Base64-encoded photo")
    media_type: str = "image/jpeg"


class ImageLocateRequest(PhotoRequest):
    floor_hint: int | None = None
    building_hint: str | None = Field(default=None, max_length=20)


class CandidateOut(BaseModel):
    node: str
    room: str | None
    floor: int
    label: str
    score: float
    reason: str


class SignReadingOut(BaseModel):
    room_number: str
    other_text: str
    confidence: str


class LocateOut(BaseModel):
    status: str
    query: str
    message: str
    normalized: str | None
    candidates: list[CandidateOut]
    needs_confirmation: bool
    building: str | None = Field(default=None, description="Campus building id the room number belongs to")
    floor: int | None = Field(default=None, description="Floor the room number is on (also when it is not mapped)")
    reading: SignReadingOut | None = None


class SceneCandidateOut(CandidateOut):
    building: str
    x: float
    y: float


class SceneLocateOut(LocateOut):
    candidates: list[SceneCandidateOut]
    observations: list[str]
    address: SceneAddress | None = None


class RoomMatchOut(BaseModel):
    room: RoomOut
    score: float
    reason: str


# ----- class schedule (the schedule itself stays on the user's device) -------------
class RoomCheckRequest(BaseModel):
    rooms: list[Annotated[str, Field(max_length=80)]] = Field(
        min_length=1,
        max_length=40,
        description="Class rooms or professors' offices as written",
        examples=[["F1304", "Fiterman Hall 1306", "S710"]],
    )
    building_hint: str | None = Field(
        default=None, max_length=20, description="Building for room numbers written without their letter"
    )


class RoomCheckOut(BaseModel):
    status: str = Field(description="mapped | ambiguous | not_found | unmapped | invalid | empty")
    text: str = Field(description="What was checked")
    message: str
    number: str | None = Field(description="The room number as the map writes it (F1304), when one was recognized")
    room: str | None = Field(description="Room id on the map when status is mapped")
    building: str | None
    floor: int | None = Field(description="Floor of the room number, also when it is not mapped")
    options: list[str] = Field(description="Room ids to pick from: several matches, or similar numbers")


class ScheduleClassOut(BaseModel):
    course: str
    title: str
    days: list[str] = Field(description="Mon, Tue, Wed, Thu, Fri, Sat, Sun")
    start: str = Field(description="24-hour HH:MM, or empty when not known")
    end: str
    room: RoomCheckOut


class ScheduleImportOut(BaseModel):
    classes: list[ScheduleClassOut]
    confidence: str = Field(description="high | medium | low: how well OpenAI could read the photo")
    message: str


# ----- syllabi: professors' offices and office hours (kept on the user's device) ------
class OfficeHourOut(BaseModel):
    days: list[str] = Field(description="Mon, Tue, Wed, Thu, Fri, Sat, Sun")
    start: str = Field(description="24-hour HH:MM, or empty when not known")
    end: str


class InstructorOut(BaseModel):
    name: str = Field(description="As printed; empty when the syllabus gives none")
    email: str
    office: RoomCheckOut
    hours: list[OfficeHourOut]
    hours_note: str = Field(description="Anything else about office hours: 'also by appointment', 'Thursdays on Zoom'")


class SyllabusImportOut(BaseModel):
    course: str
    title: str
    instructors: list[InstructorOut]
    confidence: str = Field(description="high | medium | low: how well OpenAI could read the syllabus")
    message: str


# ----- agent ---------------------------------------------------------------------
class ChatTurnIn(BaseModel):
    role: Literal["user", "assistant"]
    text: str = Field(max_length=4000)


class AgentRequest(BaseModel):
    message: str = Field(min_length=1, max_length=1000, examples=["Get me to F1304 without stairs"])
    history: list[ChatTurnIn] = Field(default_factory=list, max_length=20)
    current_location: str | None = Field(default=None, description="Location the user confirmed")
    building: str | None = Field(default=None, max_length=20, description="Campus building the user chose")
    accessible: bool = False
    blocked_edges: list[EdgePair] = Field(default_factory=list)


class TraceOut(BaseModel):
    tool: str
    input: dict[str, Any]
    ok: bool
    summary: str


class AgentOut(BaseModel):
    reply: str
    notice: str | None
    route: RoutePlanOut | None
    location: LocateOut | None
    goal_room: str | None
    accessible: bool
    trace: list[TraceOut]


class AgentStatus(BaseModel):
    available: bool = Field(description="OpenAI is available for this feature")
    model: str | None
    reason: str | None = Field(description="Why OpenAI is unavailable, if it is")


class HealthOut(BaseModel):
    status: str
    agent: AgentStatus
    schedule_photo: AgentStatus
    syllabus_photo: AgentStatus
    floors: list[int]
    rooms: int
    data_errors: int
    data_warnings: int


# ----- converters ------------------------------------------------------------------
def node_out(node: Node) -> NodeOut:
    return NodeOut(
        id=node.id, x=node.x, y=node.y, z=node.z, floor=node.floor, building=node.building,
        type=node.type, label=node.label, room=node.room,
    )


def room_out(room: Room) -> RoomOut:
    return RoomOut(
        id=room.id, name=room.name, type=room.type, building=room.building, floor=room.floor,
        x=room.x, y=room.y, width=room.width, depth=room.depth,
        polygon=list(room.polygon) if room.polygon else None,
        entrance=room.entrance, numbered=room.numbered, label=room.label, open=room.open,
    )


def area_out(raw: dict[str, Any]) -> AreaOut:
    x, y, width, depth, polygon = parse_shape(raw, f"area {raw.get('id', '?')}")
    return AreaOut(
        id=str(raw["id"]), type=str(raw.get("type", "area")), label=str(raw.get("label", raw["id"])),
        x=x, y=y, width=width, depth=depth, polygon=list(polygon) if polygon else None,
        rear_door=raw.get("rear_door"),
        door=tuple(raw["door"]) if raw.get("door") else None, open=bool(raw.get("open", False)),
    )


def edge_out(edge: Edge) -> EdgeOut:
    return EdgeOut(
        from_=edge.a, to=edge.b, distance=edge.distance, accessible=edge.accessible,
        kind=edge.kind, blocked=edge.blocked, wait_s=edge.wait_s,
    )


def campus_out(graph: Graph, campus: Campus) -> CampusOut:
    return CampusOut(
        name=campus.name,
        buildings=[
            CampusBuildingOut(
                id=b.id, name=b.name, address=b.address, room_prefixes=list(b.room_prefixes),
                example_room=b.example_room, center=b.center, outline=list(b.outline), radius_m=b.radius_m,
                mapped_floors=sorted({f.floor for f in graph.floors if f.building == b.id}),
            )
            for b in campus.buildings
        ],
    )


def building_out(graph: Graph, campus: Campus) -> BuildingOut:
    floors = []
    for floor in graph.floors:
        data = floor.data
        nodes = [n for n in graph.nodes.values() if n.floor == floor.floor and n.building == floor.building]
        node_ids = {n.id for n in nodes}
        floors.append(
            FloorOut(
                partial=data.get("partial", False),
                building=floor.building,
                building_name=str(data.get("building_name", f"Building {floor.building}")),
                floor=floor.floor,
                elevation=floor.elevation,
                outline=[(float(x), float(y)) for x, y in data.get("outline", [])],
                rooms=[room_out(r) for r in graph.rooms.values() if r.floor == floor.floor and r.building == floor.building],
                areas=[area_out(a) for a in data.get("areas", [])],
                nodes=[node_out(n) for n in nodes],
                edges=[edge_out(e) for e in graph.edges if e.a in node_ids and e.b in node_ids],
            )
        )
    links = [edge_out(e) for e in graph.edges if graph.nodes[e.a].floor != graph.nodes[e.b].floor]
    return BuildingOut(floors=floors, links=links, campus=campus_out(graph, campus))


def plan_out(plan: RoutePlan) -> RoutePlanOut:
    v = plan.validation
    return RoutePlanOut(
        start=plan.start,
        start_label=plan.start_label,
        goal=plan.goal,
        goal_label=plan.goal_label,
        goal_room=plan.goal_room,
        accessible=plan.accessible,
        path=plan.path,
        segments=[SegmentOut(from_=s.start, to=s.end, kind=s.kind, distance=s.distance) for s in plan.segments],
        distance=plan.distance,
        walking_seconds=plan.walking_seconds,
        floors=plan.floors,
        summary=plan.summary,
        steps=[
            StepOut(kind=s.kind, text=s.text, floor=s.floor, node=s.node, distance=round(s.distance, 1), checkpoint=s.checkpoint)
            for s in plan.steps
        ],
        validation=ValidationOut(
            valid=v.valid, issues=v.issues, floors=v.floors, uses_stairs=v.uses_stairs, uses_elevator=v.uses_elevator
        ),
    )


def locate_out(result: LocateResult, reading: SignReading | None = None) -> LocateOut:
    return LocateOut(
        status=result.status,
        query=result.query,
        message=result.message,
        normalized=result.normalized,
        candidates=[
            CandidateOut(node=c.node, room=c.room, floor=c.floor, label=c.label, score=c.score, reason=c.reason)
            for c in result.candidates
        ],
        needs_confirmation=result.needs_confirmation,
        building=result.building,
        floor=result.floor,
        reading=SignReadingOut(**reading.__dict__) if reading else None,
    )


def room_check_out(check: RoomCheck) -> RoomCheckOut:
    return RoomCheckOut(**check.__dict__)


def schedule_import_out(result: ScheduleImport) -> ScheduleImportOut:
    return ScheduleImportOut(
        classes=[
            ScheduleClassOut(
                course=c.course, title=c.title, days=c.days, start=c.start, end=c.end, room=room_check_out(c.room)
            )
            for c in result.classes
        ],
        confidence=result.confidence,
        message=result.message,
    )


def syllabus_import_out(result: SyllabusImport) -> SyllabusImportOut:
    return SyllabusImportOut(
        course=result.course,
        title=result.title,
        instructors=[
            InstructorOut(
                name=i.name,
                email=i.email,
                office=room_check_out(i.office),
                hours=[OfficeHourOut(days=h.days, start=h.start, end=h.end) for h in i.hours],
                hours_note=i.hours_note,
            )
            for i in result.instructors
        ],
        confidence=result.confidence,
        message=result.message,
    )


def scene_locate_out(graph: Graph, scene: SceneLocation) -> SceneLocateOut:
    result = locate_out(scene.result)
    candidates = []
    for candidate in result.candidates:
        node = graph.nodes[candidate.node]
        candidates.append(SceneCandidateOut(
            **candidate.model_dump(), building=node.building, x=node.x, y=node.y,
        ))
    return SceneLocateOut(
        **result.model_dump(exclude={"candidates"}),
        candidates=candidates,
        observations=scene.observations,
        address=scene.address,
    )


def agent_out(reply: AgentReply) -> AgentOut:
    return AgentOut(
        reply=reply.reply,
        notice=reply.notice,
        route=plan_out(reply.plan) if reply.plan else None,
        location=locate_out(reply.location) if reply.location else None,
        goal_room=reply.goal_room,
        accessible=reply.accessible,
        trace=[TraceOut(tool=t.tool, input=t.input, ok=t.ok, summary=t.summary) for t in reply.trace],
    )
