import type {
  AgentRequest,
  AgentResponse,
  Building,
  Health,
  LocateResult,
  Room,
  RoomMatch,
  RoutePlan,
  RouteRequest,
  SceneLocateResult,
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
  searchRooms: (q: string) => request<RoomMatch[]>(`/rooms/search?q=${encodeURIComponent(q)}`),
  route: (body: RouteRequest) => post<RoutePlan>("/route", body),
  locate: (text: string, floorHint: number | null = null) =>
    post<LocateResult>("/locate", { text, floor_hint: floorHint }),
  locateImage: (imageBase64: string, mediaType: string, floorHint: number | null = null) =>
    post<LocateResult>("/locate/image", { image_base64: imageBase64, media_type: mediaType, floor_hint: floorHint }),
  locateScene: (imageBase64: string) =>
    post<SceneLocateResult>("/locate/scene", { image_base64: imageBase64, media_type: "image/jpeg" }),
  agent: (body: AgentRequest) => post<AgentResponse>("/agent", body),
};
