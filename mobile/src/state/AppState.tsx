// App state shared by every screen. It follows frontend/src/App.tsx: one
// building map at a time, a location the user confirmed, a destination, and a
// route that always comes from the server's A* planner. Settings, the class
// schedule and the professors' offices are saved on the phone only.

import { useFocusEffect } from "expo-router";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { AppState as AppLifecycle } from "react-native";
import { createApi, defaultApiUrl, errorText, type Api } from "../lib/api";
import { loadJson, saveJson } from "../lib/device";
import { nodeIndex, roomTitle } from "../lib/geometry";
import { officeRoomIndex, validProfessors, type ProfessorEntry } from "../lib/professors";
import { classRoomIndex, validClasses, type ClassEntry } from "../lib/schedule";
import type {
  AgentResponse,
  Building,
  Candidate,
  Health,
  LocateResult,
  MapNode,
  Room,
  RoutePlan,
  TraceEntry,
} from "../lib/types";
import { makeTheme, ThemeContext } from "../theme";

/** How the campus building was chosen. */
export type CampusSource = "location" | "manual" | "room";
/** How the user's position was found: a typed room number, a door-sign photo, or the assistant. */
export type LocationSource = "sign" | "photo" | "agent";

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
  route?: boolean; // the reply came with a route
}

export interface Settings {
  apiUrl: string; // "" = the default address (see defaultApiUrl)
  stepFree: boolean; // start in step-free mode: never stairs or escalators
  readAloud: boolean; // read each direction aloud
  largeText: boolean;
  highContrast: boolean;
}

const DEFAULT_SETTINGS: Settings = { apiUrl: "", stepFree: false, readAloud: false, largeText: false, highContrast: false };
const SETTINGS_KEY = "indoornav.settings.v1";
const CLASSES_KEY = "indoornav.classes.v1";
const PROFESSORS_KEY = "indoornav.professors.v1";

function validSettings(raw: unknown): Settings {
  if (!raw || typeof raw !== "object") return DEFAULT_SETTINGS;
  const s = raw as Record<string, unknown>;
  const flag = (key: keyof Settings) => (typeof s[key] === "boolean" ? (s[key] as boolean) : (DEFAULT_SETTINGS[key] as boolean));
  return {
    apiUrl: typeof s.apiUrl === "string" ? s.apiUrl : "",
    stepFree: flag("stepFree"),
    readAloud: flag("readAloud"),
    largeText: flag("largeText"),
    highContrast: flag("highContrast"),
  };
}

function useAppState() {
  // ----- saved on the phone -----
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [classes, setClasses] = useState<ClassEntry[]>([]);
  const [professors, setProfessors] = useState<ProfessorEntry[]>([]);
  const [accessible, setAccessible] = useState(false); // step-free route mode

  useEffect(() => {
    let cancelled = false;
    Promise.all([loadJson(SETTINGS_KEY), loadJson(CLASSES_KEY), loadJson(PROFESSORS_KEY)]).then(([s, c, p]) => {
      if (cancelled) return;
      const loaded = validSettings(s);
      setSettings(loaded);
      setAccessible(loaded.stepFree);
      setClasses(validClasses(c));
      setProfessors(validProfessors(p));
      setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (ready) void saveJson(SETTINGS_KEY, settings);
  }, [ready, settings]);
  useEffect(() => {
    if (ready) void saveJson(CLASSES_KEY, classes);
  }, [ready, classes]);
  useEffect(() => {
    if (ready) void saveJson(PROFESSORS_KEY, professors);
  }, [ready, professors]);

  // ----- the server and the building data (single source for maps and routing) -----
  const apiBase = settings.apiUrl.trim() || defaultApiUrl();
  const api: Api = useMemo(() => createApi(apiBase), [apiBase]);
  const [building, setBuilding] = useState<Building | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadNonce, setLoadNonce] = useState(0);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    setLoadError(null);
    Promise.all([api.building(), api.health()])
      .then(([b, h]) => {
        if (cancelled) return;
        setBuilding(b);
        setHealth(h);
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(errorText(err));
      });
    return () => {
      cancelled = true;
    };
  }, [api, ready, loadNonce]);

  // Whether OpenAI is on can change while the app is open (the server restarted
  // with or without a key), so it is asked again, never only at start.
  const refreshHealth = useCallback(async (): Promise<Health> => {
    const h = await api.health();
    setHealth(h);
    return h;
  }, [api]);

  useEffect(() => {
    if (!ready) return;
    const sub = AppLifecycle.addEventListener("change", (status) => {
      if (status === "active") refreshHealth().catch(() => {});
    });
    return () => sub.remove();
  }, [ready, refreshHealth]);

  const nodes = useMemo(() => (building ? nodeIndex(building) : new Map<string, MapNode>()), [building]);
  const rooms = useMemo(
    () => new Map<string, Room>((building?.floors ?? []).flatMap((f) => f.rooms.map((r) => [r.id, r] as const))),
    [building],
  );
  const classRooms = useMemo(() => classRoomIndex(classes), [classes]);
  const officeRooms = useMemo(() => officeRoomIndex(professors), [professors]);

  // ----- where you are, where you go -----
  const [campusId, setCampusId] = useState<string | null>(null);
  const [campusSource, setCampusSource] = useState<CampusSource | null>(null);
  const [start, setStart] = useState<StartLocation | null>(null);
  const [pending, setPending] = useState<PendingLocation | null>(null);
  const [goal, setGoal] = useState<string | null>(null);
  const [selectedRoom, setSelectedRoom] = useState<string | null>(null);
  const [mapFloor, setMapFloor] = useState<number | null>(null);
  // A request from another screen to center the map on a room ("Show on map").
  const [mapFocus, setMapFocus] = useState<{ room: string; n: number } | null>(null);

  // ----- the route always comes from the backend A* -----
  const [route, setRoute] = useState<RoutePlan | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [routing, setRouting] = useState(false);
  const [routeNonce, setRouteNonce] = useState(0);

  useEffect(() => {
    if (!start || !goal) {
      setRoute(null);
      setRouteError(null);
      return;
    }
    let cancelled = false;
    setRouting(true);
    api
      .route({ start: start.node, goal, accessible, blocked_edges: [] })
      .then((plan) => {
        if (cancelled) return;
        setRoute(plan);
        setRouteError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setRoute(null);
        setRouteError(errorText(err));
      })
      .finally(() => {
        if (!cancelled) setRouting(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api, start, goal, accessible, routeNonce]);

  const campus = building?.campus ?? null;
  const buildingName = (id: string | null | undefined) =>
    campus?.buildings.find((b) => b.id === id)?.name ?? (id ? `Building ${id}` : "the building");
  const mapIds = [...new Set((building?.floors ?? []).map((f) => f.building))];
  // The map shows one building: the chosen one, else the one you are in, else the first mapped one.
  const shownBuilding =
    [campusId, start?.building].find((id): id is string => !!id && mapIds.includes(id)) ?? mapIds[0] ?? null;

  // Each building is its own map, so picking another one drops what belongs to the old one:
  // your location, the destination (and so the route), the selected room.
  const chooseCampus = (id: string, source: CampusSource) => {
    setCampusId(id);
    setCampusSource(source);
    const elsewhere = (b: string | null | undefined) => !!b && b !== id;
    setStart((s) => (s && elsewhere(s.building) ? null : s));
    setPending((p) =>
      p && elsewhere(p.result.building ?? nodes.get(p.result.candidates[0]?.node ?? "")?.building) ? null : p,
    );
    setGoal((g) => (g && elsewhere(rooms.get(g)?.building ?? nodes.get(g)?.building) ? null : g));
    setSelectedRoom((r) => (r && elsewhere(rooms.get(r)?.building) ? null : r));
  };

  // The letter of a room number decides the building (F1205 -> Fiterman Hall).
  const followRoomBuilding = (id: string | null | undefined) => {
    if (id && id !== campusId) {
      setCampusId(id);
      setCampusSource("room");
    }
  };

  const showPending = (next: PendingLocation | null) => {
    setPending(next);
    followRoomBuilding(next?.result.building);
  };

  const confirmLocation = (c: Candidate, source: LocationSource) => {
    const where = nodes.get(c.node)?.building ?? campusId ?? "";
    const room = c.room ? rooms.get(c.room) : undefined;
    // A room without a number goes by its name, never its map id.
    const label = room ? (room.numbered ? room.id : room.name) : c.label;
    setStart({ node: c.node, label, floor: c.floor, building: where, source });
    setPending(null);
    setMapFloor(c.floor);
    followRoomBuilding(where);
  };

  const clearLocation = () => {
    setStart(null);
    setPending(null);
  };

  /** Set a room as the destination. Returns where to go next: directions, or first find the user. */
  const goToRoom = (roomId: string): "navigate" | "locate" => {
    const room = rooms.get(roomId);
    if (room && !campusId) chooseCampus(room.building, "room");
    setGoal(roomId);
    setSelectedRoom(null);
    return start ? "navigate" : "locate";
  };

  /** Show a room on the map tab. Returns a note instead when it is in the other building. */
  const showRoom = (roomId: string): string | null => {
    const room = rooms.get(roomId);
    if (!room) return "That room is not on the indoor map.";
    if (start && start.building !== room.building) {
      return (
        `${roomTitle(room)} is on floor ${room.floor} of the other building, ${buildingName(room.building)}. ` +
        `The map shows ${buildingName(start.building)}, where you are. To see it, choose ${buildingName(room.building)} on the map.`
      );
    }
    if (campusId !== room.building) chooseCampus(room.building, "room");
    setSelectedRoom(room.id);
    setMapFloor(room.floor);
    setMapFocus({ room: room.id, n: Date.now() });
    return null;
  };

  const setStepFree = (value: boolean) => setAccessible(value);
  const recalculate = () => setRouteNonce((n) => n + 1);

  // ----- assistant -----
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [agentBusy, setAgentBusy] = useState(false);

  const applyAgent = (res: AgentResponse) => {
    if (res.route) {
      const node = nodes.get(res.route.start);
      setStart({
        node: res.route.start,
        label: res.route.start_label,
        floor: node?.floor ?? res.route.floors[0],
        building: node?.building ?? campusId ?? "",
        source: "agent",
      });
      followRoomBuilding(node?.building);
      setGoal(res.route.goal_room ?? res.route.goal);
      setAccessible(res.route.accessible);
      setPending(null);
      return;
    }
    if (res.goal_room) setGoal(res.goal_room);
    if (res.accessible) setAccessible(true);
    if (res.location) showPending({ result: res.location, source: "agent" });
  };

  const sendToAgent = async (text: string) => {
    const history = chat.slice(-10).map((m) => ({ role: m.role, text: m.text }));
    setChat((c) => [...c, { role: "user", text }]);
    setAgentBusy(true);
    try {
      const res = await api.agent({
        message: text,
        history,
        current_location: start?.node ?? null,
        building: campusId,
        accessible,
        blocked_edges: [],
      });
      setChat((c) => [...c, { role: "assistant", text: res.reply, trace: res.trace, notice: res.notice, route: !!res.route }]);
      applyAgent(res);
    } catch (err) {
      setChat((c) => [...c, { role: "assistant", text: errorText(err), error: true }]);
    } finally {
      setAgentBusy(false);
    }
  };

  // ----- settings -----
  const updateSettings = (patch: Partial<Settings>) => {
    setSettings((s) => ({ ...s, ...patch }));
    if (patch.stepFree !== undefined) setAccessible(patch.stepFree);
  };

  /** Use another server address (empty: the default one) and load the map again. */
  const connect = (url: string) => {
    const trimmed = url.trim().replace(/\/+$/, "");
    setSettings((s) => ({ ...s, apiUrl: trimmed === defaultApiUrl() ? "" : trimmed }));
    setLoadNonce((n) => n + 1);
  };

  const theme = useMemo(() => makeTheme(settings.largeText, settings.highContrast), [settings.largeText, settings.highContrast]);

  return {
    ready,
    theme,
    settings,
    updateSettings,
    connect,
    api,
    building,
    health,
    loadError,
    refreshHealth,
    nodes,
    rooms,
    campus,
    buildingName,
    mapIds,
    shownBuilding,
    agentOn: !!health?.agent.available,
    schedulePhoto: health?.schedule_photo ?? health?.agent ?? null,
    syllabusPhoto: health?.syllabus_photo ?? health?.agent ?? null,
    campusId,
    campusSource,
    chooseCampus,
    start,
    pending,
    showPending,
    confirmLocation,
    clearLocation,
    goal,
    setGoal,
    goToRoom,
    accessible,
    setStepFree,
    route,
    routeError,
    routing,
    recalculate,
    selectedRoom,
    setSelectedRoom,
    showRoom,
    mapFloor,
    setMapFloor,
    mapFocus,
    classes,
    setClasses,
    classRooms,
    professors,
    setProfessors,
    officeRooms,
    chat,
    agentBusy,
    sendToAgent,
    clearChat: () => setChat([]),
  };
}

export type AppState = ReturnType<typeof useAppState>;

const AppContext = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const state = useAppState();
  return (
    <AppContext.Provider value={state}>
      <ThemeContext.Provider value={state.theme}>{children}</ThemeContext.Provider>
    </AppContext.Provider>
  );
}

export function useApp(): AppState {
  const state = useContext(AppContext);
  if (!state) throw new Error("useApp needs <AppProvider>");
  return state;
}

/** For screens with OpenAI features: ask the server again whether OpenAI is on each time the screen is shown. */
export function useHealthOnFocus(): void {
  const { refreshHealth } = useApp();
  useFocusEffect(
    useCallback(() => {
      refreshHealth().catch(() => {});
    }, [refreshHealth]),
  );
}
