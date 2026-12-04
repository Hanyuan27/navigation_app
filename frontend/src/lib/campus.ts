// Which campus building is the user at? The device location is compared with
// the building footprints from data/campus.json (served in GET /api/building).
// The coordinates never leave the browser. They only suggest the building:
// the floor and the exact position always come from a room number the user
// typed or photographed, and the user confirms it.

import type { CampusBuilding } from "../types";

export interface Fix {
  lat: number;
  lng: number;
  accuracy: number; // meters, as reported by the browser
}

export interface BuildingGuess {
  kind: "inside" | "near" | "unsure" | "far";
  building: CampusBuilding; // the closest building
  other: CampusBuilding | null; // the runner-up, when the fix cannot tell the two apart
  distance: number; // meters from the closest building's footprint (0 = inside)
  accuracy: number;
}

const EARTH_RADIUS_M = 6_371_008.8;
const FAR_M = 400; // farther than this (plus the accuracy) from every building: not on campus
const MIN_GAP_M = 40; // two buildings closer together than this (or the accuracy): ask

type XY = [number, number];

/** Meters east and north of the fix (equirectangular: exact enough at campus scale). */
function toLocal(fix: Fix, [lat, lng]: [number, number]): XY {
  const rad = Math.PI / 180;
  return [(lng - fix.lng) * rad * EARTH_RADIUS_M * Math.cos(fix.lat * rad), (lat - fix.lat) * rad * EARTH_RADIUS_M];
}

/** Is the origin (the fix) inside the polygon? Ray casting. */
function containsOrigin(polygon: XY[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if ((yi > 0) !== (yj > 0) && 0 < ((xj - xi) * -yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Distance from the origin to the segment a-b. */
function distanceToSegment([ax, ay]: XY, [bx, by]: XY): number {
  const dx = bx - ax;
  const dy = by - ay;
  const length2 = dx * dx + dy * dy;
  const t = length2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / length2)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy);
}

/** Meters from the fix to the building's footprint; 0 when the fix is inside it. */
export function distanceToBuilding(building: CampusBuilding, fix: Fix): number {
  if (building.outline.length >= 3) {
    const polygon = building.outline.map((point) => toLocal(fix, point));
    if (containsOrigin(polygon)) return 0;
    return Math.min(...polygon.map((point, i) => distanceToSegment(point, polygon[(i + 1) % polygon.length])));
  }
  const [x, y] = toLocal(fix, building.center);
  return Math.max(0, Math.hypot(x, y) - building.radius_m);
}

export function guessBuilding(buildings: CampusBuilding[], fix: Fix): BuildingGuess | null {
  const ranked = buildings
    .map((building) => ({ building, distance: distanceToBuilding(building, fix) }))
    .sort((a, b) => a.distance - b.distance);
  const [best, second] = ranked;
  if (!best) return null;
  const accuracy = Math.max(0, fix.accuracy);
  const guess = { building: best.building, other: null, distance: best.distance, accuracy };
  if (best.distance > FAR_M + accuracy) return { ...guess, kind: "far" };
  if (second && second.distance - best.distance < Math.max(accuracy, MIN_GAP_M)) {
    return { ...guess, kind: "unsure", other: second.building };
  }
  return { ...guess, kind: best.distance === 0 ? "inside" : "near" };
}

/** The device position, with errors worded for the user. */
export function getPosition(timeout = 12_000): Promise<Fix> {
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext || !navigator.geolocation) {
      reject(new Error("Location needs a secure page (HTTPS or localhost) in a browser that supports it."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy }),
      ({ code }) =>
        reject(
          new Error(
            code === 1
              ? "Location permission is blocked. Allow it in your browser settings."
              : code === 3
                ? "Finding your location took too long."
                : "Your device could not find its location.",
          ),
        ),
      { enableHighAccuracy: true, timeout, maximumAge: 30_000 },
    );
  });
}

export function formatDistance(meters: number): string {
  return meters < 1000 ? `${Math.max(10, Math.round(meters / 10) * 10)} m` : `${(meters / 1000).toFixed(1)} km`;
}
