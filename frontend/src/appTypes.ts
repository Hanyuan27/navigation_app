// UI-only state types (API types live in types.ts).

import type { LocateResult, SceneLocateResult, TraceEntry } from "./types";

export type LocationSource = "sign" | "photo" | "scene" | "pick" | "map" | "agent";

/** A starting point the user has confirmed. `node` is a graph node id. */
export interface StartLocation {
  node: string;
  label: string;
  floor: number;
  source: LocationSource;
}

/** A localization result still waiting for the user's confirmation. */
export interface PendingLocation {
  result: LocateResult | SceneLocateResult;
  source: LocationSource;
}

export interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  mode?: "openai" | "offline";
  trace?: TraceEntry[];
  notice?: string | null;
  error?: boolean;
}

export function capitalize(text: string): string {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}
