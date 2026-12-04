// API types. Keep in sync with backend/app/schemas.py.

// ----- building data (single source for the 3D and 2D views) -----
export interface MapNode {
  id: string;
  x: number;
  y: number;
  z: number;
  floor: number;
  building: string;
  type: string; // door | junction | stairs | elevator | ...
  label: string | null;
  room: string | null;
}

export interface Room {
  id: string;
  name: string;
  type: string;
  building: string;
  floor: number;
  x: number; // south-west corner
  y: number;
  width: number; // along x
  depth: number; // along y
  entrance: string;
}

export interface Area {
  id: string;
  type: string;
  label: string;
  x: number;
  y: number;
  width: number;
  depth: number;
  door: [number, number] | null;
}

export interface MapEdge {
  from: string;
  to: string;
  distance: number;
  accessible: boolean;
  kind: string; // corridor | stairs | elevator
  blocked: boolean;
  wait_s: number;
}

export interface Floor {
  building: string;
  building_name: string;
  floor: number;
  elevation: number;
  outline: [number, number][];
  rooms: Room[];
  areas: Area[];
  nodes: MapNode[];
  edges: MapEdge[];
}

export interface Building {
  floors: Floor[];
  links: MapEdge[];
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

export type LocateStatus = "exact" | "ambiguous" | "not_found" | "floor_mismatch" | "unknown_building" | "empty" | "address";

export interface LocateResult {
  status: LocateStatus;
  query: string;
  message: string;
  normalized: string | null;
  candidates: Candidate[];
  needs_confirmation: boolean;
  reading: SignReading | null;
}

export interface SceneLocateResult extends LocateResult {
  candidates: (Candidate & { building: string; x: number; y: number })[];
  observations: string[];
  address: {
    place: string;
    address: string;
    sources: { url: string; title: string }[];
  } | null;
}

export interface RoomMatch {
  room: Room;
  score: number;
  reason: string;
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
  mode: "openai" | "offline";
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
  agent: { mode: "openai" | "offline"; model: string | null; reason: string | null };
  floors: number[];
  rooms: number;
  data_errors: number;
  data_warnings: number;
}
