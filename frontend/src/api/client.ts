import type {
  AgentRequest,
  AgentResponse,
  Building,
  Health,
  LocateResult,
  Room,
  RoomCheck,
  RoomMatch,
  RoutePlan,
  RouteRequest,
  ScheduleImport,
  SyllabusImport,
} from "../types";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const detail = body?.detail;
    const message =
      typeof detail === "string"
        ? detail
        : Array.isArray(detail)
          ? detail.map((d: { msg?: string }) => d.msg ?? "invalid input").join("; ")
          : `Request failed (${res.status})`;
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

const post = <T>(path: string, body: unknown) =>
  request<T>(path, { method: "POST", body: JSON.stringify(body) });

export const api = {
  health: () => request<Health>("/health"),
  building: () => request<Building>("/building"),
  rooms: () => request<Room[]>("/rooms"),
  // building: prefer that building's rooms (routes stay inside one building).
  // building: the building on the map; floor: the user's floor (its rooms come first).
  searchRooms: (q: string, building?: string | null, floor?: number | null) =>
    request<RoomMatch[]>(
      `/rooms/search?q=${encodeURIComponent(q)}${building ? `&building=${encodeURIComponent(building)}` : ""}${
        floor != null ? `&floor=${floor}` : ""
      }`,
    ),
  route: (body: RouteRequest) => post<RoutePlan>("/route", body),
  // buildingHint: the campus building the user chose; completes a number typed without its letter.
  locate: (text: string, buildingHint: string | null = null) =>
    post<LocateResult>("/locate", { text, building_hint: buildingHint }),
  locateImage: (imageBase64: string, mediaType: string, buildingHint: string | null = null) =>
    post<LocateResult>("/locate/image", { image_base64: imageBase64, media_type: mediaType, building_hint: buildingHint }),
  agent: (body: AgentRequest) => post<AgentResponse>("/agent", body),
  // Class schedule: the server checks rooms and reads photos; it stores nothing.
  checkRooms: (rooms: string[], buildingHint: string | null = null) =>
    post<RoomCheck[]>("/schedule/rooms", { rooms, building_hint: buildingHint }),
  readSchedule: (imageBase64: string, mediaType: string) =>
    post<ScheduleImport>("/schedule/image", { image_base64: imageBase64, media_type: mediaType }),
  // A syllabus photo, or its PDF (mediaType "application/pdf"); offices are checked like class rooms.
  readSyllabus: (dataBase64: string, mediaType: string) =>
    post<SyllabusImport>("/syllabus/image", { image_base64: dataBase64, media_type: mediaType }),
};
