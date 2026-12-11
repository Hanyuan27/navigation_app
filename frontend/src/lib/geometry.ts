// Geometry derived from the floor JSON (served by GET /api/building).
// Nothing here is hard-coded: walls, slabs and the route all come from the
// same coordinates the A* graph uses.

import type { Building, Floor, MapNode, Point } from "../types";

// Cut-away walls: low enough that the corridor (and the route in it) stays
// visible from an oblique camera.
export const WALL_HEIGHT = 1.2;
export const WALL_THICKNESS = 0.15;
export const DOOR_WIDTH = 1.2;
// View-only vertical stretch so the corridor of a lower floor stays visible
// under the floor above it in the stacked 3D view (the least it is stretched).
export const FLOOR_GAP_SCALE = 3;
// Stacked floors sit this many times the building's depth (as the camera sees
// it) apart, so from the stacked camera angle each floor shows past the floor
// above it (floorGapScale here, CameraRig in BuildingScene).
export const STACK_SPREAD = 0.75;

export interface WallSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export const ROOM_COLORS: Record<string, string> = {
  classroom: "#c7dbf5",
  room: "#d3e0f2",
  lab: "#dccbf3",
  office: "#cde8d2",
  restroom: "#c4ece8",
  lounge: "#f7dcc0",
  pantry: "#f6e2c8",
  study: "#f3e7b5",
  terrace: "#d6ecc9",
  stairs: "#f5c9a8",
  escalator: "#f3d0b5",
  elevator: "#bcd3f7",
  lobby: "#e1eafa",
  space: "#e4e8ee",
};

export function roomColor(type: string): string {
  return ROOM_COLORS[type] ?? "#dde3ea";
}

/** Fill of a room on the user's schedule (2D and 3D); the destination and a selected room win over it. */
export const CLASS_ROOM_COLOR = "#a78bfa"; // stronger than the lab color, so the two never look alike
/** Fill of a professor's office the user added (2D and 3D); a class room wins over it. */
export const OFFICE_ROOM_COLOR = "#5eead4"; // far stronger than the restroom and office pastels

// ----- shapes: rooms and areas are rectangles or polygons -----
export interface Shape {
  x: number;
  y: number;
  width: number;
  depth: number;
  polygon: Point[] | null;
}

/** A room's or area's outline: its polygon, or the corners of its rectangle. */
export function outlineOf(s: Shape): Point[] {
  if (s.polygon && s.polygon.length >= 3) return s.polygon;
  return [
    [s.x, s.y],
    [s.x + s.width, s.y],
    [s.x + s.width, s.y + s.depth],
    [s.x, s.y + s.depth],
  ];
}

function edgesOf(points: Point[]): [Point, Point][] {
  return points.map((p, i) => [p, points[(i + 1) % points.length]]);
}

/** Signed area (shoelace): positive when counter-clockwise. */
export function polygonArea(points: Point[]): number {
  return edgesOf(points).reduce((sum, [[ax, ay], [bx, by]]) => sum + ax * by - bx * ay, 0) / 2;
}

export function pointInPolygon(x: number, y: number, points: Point[]): boolean {
  let inside = false;
  for (const [[ax, ay], [bx, by]] of edgesOf(points)) {
    if (ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay)) inside = !inside;
  }
  return inside;
}

/** x where the horizontal line at y crosses the outline, sorted. */
function crossings(points: Point[], y: number): number[] {
  const xs: number[] = [];
  for (const [[ax, ay], [bx, by]] of edgesOf(points)) {
    if (ay > y !== by > y) xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
  }
  return xs.sort((a, b) => a - b);
}

/**
 * Where a shape's label goes (same rule as label_point in backend graph.py): the
 * centroid when it lies inside, otherwise the middle of the widest horizontal run,
 * so L-shaped rooms get their label inside them.
 */
export function labelPoint(points: Point[]): Point {
  const area = polygonArea(points);
  if (Math.abs(area) > 1e-9) {
    let cx = 0;
    let cy = 0;
    for (const [[ax, ay], [bx, by]] of edgesOf(points)) {
      const cross = ax * by - bx * ay;
      cx += (ax + bx) * cross;
      cy += (ay + by) * cross;
    }
    cx /= 6 * area;
    cy /= 6 * area;
    if (pointInPolygon(cx, cy, points)) return [cx, cy];
  }
  const ys = [...new Set(points.map((p) => p[1]))].sort((a, b) => a - b);
  let best: { width: number; point: Point } | null = null;
  for (let i = 0; i + 1 < ys.length; i++) {
    const y = (ys[i] + ys[i + 1]) / 2;
    const xs = crossings(points, y);
    for (let j = 0; j + 1 < xs.length; j += 2) {
      if (!best || xs[j + 1] - xs[j] > best.width) best = { width: xs[j + 1] - xs[j], point: [(xs[j] + xs[j + 1]) / 2, y] };
    }
  }
  if (best) return best.point;
  return [points.reduce((s, p) => s + p[0], 0) / points.length, points.reduce((s, p) => s + p[1], 0) / points.length];
}

/** Width of the horizontal run through (x, y) inside the shape: how much room a label has. */
export function runWidth(points: Point[], x: number, y: number): number {
  const xs = crossings(points, y);
  for (let j = 0; j + 1 < xs.length; j += 2) if (xs[j] <= x + 1e-6 && x <= xs[j + 1] + 1e-6) return xs[j + 1] - xs[j];
  return 0;
}

// ----- walls -----
type Interval = [number, number];
const EPS = 0.01;
const keyOf = (v: number) => Math.round(v * 100) / 100;

function mergeIntervals(list: Interval[]): Interval[] {
  const sorted = [...list].sort((a, b) => a[0] - b[0]);
  const out: Interval[] = [];
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + EPS) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

function subtractIntervals(list: Interval[], cuts: Interval[]): Interval[] {
  let pieces = list;
  for (const [ca, cb] of cuts) {
    const next: Interval[] = [];
    for (const [a, b] of pieces) {
      if (cb <= a || ca >= b) {
        next.push([a, b]);
        continue;
      }
      if (ca > a) next.push([a, ca]);
      if (cb < b) next.push([cb, b]);
    }
    pieces = next;
  }
  return pieces.filter(([a, b]) => b - a > 0.05);
}

function closestOnSegment([px, py]: Point, [[ax, ay], [bx, by]]: [Point, Point]): { d: number; p: Point } {
  const dx = bx - ax;
  const dy = by - ay;
  const length2 = dx * dx + dy * dy;
  const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length2));
  const p: Point = [ax + t * dx, ay + t * dy];
  return { d: Math.hypot(px - p[0], py - p[1]), p };
}

interface SlantedCut {
  x: number;
  y: number;
  ux: number; // direction of the wall the door is in
  uy: number;
}

/** A slanted wall with door openings cut out: every opening along it (curved walls are many short pieces). */
function cutSlanted(seg: WallSegment, cuts: SlantedCut[]): WallSegment[] {
  const length = Math.hypot(seg.x2 - seg.x1, seg.y2 - seg.y1);
  if (length < 1e-6) return [];
  const ux = (seg.x2 - seg.x1) / length;
  const uy = (seg.y2 - seg.y1) / length;
  const half = DOOR_WIDTH / 2;
  const removed: Interval[] = [];
  for (const c of cuts) {
    if (Math.abs(c.ux * ux + c.uy * uy) < 0.8) continue; // a wall in another direction
    const along = (c.x - seg.x1) * ux + (c.y - seg.y1) * uy;
    const across = Math.abs((c.x - seg.x1) * uy - (c.y - seg.y1) * ux);
    if (across > 0.3) continue;
    const reach = Math.sqrt(half * half - across * across);
    removed.push([along - reach, along + reach]);
  }
  return subtractIntervals([[0, length]], removed).map(([a, b]) => ({
    x1: seg.x1 + ux * a,
    y1: seg.y1 + uy * a,
    x2: seg.x1 + ux * b,
    y2: seg.y1 + uy * b,
  }));
}

/** Walls of every room and area on a floor (rectangles and polygons), merged where rooms share a wall, with door openings cut out.
 * Open rooms and areas (a lounge, an elevator lobby) have no walls of their own. */
export function buildWalls(floor: Floor): WallSegment[] {
  const horizontal = new Map<number, Interval[]>(); // y -> x intervals
  const vertical = new Map<number, Interval[]>(); // x -> y intervals
  const hCuts = new Map<number, Interval[]>();
  const vCuts = new Map<number, Interval[]>();
  const slanted = new Map<string, WallSegment>(); // shared slanted walls only once
  const slantedCuts: SlantedCut[] = [];
  const add = (map: Map<number, Interval[]>, k: number, iv: Interval) => {
    const key = keyOf(k);
    map.set(key, [...(map.get(key) ?? []), iv]);
  };
  const addEdge = ([ax, ay]: Point, [bx, by]: Point) => {
    if (Math.abs(ay - by) < EPS) add(horizontal, ay, [Math.min(ax, bx), Math.max(ax, bx)]);
    else if (Math.abs(ax - bx) < EPS) add(vertical, ax, [Math.min(ay, by), Math.max(ay, by)]);
    else {
      const a = `${keyOf(ax)},${keyOf(ay)}`;
      const b = `${keyOf(bx)},${keyOf(by)}`;
      slanted.set(a < b ? `${a}|${b}` : `${b}|${a}`, { x1: ax, y1: ay, x2: bx, y2: by });
    }
  };

  const nodes = new Map(floor.nodes.map((n) => [n.id, n]));
  const shapes = [
    ...floor.rooms
      .filter((r) => !r.open)
      .map((r) => {
        const door = nodes.get(r.entrance);
        return { outline: outlineOf(r), rear: null, door: door ? ([door.x, door.y] as Point) : null };
      }),
    ...floor.areas.filter((a) => !a.open).map((a) => ({ outline: outlineOf(a), door: a.door, rear: a.rear_door })),
  ];

  for (const shape of shapes) {
    const { outline, door } = shape;
    if (shape.rear) {
      // The second elevator opening runs along the opposite horizontal wall.
      const [x, y] = shape.rear;
      add(hCuts, y, [x - DOOR_WIDTH / 2, x + DOOR_WIDTH / 2]);
    }
    const edges = edgesOf(outline);
    for (const [a, b] of edges) addEdge(a, b);
    if (!door) continue;
    // The opening goes in the wall nearest to the door point.
    let nearest = edges[0];
    let best = closestOnSegment(door, nearest);
    for (const edge of edges.slice(1)) {
      const hit = closestOnSegment(door, edge);
      if (hit.d < best.d) {
        nearest = edge;
        best = hit;
      }
    }
    const [[ax, ay], [bx, by]] = nearest;
    const [dx, dy] = door;
    const half = DOOR_WIDTH / 2;
    if (Math.abs(ay - by) < EPS) add(hCuts, ay, [dx - half, dx + half]);
    else if (Math.abs(ax - bx) < EPS) add(vCuts, ax, [dy - half, dy + half]);
    else {
      const length = Math.hypot(bx - ax, by - ay);
      slantedCuts.push({ x: best.p[0], y: best.p[1], ux: (bx - ax) / length, uy: (by - ay) / length });
    }
  }

  // Exterior walls from the outline polygon.
  if (!floor.partial) for (const [a, b] of edgesOf(floor.outline)) addEdge(a, b);

  const walls: WallSegment[] = [];
  for (const seg of slanted.values()) walls.push(...cutSlanted(seg, slantedCuts));
  for (const [y, list] of horizontal)
    for (const [a, b] of subtractIntervals(mergeIntervals(list), hCuts.get(y) ?? []))
      walls.push({ x1: a, y1: y, x2: b, y2: y });
  for (const [x, list] of vertical)
    for (const [a, b] of subtractIntervals(mergeIntervals(list), vCuts.get(x) ?? []))
      walls.push({ x1: x, y1: a, x2: x, y2: b });
  return walls;
}

/** Bounds of a building's floors (one building at a time: each has its own coordinates). */
export function buildingBounds(floors: Floor[]): Bounds {
  const b: Bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const floor of floors) {
    const points: Point[] = [...floor.outline, ...floor.nodes.map((n) => [n.x, n.y] as Point)];
    for (const [x, y] of points) {
      b.minX = Math.min(b.minX, x);
      b.maxX = Math.max(b.maxX, x);
      b.minY = Math.min(b.minY, y);
      b.maxY = Math.max(b.maxY, y);
    }
    b.minZ = Math.min(b.minZ, floor.elevation);
    b.maxZ = Math.max(b.maxZ, floor.elevation);
  }
  return b;
}

export function floorBounds(floor: Floor, pad = 2): Bounds {
  const xs = [...floor.outline.map((p) => p[0]), ...floor.nodes.map((n) => n.x)];
  const ys = [...floor.outline.map((p) => p[1]), ...floor.nodes.map((n) => n.y)];
  return {
    minX: Math.min(...xs) - pad,
    maxX: Math.max(...xs) + pad,
    minY: Math.min(...ys) - pad,
    maxY: Math.max(...ys) + pad,
    minZ: floor.elevation,
    maxZ: floor.elevation,
  };
}

/** Data (x east, y north, z up) -> three.js scene (y up), centered on the building. */
/** A long, narrow building (the Main Building runs north-south): the 3D camera looks at it from its side. */
export function isLongBuilding(bounds: Bounds): boolean {
  return bounds.maxY - bounds.minY > (bounds.maxX - bounds.minX) * 1.6;
}

/** Scene units per meter of elevation for one building's floors. A big footprint
 * needs its floors further apart, or the floor above hides the floor below. */
export function floorGapScale(floors: Floor[], bounds: Bounds): number {
  const levels = [...new Set(floors.map((f) => f.elevation))].sort((a, b) => a - b);
  const steps = levels.slice(1).map((z, i) => z - levels[i]);
  if (!steps.length) return FLOOR_GAP_SCALE;
  const seen = isLongBuilding(bounds) ? bounds.maxX - bounds.minX : bounds.maxY - bounds.minY;
  return Math.max(FLOOR_GAP_SCALE, (STACK_SPREAD * seen) / Math.min(...steps));
}

/** A gap between two shown floors is drawn at most this many times the smallest gap. */
const MAX_GAP_STEPS = 2;

/** Elevation drawn in 3D for a building whose mapped floors skip unmapped ones: Fiterman Hall's
 * floor 4 is nine floors below floor 13, and drawn to scale that gap would push the floors far
 * apart. Each gap is drawn at most MAX_GAP_STEPS times the smallest one; elevations in between
 * (the camera's target) are interpolated. */
export function displayElevation(floors: Floor[]): (z: number) => number {
  const levels = [...new Set(floors.map((f) => f.elevation))].sort((a, b) => a - b);
  if (levels.length < 2) return (z) => z;
  const steps = levels.slice(1).map((z, i) => z - levels[i]);
  const cap = Math.min(...steps) * MAX_GAP_STEPS;
  const shown = [levels[0]];
  for (const step of steps) shown.push(shown[shown.length - 1] + Math.min(step, cap));
  return (z) => {
    if (z <= levels[0]) return z;
    for (let i = 1; i < levels.length; i++) {
      if (z <= levels[i]) return shown[i - 1] + ((z - levels[i - 1]) / steps[i - 1]) * (shown[i] - shown[i - 1]);
    }
    return shown[shown.length - 1] + (z - levels[levels.length - 1]);
  };
}

export function makeToScene(bounds: Bounds, gapScale = FLOOR_GAP_SCALE, elevate: (z: number) => number = (z) => z) {
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  return (x: number, y: number, z: number, lift = 0): [number, number, number] => [
    x - cx,
    elevate(z) * gapScale + lift,
    -(y - cy),
  ];
}

export function nodeIndex(building: Building): Map<string, MapNode> {
  const map = new Map<string, MapNode>();
  for (const floor of building.floors) for (const node of floor.nodes) map.set(node.id, node);
  return map;
}

export function edgeKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds - minutes * 60);
  return rest ? `${minutes} min ${rest} s` : `${minutes} min`;
}

/** The map label of a room: its door number (with its name below), or the name of a room without a number. */
export function roomLabel(room: { id: string; name: string; numbered: boolean; label: string | null }): {
  main: string;
  sub: string | null;
} {
  if (!room.numbered) return { main: room.label ?? room.name, sub: null };
  const sub = room.label ?? room.name;
  return { main: room.id, sub: sub && sub !== room.id && sub !== "Classroom" ? sub : null };
}

/** How a room is named in text: "N553 Computer Lab", "F1301", or "South Lounge" when it has no number. */
export function roomTitle(room: { id: string; name: string; numbered: boolean }): string {
  if (!room.numbered) return room.name || room.id;
  return room.name && room.name !== room.id ? `${room.id} ${room.name}` : room.id;
}

const LANDMARK_TYPES = new Set(["door", "stairs", "elevator", "escalator"]); // things a person can see
const MOVER_TYPES = new Set(["stairs", "elevator", "escalator"]);

/**
 * Names the passages on a floor plan for screen readers the way the directions name
 * places (graph.describe in the backend), never by node id: "Passage from N651 to the
 * corridor", "Passage from the stairs by S637 to the corridor", "Corridor between N651
 * and N653". A bare corridor junction goes by its nearest door, stairs or elevator.
 */
export function passageNamer(floor: Pick<Floor, "nodes" | "rooms">): (a: MapNode, b: MapNode) => string {
  const byId = new Map(floor.rooms.map((r) => [r.id, r] as const));
  const byEntrance = new Map(floor.rooms.map((r) => [r.entrance, r] as const));
  const ownName = (n: MapNode): string | null => {
    const room = (n.room ? byId.get(n.room) : undefined) ?? byEntrance.get(n.id);
    if (room) return room.numbered ? room.id : `the ${room.name || "room"}`;
    if (MOVER_TYPES.has(n.type)) {
      const label = n.label ?? n.type;
      return /^[A-Z]/.test(label) ? label : `the ${label}`; // "Stair A", but "the north stairs"
    }
    return n.label;
  };
  const landmarks = floor.nodes.flatMap((n) => {
    const name = LANDMARK_TYPES.has(n.type) ? ownName(n) : null;
    return name ? [{ node: n, name }] : [];
  });
  const nearest = (n: MapNode): string | null => {
    let best: { d: number; id: string; name: string } | null = null;
    for (const { node, name } of landmarks) {
      const d = Math.hypot(node.x - n.x, node.y - n.y);
      if (!best || d < best.d - 1e-9 || (d <= best.d + 1e-9 && node.id < best.id)) best = { d, id: node.id, name };
    }
    return best?.name ?? null;
  };
  return (a, b) => {
    const ownA = ownName(a);
    const ownB = ownName(b);
    if (ownA && ownB) return `Passage from ${ownA} to ${ownB}`;
    if (ownA || ownB) return `Passage from ${ownA ?? ownB} to the corridor`;
    const nearA = nearest(a);
    const nearB = nearest(b);
    if (!nearA || !nearB) return "Corridor";
    return nearA === nearB ? `Corridor by ${nearA}` : `Corridor between ${nearA} and ${nearB}`;
  };
}
