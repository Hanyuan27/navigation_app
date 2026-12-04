// Geometry derived from the floor JSON (served by GET /api/building).
// Nothing here is hard-coded: walls, slabs and the route all come from the
// same coordinates the A* graph uses.

import type { Building, Floor, MapNode } from "../types";

// Cut-away walls: low enough that the corridor (and the route in it) stays
// visible from an oblique camera.
export const WALL_HEIGHT = 1.2;
export const WALL_THICKNESS = 0.15;
export const DOOR_WIDTH = 1.2;
// View-only vertical stretch so the corridor of a lower floor stays visible
// under the floor above it in the stacked 3D view.
export const FLOOR_GAP_SCALE = 3;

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
  lab: "#dccbf3",
  office: "#cde8d2",
  restroom: "#c4ece8",
  lounge: "#f7dcc0",
  study: "#f3e7b5",
  stairs: "#f5c9a8",
  elevator: "#bcd3f7",
};

export function roomColor(type: string): string {
  return ROOM_COLORS[type] ?? "#dde3ea";
}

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

/** Walls of every room and area on a floor, merged where rooms share a wall, with door openings cut out. */
export function buildWalls(floor: Floor): WallSegment[] {
  const horizontal = new Map<number, Interval[]>(); // y -> x intervals
  const vertical = new Map<number, Interval[]>(); // x -> y intervals
  const hCuts = new Map<number, Interval[]>();
  const vCuts = new Map<number, Interval[]>();
  const diagonal: WallSegment[] = [];
  const add = (map: Map<number, Interval[]>, k: number, iv: Interval) => {
    const key = keyOf(k);
    map.set(key, [...(map.get(key) ?? []), iv]);
  };

  const nodes = new Map(floor.nodes.map((n) => [n.id, n]));
  const rects = [
    ...floor.rooms.map((r) => {
      const door = nodes.get(r.entrance);
      return { ...r, door: door ? ([door.x, door.y] as [number, number]) : null };
    }),
    ...floor.areas,
  ];

  for (const r of rects) {
    const x0 = r.x;
    const x1 = r.x + r.width;
    const y0 = r.y;
    const y1 = r.y + r.depth;
    add(horizontal, y0, [x0, x1]);
    add(horizontal, y1, [x0, x1]);
    add(vertical, x0, [y0, y1]);
    add(vertical, x1, [y0, y1]);
    if (r.door) {
      const [dx, dy] = r.door;
      const half = DOOR_WIDTH / 2;
      const sides = [
        { d: Math.abs(dy - y0), cut: () => add(hCuts, y0, [dx - half, dx + half]) },
        { d: Math.abs(dy - y1), cut: () => add(hCuts, y1, [dx - half, dx + half]) },
        { d: Math.abs(dx - x0), cut: () => add(vCuts, x0, [dy - half, dy + half]) },
        { d: Math.abs(dx - x1), cut: () => add(vCuts, x1, [dy - half, dy + half]) },
      ];
      sides.sort((a, b) => a.d - b.d)[0].cut();
    }
  }

  // Exterior walls from the outline polygon.
  const outline = floor.outline;
  outline.forEach(([ax, ay], i) => {
    const [bx, by] = outline[(i + 1) % outline.length];
    if (Math.abs(ay - by) < EPS) add(horizontal, ay, [Math.min(ax, bx), Math.max(ax, bx)]);
    else if (Math.abs(ax - bx) < EPS) add(vertical, ax, [Math.min(ay, by), Math.max(ay, by)]);
    else diagonal.push({ x1: ax, y1: ay, x2: bx, y2: by });
  });

  const walls: WallSegment[] = [...diagonal];
  for (const [y, list] of horizontal)
    for (const [a, b] of subtractIntervals(mergeIntervals(list), hCuts.get(y) ?? []))
      walls.push({ x1: a, y1: y, x2: b, y2: y });
  for (const [x, list] of vertical)
    for (const [a, b] of subtractIntervals(mergeIntervals(list), vCuts.get(x) ?? []))
      walls.push({ x1: x, y1: a, x2: x, y2: b });
  return walls;
}

export function buildingBounds(building: Building): Bounds {
  const b: Bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const floor of building.floors) {
    const points: [number, number][] = [...floor.outline, ...floor.nodes.map((n) => [n.x, n.y] as [number, number])];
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
export function makeToScene(bounds: Bounds) {
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  return (x: number, y: number, z: number, lift = 0): [number, number, number] => [
    x - cx,
    z * FLOOR_GAP_SCALE + lift,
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
