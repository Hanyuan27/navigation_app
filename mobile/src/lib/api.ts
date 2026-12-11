// The IndoorNav backend API (backend/app/main.py). Routes always come from its
// A* planner; the app never computes one.

import Constants from "expo-constants";
import { Platform } from "react-native";
import type {
  AgentRequest,
  AgentResponse,
  Building,
  Health,
  LocateResult,
  RoomCheck,
  RoomMatch,
  RoutePlan,
  RouteRequest,
  ScheduleImport,
  SyllabusImport,
} from "./types";

/**
 * Where the backend runs. EXPO_PUBLIC_API_URL wins; otherwise, in Expo Go, the
 * computer that runs `npx expo start` (the phone reaches it on the same Wi-Fi),
 * port 8000. Start the backend with `--host 0.0.0.0` so the phone can reach it.
 */
export function defaultApiUrl(): string {
  const env = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (env) return env.replace(/\/+$/, "");
  if (Platform.OS === "web" && typeof window !== "undefined") {
    return `${window.location.protocol}//${window.location.hostname}:8000`;
  }
  const host = Constants.expoConfig?.hostUri?.split(":")[0];
  return `http://${host || "localhost"}:8000`;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export function createApi(base: string) {
  const root = base.replace(/\/+$/, "");

  async function request<T>(path: string, init?: RequestInit, timeoutMs = 20_000): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res: Response;
    try {
      res = await fetch(`${root}/api${path}`, {
        ...init,
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
      });
    } catch {
      throw new ApiError(
        controller.signal.aborted
          ? "The server took too long to answer. Try again."
          : `Can't reach the IndoorNav server at ${root}. Is it running, and is this device on the same network?`,
        0,
      );
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { detail?: unknown };
      const detail = body.detail;
      const message =
        typeof detail === "string"
          ? detail
          : Array.isArray(detail)
            ? detail.map((d: { msg?: string }) => d.msg ?? "invalid input").join("; ")
            : `Request failed (${res.status})`;
      throw new ApiError(message, res.status);
    }
    return (await res.json()) as T;
  }

  const post = <T>(path: string, body: unknown, timeoutMs?: number) =>
    request<T>(path, { method: "POST", body: JSON.stringify(body) }, timeoutMs);

  return {
    base: root,
    health: () => request<Health>("/health", undefined, 8_000),
    building: () => request<Building>("/building"),
    // building: the building on the map; floor: the user's floor (its rooms come first).
    searchRooms: (q: string, building?: string | null, floor?: number | null) =>
      request<RoomMatch[]>(
        `/rooms/search?q=${encodeURIComponent(q)}${building ? `&building=${encodeURIComponent(building)}` : ""}${
          floor != null ? `&floor=${floor}` : ""
        }`,
      ),
    route: (body: RouteRequest) => post<RoutePlan>("/route", body),
    locate: (text: string, buildingHint: string | null = null) =>
      post<LocateResult>("/locate", { text, building_hint: buildingHint }),
    locateImage: (imageBase64: string, mediaType: string, buildingHint: string | null = null) =>
      post<LocateResult>(
        "/locate/image",
        { image_base64: imageBase64, media_type: mediaType, building_hint: buildingHint },
        60_000,
      ),
    agent: (body: AgentRequest) => post<AgentResponse>("/agent", body, 60_000),
    // Class schedule: the server checks rooms and reads photos; it stores nothing.
    checkRooms: (rooms: string[], buildingHint: string | null = null) =>
      post<RoomCheck[]>("/schedule/rooms", { rooms, building_hint: buildingHint }),
    readSchedule: (imageBase64: string, mediaType: string) =>
      post<ScheduleImport>("/schedule/image", { image_base64: imageBase64, media_type: mediaType }, 90_000),
    // Syllabus photo -> professors, their offices (checked like class rooms) and office hours.
    readSyllabus: (imageBase64: string, mediaType: string) =>
      post<SyllabusImport>("/syllabus/image", { image_base64: imageBase64, media_type: mediaType }, 120_000),
  };
}

export type Api = ReturnType<typeof createApi>;

export const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));
