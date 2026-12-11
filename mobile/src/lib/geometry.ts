// Geometry derived from the floor JSON (GET /api/building), as in
// frontend/src/lib/geometry.ts: nothing is hard-coded, the plans and the
// stacked view use the same coordinates as the A* graph.

import type { Building, Floor, MapNode, Point } from "./types";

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
export const GOAL_COLOR = "#fca5a5";
export const SELECTED_COLOR = "#fde68a";
/** A room on the user's schedule; the destination and a selected room win over it. */
export const CLASS_ROOM_COLOR = "#a78bfa";
/** A professor's office; a class in the same room wins over it. */
export const OFFICE_ROOM_COLOR = "#5eead4";

export function roomColor(type: string): string {
  return ROOM_COLORS[type] ?? "#dde3ea";
}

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

function crossings(points: Point[], y: number): number[] {
  const xs: number[] = [];
  for (const [[ax, ay], [bx, by]] of edgesOf(points)) {
    if (ay > y !== by > y) xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
  }
  return xs.sort((a, b) => a - b);
}

/** Where a shape's label goes: the centroid when inside, else the middle of the widest run. */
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

export interface Box {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export function boxOf(points: Point[], pad = 0): Box {
  return {
    minX: Math.min(...points.map((p) => p[0])) - pad,
    maxX: Math.max(...points.map((p) => p[0])) + pad,
    minY: Math.min(...points.map((p) => p[1])) - pad,
    maxY: Math.max(...points.map((p) => p[1])) + pad,
  };
}

export function floorBox(floor: Floor, pad = 2): Box {
  return boxOf([...floor.outline, ...floor.nodes.map((n): Point => [n.x, n.y])], pad);
}

export function nodeIndex(building: Building): Map<string, MapNode> {
  const map = new Map<string, MapNode>();
  for (const floor of building.floors) for (const node of floor.nodes) map.set(node.id, node);
  return map;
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

export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds - minutes * 60);
  return rest ? `${minutes} min ${rest} s` : `${minutes} min`;
}

/** "11–12" for a run of floors, "2, 5" otherwise. */
export function formatFloors(floors: number[]): string {
  const sorted = [...floors].sort((a, b) => a - b);
  if (sorted.length > 1 && sorted.every((f, i) => i === 0 || f === sorted[i - 1] + 1)) {
    return `${sorted[0]}–${sorted[sorted.length - 1]}`;
  }
  return sorted.join(", ");
}

export function capitalize(text: string): string {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

/** Runs of consecutive path nodes on one floor of one building (the route drawn on that floor). */
export function runsOnFloor(path: string[], nodes: Map<string, MapNode>, building: string, floor: number): MapNode[][] {
  const runs: MapNode[][] = [];
  let run: MapNode[] = [];
  for (const id of path) {
    const n = nodes.get(id);
    if (n && n.building === building && n.floor === floor) run.push(n);
    else {
      if (run.length > 1) runs.push(run);
      run = [];
    }
  }
  if (run.length > 1) runs.push(run);
  return runs;
}
