// UI-only state types (API types live in types.ts).

import type { LocateResult, TraceEntry } from "./types";

/** How the user's position was found: a typed room number, a door-sign photo, or the assistant. */
export type LocationSource = "sign" | "photo" | "agent";

/** How the campus building was chosen. */
export type CampusSource = "location" | "manual" | "room";

/** A starting point the user has confirmed. `node` is a graph node id. */
export interface StartLocation {
  node: string;
  label: string;
  floor: number;
  building: string;
  source: LocationSource;
}

/** A localization result still waiting for the user's confirmation. */
export interface PendingLocation {
  result: LocateResult;
  source: LocationSource;
}

export interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  trace?: TraceEntry[];
  notice?: string | null;
  error?: boolean;
}

export function capitalize(text: string): string {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

/** "11–12" for a run of floors, "2, 5" otherwise. */
export function formatFloors(floors: number[]): string {
  const sorted = [...floors].sort((a, b) => a - b);
  if (sorted.length > 1 && sorted.every((f, i) => i === 0 || f === sorted[i - 1] + 1)) {
    return `${sorted[0]}–${sorted[sorted.length - 1]}`;
  }
  return sorted.join(", ");
}
