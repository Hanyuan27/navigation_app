// Mirror of frontend/src/types.ts (itself in sync with backend/app/schemas.py). Keep the three in step.

// ----- building data (single source for the 3D and 2D views) -----
export interface MapNode {
  id: string;
  x: number;
  y: number;
  z: number;
  floor: number;
  building: string;
  type: string; // door | junction | stairs | elevator | escalator
  label: string | null;
  room: string | null;
}

export type Point = [number, number];

export interface Room {
  id: string;
  name: string; // may be empty: then the number is all the door says
  type: string;
  building: string;
  floor: number;
  x: number; // bounding box: south-west corner
  y: number;
  width: number; // along x
  depth: number; // along y
  polygon: Point[] | null; // real outline when the room is not a rectangle
  entrance: string;
  numbered: boolean; // the id is the number on the door sign; otherwise show the name
  label: string | null; // short map label ("Restroom"), if different from the name
  open: boolean; // no walls: a lounge or hall people walk through
}

export interface Area {
  id: string;
  type: string; // stairs | elevator | escalator | lobby | space
  label: string; // may be empty (unlabeled on the map)
  x: number;
  y: number;
  width: number;
  depth: number;
  polygon: Point[] | null;
  door: Point | null;
  open: boolean; // no walls, such as an elevator lobby
}

export interface MapEdge {
  from: string;
  to: string;
  distance: number;
  accessible: boolean;
  kind: string; // corridor | stairs | elevator | escalator
  blocked: boolean;
  wait_s: number;
}

export interface Floor {
  building: string;
  building_name: string;
  floor: number;
  elevation: number;
  outline: Point[];
  rooms: Room[];
  areas: Area[];
  nodes: MapNode[];
  edges: MapEdge[];
}

/** A campus building from data/campus.json. Coordinates are [latitude, longitude]. */
export interface CampusBuilding {
  id: string;
  name: string;
  address: string;
  room_prefixes: string[]; // room-number letters, e.g. ["N", "S"]
  example_room: string;
  center: [number, number];
  outline: [number, number][]; // footprint polygon; may be empty (then radius_m)
  radius_m: number;
  mapped_floors: number[]; // floors on the indoor map
}

export interface Campus {
  name: string;
  buildings: CampusBuilding[];
}

export interface Building {
  floors: Floor[];
  links: MapEdge[];
  campus: Campus;
}

// ----- routing -----
export type EdgePair = [string, string];

export interface RouteRequest {
  start: string;
  goal: string;
  accessible?: boolean;
  blocked_edges?: EdgePair[];
}

export interface Step {
  kind: "start" | "walk" | "floor_change" | "arrive";
  text: string;
  floor: number;
  node: string;
  distance: number;
  checkpoint: string | null;
}

export interface Segment {
  from: string;
  to: string;
  kind: string;
  distance: number;
}

export interface RouteValidation {
  valid: boolean;
  issues: string[];
  floors: number[];
  uses_stairs: boolean;
  uses_elevator: boolean;
}

export interface RoutePlan {
  start: string;
  start_label: string;
  goal: string;
  goal_label: string;
  goal_room: string | null;
  accessible: boolean;
  path: string[];
  segments: Segment[];
  distance: number;
  walking_seconds: number;
  floors: number[];
  summary: string;
  steps: Step[];
  validation: RouteValidation;
}

// ----- localization -----
export interface Candidate {
  node: string;
  room: string | null;
  floor: number;
  label: string;
  score: number;
  reason: string;
}

export interface SignReading {
  room_number: string;
  other_text: string;
  confidence: string;
}

// unmapped: a real campus room on a floor (or in a building) that is not on the indoor map yet.
export type LocateStatus =
  | "exact"
  | "ambiguous"
  | "not_found"
  | "floor_mismatch"
  | "unmapped"
  | "unknown_building"
  | "empty";

export interface LocateResult {
  status: LocateStatus;
  query: string;
  message: string;
  normalized: string | null;
  candidates: Candidate[];
  needs_confirmation: boolean;
  building: string | null; // campus building id the room number belongs to
  floor: number | null; // floor of that room number, also when it is not mapped
  reading: SignReading | null;
}

export interface RoomMatch {
  room: Room;
  score: number;
  reason: string;
}

// ----- class schedule (the schedule itself is saved on the device) -----
export type Weekday = "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun";

// mapped: one room on the map. unmapped: a real campus room on a floor (or in a building)
// that is not on the indoor map yet. empty: online, TBA or no room given.
export type RoomCheckStatus = "mapped" | "ambiguous" | "not_found" | "unmapped" | "invalid" | "empty";

export interface RoomCheck {
  status: RoomCheckStatus;
  text: string; // what was checked
  message: string;
  number: string | null; // the room number as the map writes it (F1304), when one was recognized
  room: string | null; // room id on the map when status is mapped
  building: string | null;
  floor: number | null; // floor of the room number, also when it is not mapped
  options: string[]; // room ids to pick from: several matches, or similar numbers
}

export interface ScheduleClassReading {
  course: string;
  title: string;
  days: Weekday[];
  start: string; // 24-hour HH:MM, or "" when not known
  end: string;
  room: RoomCheck;
}

export interface ScheduleImport {
  classes: ScheduleClassReading[];
  confidence: string; // high | medium | low
  message: string;
}

// ----- syllabi: professors' offices and office hours (saved on the device) -----
export interface OfficeHourReading {
  days: Weekday[];
  start: string; // 24-hour HH:MM, or "" when not known
  end: string;
}

export interface InstructorReading {
  name: string; // as printed; "" when the syllabus gives none
  email: string;
  office: RoomCheck;
  hours: OfficeHourReading[];
  hours_note: string; // anything else about office hours: "also by appointment", "Thursdays on Zoom"
}

export interface SyllabusImport {
  course: string;
  title: string;
  instructors: InstructorReading[];
  confidence: string; // high | medium | low
  message: string;
}

// ----- agent -----
export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

export interface AgentRequest {
  message: string;
  history: ChatTurn[];
  current_location: string | null;
  building: string | null;
  accessible: boolean;
  blocked_edges: EdgePair[];
}

export interface TraceEntry {
  tool: string;
  input: Record<string, unknown>;
  ok: boolean;
  summary: string;
}

export interface AgentResponse {
  reply: string;
  notice: string | null;
  route: RoutePlan | null;
  location: LocateResult | null;
  goal_room: string | null;
  accessible: boolean;
  trace: TraceEntry[];
}

export interface Health {
  status: string;
  agent: { available: boolean; model: string | null; reason: string | null };
  schedule_photo?: Health["agent"];
  syllabus_photo?: Health["agent"];
  floors: number[];
  rooms: number;
  data_errors: number;
  data_warnings: number;
}
