import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "./api/client";
import type { AgentResponse, Building, Candidate, EdgePair, Health, MapNode, RoutePlan } from "./types";
import {
  capitalize,
  formatFloors,
  type CampusSource,
  type ChatMessage,
  type LocationSource,
  type PendingLocation,
  type StartLocation,
} from "./appTypes";
import { prefersReducedMotion } from "./lib/a11y";
import { edgeKey, nodeIndex, roomTitle } from "./lib/geometry";
import { loadProfessors, officeRoomIndex, professorName, saveProfessors, slotText, type ProfessorEntry } from "./lib/professors";
import { classRoomIndex, courseName, loadClasses, roomText, saveClasses, type ClassEntry } from "./lib/schedule";
import { useMediaQuery } from "./lib/useMediaQuery";
import AgentChat from "./components/AgentChat";
import BuildingPicker from "./components/BuildingPicker";
import DestinationPanel from "./components/DestinationPanel";
import FloorPlan2D from "./components/FloorPlan2D";
import Icon from "./components/Icon";
import LocationPanel from "./components/LocationPanel";
import ProfessorsPanel from "./components/ProfessorsPanel";
import RoutePanel from "./components/RoutePanel";
import SchedulePanel from "./components/SchedulePanel";

// three.js is large: load the 3D view on demand so the panels appear at once.
const BuildingScene = lazy(() => import("./components/BuildingScene"));

type View = "3d" | "2d";

class SceneBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

const narrowScreen = () => window.matchMedia?.("(max-width: 900px)").matches ?? false;

function Splash({ error }: { error: string | null }) {
  return (
    <div className="splash">
      <span className="brand-mark large" aria-hidden>
        <Icon name="pin" size={28} />
      </span>
      <h1>CUNY IndoorNav</h1>
      {error ? (
        <div className="status-line error" role="alert">
          <Icon name="alert" size={16} />
          <span>
            <strong>Can't reach the navigation server.</strong> ({error}) Start it from <code>backend/</code> with{" "}
            <code>uvicorn app.main:app --reload --port 8000</code>, then reload this page.
          </span>
        </div>
      ) : (
        <p className="status-line">
          <span className="spinner" aria-hidden /> Loading the campus map…
        </p>
      )}
    </div>
  );
}

const elevatorPreview = window.location.hash === "#fiterman-1";

export default function App() {
  const [building, setBuilding] = useState<Building | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Which campus building the user is in: from the device location, a tap, or a room number.
  const [campusId, setCampusId] = useState<string | null>(elevatorPreview ? "F" : null);
  const [campusSource, setCampusSource] = useState<CampusSource | null>(elevatorPreview ? "manual" : null);

  const [start, setStart] = useState<StartLocation | null>(null);
  const [pending, setPending] = useState<PendingLocation | null>(null);
  const [goal, setGoal] = useState<string | null>(null);
  const [accessible, setAccessible] = useState(false);
  const [closures, setClosures] = useState<EdgePair[]>([]);

  const [route, setRoute] = useState<RoutePlan | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [routing, setRouting] = useState(false);

  const [view, setView] = useState<View>(() => (!elevatorPreview && narrowScreen() ? "2d" : "3d"));
  // Once opened, the 3D view stays mounted (paused while hidden): cheaper to
  // switch back, and drei's HTML labels dislike being torn down.
  const [sceneUsed, setSceneUsed] = useState(() => view === "3d");
  const [floorFilter, setFloorFilter] = useState<number | "all">(elevatorPreview ? 1 : "all");
  const [selectedRoom, setSelectedRoom] = useState<string | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [agentBusy, setAgentBusy] = useState(false);
  // The user's classes, each bound to its room, and professors, each bound to their
  // office; both saved in this browser only.
  const [classes, setClasses] = useState<ClassEntry[]>(loadClasses);
  const [professors, setProfessors] = useState<ProfessorEntry[]>(loadProfessors);
  // A floor the schedule or the professors list asked to show (Show on map).
  const [reveal, setReveal] = useState<{ building: string; floor: number } | null>(null);
  // Wide screens show the route beside the map; narrower ones in the side panel.
  const wide = useMediaQuery("(min-width: 1280px)");
  const plansRef = useRef<HTMLDivElement>(null);

  // Scroll the 2D list of floors to one floor's plan.
  const scrollToPlan = useCallback((buildingId: string, floor: number) => {
    const list = plansRef.current;
    const plan = list?.querySelector<HTMLElement>(`[data-plan="${buildingId}-${floor}"]`);
    if (!list || !plan) return;
    const top = list.scrollTop + plan.getBoundingClientRect().top - list.getBoundingClientRect().top - 16;
    list.scrollTo({ top, behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, []);

  // The 2D view lists floors top-down; scroll to the plan of the floor you are on.
  useEffect(() => {
    if (view === "2d" && start) scrollToPlan(start.building, start.floor);
  }, [view, start, floorFilter, campusId, scrollToPlan]);

  // ...or to the floor of a class room or an office the user asked to show.
  useEffect(() => {
    if (view !== "2d" || !reveal) return;
    scrollToPlan(reveal.building, reveal.floor);
    setReveal(null);
  }, [view, reveal, scrollToPlan]);

  useEffect(() => saveClasses(classes), [classes]);
  useEffect(() => saveProfessors(professors), [professors]);
  const classRooms = useMemo(() => classRoomIndex(classes), [classes]);
  const officeRooms = useMemo(() => officeRoomIndex(professors), [professors]);

  // ----- load the building (the single source for 3D, 2D and routing) -----
  useEffect(() => {
    Promise.all([api.building(), api.health()])
      .then(([b, h]) => {
        setBuilding(b);
        setHealth(h);
      })
      .catch((err: Error) => setLoadError(err.message));
  }, []);

  const nodes = useMemo(() => (building ? nodeIndex(building) : new Map<string, MapNode>()), [building]);
  const rooms = useMemo(() => new Map((building?.floors ?? []).flatMap((f) => f.rooms.map((r) => [r.id, r] as const))), [building]);
  const closedSet = useMemo(() => new Set(closures.map(([a, b]) => edgeKey(a, b))), [closures]);

  // ----- the route always comes from the backend A* -----
  useEffect(() => {
    if (!start || !goal) {
      setRoute(null);
      setRouteError(null);
      return;
    }
    let cancelled = false;
    setRouting(true);
    api
      .route({ start: start.node, goal, accessible, blocked_edges: closures })
      .then((plan) => {
        if (cancelled) return;
        setRoute(plan);
        setRouteError(null);
      })
      .catch((err: Error) => {
        if (cancelled) return;
        setRoute(null);
        setRouteError(err.message);
      })
      .finally(() => {
        if (!cancelled) setRouting(false);
      });
    return () => {
      cancelled = true;
    };
  }, [start, goal, accessible, closures]);

  // Step 1. Each building is its own map, so picking another one drops what belongs to
  // the old one: your location, the destination (and so the route), closures, selection.
  const chooseCampus = useCallback(
    (id: string, source: CampusSource) => {
      setCampusId(id);
      setCampusSource(source);
      const elsewhere = (b: string | null | undefined) => !!b && b !== id;
      setStart((s) => (s && elsewhere(s.building) ? null : s));
      setPending((p) =>
        p && elsewhere(p.result.building ?? nodes.get(p.result.candidates[0]?.node ?? "")?.building) ? null : p,
      );
      setGoal((g) => (g && elsewhere(rooms.get(g)?.building ?? nodes.get(g)?.building) ? null : g));
      setSelectedRoom((r) => (r && elsewhere(rooms.get(r)?.building) ? null : r));
      setClosures((list) => list.filter(([a]) => !elsewhere(nodes.get(a)?.building)));
    },
    [nodes, rooms],
  );

  // The letter of a room number decides the building (F1205 -> Fiterman Hall).
  const followRoomBuilding = (buildingId: string | null | undefined) => {
    if (buildingId && buildingId !== campusId) {
      setCampusId(buildingId);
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
    followRoomBuilding(where);
  };

  const toggleClosure = useCallback((pair: EdgePair) => {
    const key = edgeKey(pair[0], pair[1]);
    setClosures((list) =>
      list.some(([a, b]) => edgeKey(a, b) === key) ? list.filter(([a, b]) => edgeKey(a, b) !== key) : [...list, pair],
    );
  }, []);

  const handleLost = () => {
    setStart(null);
    setPending(null);
    document.getElementById("where")?.scrollIntoView({ behavior: "smooth", block: "start" });
    window.setTimeout(() => document.getElementById("room-input")?.focus(), 350);
  };

  // ----- assistant -----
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
        blocked_edges: closures,
      });
      setChat((c) => [...c, { role: "assistant", text: res.reply, trace: res.trace, notice: res.notice }]);
      applyAgent(res);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setChat((c) => [...c, { role: "assistant", text: message, error: true }]);
    } finally {
      setAgentBusy(false);
    }
  };

  // ----- render -----
  if (!building) return <Splash error={loadError} />;

  const campus = building.campus;
  const buildingName = (id: string) => campus.buildings.find((b) => b.id === id)?.name ?? `Building ${id}`;
  const campusBuilding = campus.buildings.find((b) => b.id === campusId) ?? null;
  const mappedBuildings = campus.buildings.filter((b) => b.mapped_floors.length > 0);
  const noIndoorMap = campusBuilding !== null && campusBuilding.mapped_floors.length === 0;

  // The map shows one building: the chosen one, else the one you are in, else the first mapped one.
  const mapIds = [...new Set(building.floors.map((f) => f.building))];
  const shownBuilding =
    [campusId, start?.building].find((id): id is string => !!id && mapIds.includes(id)) ?? mapIds[0] ?? null;
  const buildingFloors = building.floors.filter((f) => f.building === shownBuilding);
  const floors = [...new Set(buildingFloors.map((f) => f.floor))].sort((a, b) => b - a);
  const floorShown: number | "all" = floorFilter !== "all" && floors.includes(floorFilter) ? floorFilter : "all";
  const routeBuilding = route ? (nodes.get(route.start)?.building ?? null) : null;
  const mapNote = mappedBuildings
    .map((b) => `${b.name} floor${b.mapped_floors.length > 1 ? "s" : ""} ${formatFloors(b.mapped_floors)}`)
    .join(" and ");
  const goalRoom = goal ? rooms.get(goal) : undefined;
  const goalNode = goal && !goalRoom ? nodes.get(goal) : undefined;
  const goalLabel = goalRoom
    ? `${roomTitle(goalRoom)} · floor ${goalRoom.floor}`
    : goalNode
      ? `${capitalize(goalNode.label ?? goalNode.type)} · floor ${goalNode.floor}`
      : goal;
  const selected = selectedRoom ? rooms.get(selectedRoom) : undefined;
  const selectedCourses = selected ? classRooms.get(selected.id) : undefined;
  const selectedOffices = selected ? professors.filter((p) => p.room === selected.id) : [];
  const shownFloors = buildingFloors
    .filter((f) => floorShown === "all" || f.floor === floorShown)
    .sort((a, b) => b.floor - a.floor);
  const inShownBuilding = (roomId: string) => rooms.get(roomId)?.building === shownBuilding;
  const classesHere = [...classRooms.keys()].some(inShownBuilding);
  const officesHere = [...officeRooms.keys()].some(inShownBuilding);
  // Step 3 quick picks: the user's classes in the building on the map, each room once per course.
  const classPicks = [
    ...new Map(
      classes
        .filter((c) => c.room && inShownBuilding(c.room))
        .map((c) => {
          const label = `${courseName(c)} · ${roomText(c, rooms)}`;
          return [`${c.room}|${label}`, { room: c.room!, label }] as const;
        }),
    ).values(),
  ];
  // ...and the offices of the user's professors there.
  const officePicks = [
    ...new Map(
      professors
        .filter((p) => p.room && inShownBuilding(p.room))
        .map((p) => {
          const label = `${professorName(p)} · ${roomText(p, rooms)}`;
          return [`${p.room}|${label}`, { room: p.room!, label }] as const;
        }),
    ).values(),
  ];

  // My classes or a professor -> Directions: the room becomes the destination. Without a
  // confirmed location yet, step 2 asks for the nearest room number.
  const goToRoom = (roomId: string) => {
    const room = rooms.get(roomId);
    if (!room) return;
    if (!campusId) chooseCampus(room.building, "room");
    setGoal(roomId);
    setSelectedRoom(null);
    if (!start) {
      document.getElementById("where")?.scrollIntoView({ behavior: "smooth", block: "start" });
      window.setTimeout(() => document.getElementById("room-input")?.focus(), 350);
    }
  };

  // My classes or a professor -> Show on map. The map shows one building; it switches only
  // when that loses nothing (no confirmed location in the other building). Returns a note otherwise.
  const showRoom = (roomId: string): string | null => {
    const room = rooms.get(roomId);
    if (!room) return null;
    if (room.building !== shownBuilding) {
      if (start && start.building !== room.building) {
        return `${roomTitle(room)} is on floor ${room.floor} of the other building, ${buildingName(room.building)}. The map shows ${buildingName(start.building)}, where you are. To see it, choose ${buildingName(room.building)} in step 1.`;
      }
      chooseCampus(room.building, "room");
    }
    setSelectedRoom(roomId);
    if (floorFilter !== "all" && floorFilter !== room.floor) setFloorFilter(room.floor);
    setReveal({ building: room.building, floor: room.floor });
    return null;
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden>
            <Icon name="pin" size={20} />
          </span>
          <span className="brand-text">
            <strong>CUNY IndoorNav</strong>
            <span>{campus.name ? campus.name.split(" (")[0] : "Campus"} · indoor navigation</span>
          </span>
        </div>
        <div className="topbar-status">
          {campusBuilding && (
            <span className="pill">
              <Icon name="building" size={15} />
              {campusBuilding.name}
              {start && start.building === campusBuilding.id && <span className="pill-floor">Floor {start.floor}</span>}
            </span>
          )}
          <span className="pill demo" title={`Indoor maps traced from floor-plan images (${mapNote}). Positions are approximate.`}>
            Traced floor plans
          </span>
          {health && health.data_errors > 0 && <span className="pill warn">{health.data_errors} data errors</span>}
        </div>
      </header>

      <div className="workspace">
        <aside className="panel" aria-label="Plan your route">
          <BuildingPicker campus={campus} selected={campusId} source={campusSource} onSelect={chooseCampus} />
          <LocationPanel
            campus={campus}
            campusId={campusId}
            health={health}
            start={start}
            pending={pending}
            onPending={showPending}
            onConfirm={confirmLocation}
          />
          <DestinationPanel
            key={shownBuilding ?? ""} // another building: drop a search list from the old one
            building={building}
            buildingId={shownBuilding}
            goal={goal}
            goalLabel={goalLabel}
            start={start}
            accessible={accessible}
            closures={closures}
            classPicks={classPicks}
            officePicks={officePicks}
            onGoal={setGoal}
            onAccessible={setAccessible}
            onReopenAll={() => setClosures([])}
          />

          {!wide && <RoutePanel route={route} error={routeError} loading={routing} onLost={handleLost} variant="card" />}

          <SchedulePanel
            campus={campus}
            rooms={rooms}
            health={health}
            startBuilding={start?.building ?? null}
            classes={classes}
            onChange={setClasses}
            onGo={goToRoom}
            onShow={showRoom}
          />

          <ProfessorsPanel
            campus={campus}
            rooms={rooms}
            health={health}
            professors={professors}
            onChange={setProfessors}
            onGo={goToRoom}
            onShow={showRoom}
          />

          <AgentChat health={health} messages={chat} busy={agentBusy} onSend={(t) => void sendToAgent(t)} />

          <p className="footnote">
            Indoor maps: {mapNote}, traced from floor-plan images, so positions are approximate. The map, 3D model and
            routes all come from <code>data/floors/*.json</code>. Building footprint © OpenStreetMap contributors.
          </p>
        </aside>

        <main className="stage">
          <div className="toolbar" role="toolbar" aria-label="Map view">
            <div className="segmented" role="group" aria-label="View">
              <button
                type="button"
                aria-pressed={view === "3d"}
                onClick={() => {
                  setView("3d");
                  setSceneUsed(true);
                }}
              >
                <Icon name="cube" size={16} /> 3D
              </button>
              <button type="button" aria-pressed={view === "2d"} onClick={() => setView("2d")}>
                <Icon name="plan" size={16} /> 2D plan
              </button>
            </div>
            <div className="segmented" role="group" aria-label={`Floors of ${buildingName(shownBuilding ?? "")}`}>
              {floors.length > 1 && (
                <button type="button" aria-pressed={floorShown === "all"} onClick={() => setFloorFilter("all")}>
                  All floors
                </button>
              )}
              {floors.map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={floorShown === f || floors.length === 1}
                  onClick={() => setFloorFilter(f)}
                >
                  Floor {f}
                  {start?.floor === f && start.building === shownBuilding && (
                    <span className="you-dot" title="You are on this floor">
                      <span className="visually-hidden"> (you are here)</span>
                    </span>
                  )}
                </button>
              ))}
            </div>
            <span className="toolbar-hint">
              {view === "2d"
                ? `Tap a room to go there · tap a corridor to close it${shownFloors.length > 1 ? " · Ctrl + scroll to zoom" : ""}`
                : "Drag to rotate · scroll to zoom · tap a room"}
            </span>
          </div>

          <div className="stage-body">
            <div className="map">
              {noIndoorMap && campusBuilding && (
                <div className="map-banner" role="note">
                  <Icon name="info" size={16} />
                  <span>
                    <strong>{campusBuilding.name}</strong> isn't on the indoor map yet. Mapped so far: {mapNote}.
                  </span>
                </div>
              )}

              {view === "3d" && shownBuilding && (
                <div className="map-title">
                  {buildingName(shownBuilding)}
                  {floorShown !== "all" ? ` · Floor ${floorShown}` : floors.length === 1 ? ` · Floor ${floors[0]}` : ""}
                  {shownFloors.length === 1 && shownFloors[0].partial && " · Elevator core only"}
                </div>
              )}

              {sceneUsed && (
                <div className="scene-wrap" hidden={view !== "3d"}>
                  <SceneBoundary
                    fallback={
                      <div className="map-message">
                        <p>The 3D view could not start on this device (WebGL unavailable).</p>
                        <button type="button" className="btn btn-primary" onClick={() => setView("2d")}>
                          Show the 2D plan
                        </button>
                      </div>
                    }
                  >
                    <Suspense
                      fallback={
                        <div className="map-message">
                          <span className="spinner" aria-hidden /> Loading 3D view…
                        </div>
                      }
                    >
                      <BuildingScene
                        building={building}
                        visibleBuilding={shownBuilding}
                        route={route}
                        startNode={start?.node ?? null}
                        visibleFloor={floorShown}
                        selectedRoom={selectedRoom}
                        classRooms={classRooms}
                        officeRooms={officeRooms}
                        onRoomClick={setSelectedRoom}
                        active={view === "3d"}
                      />
                    </Suspense>
                  </SceneBoundary>
                </div>
              )}

              {view === "2d" && (
                <div className="plans" ref={plansRef}>
                  {shownFloors.map((floor) => (
                    <figure
                      key={`${floor.building}-${floor.floor}`}
                      className="plan"
                      data-plan={`${floor.building}-${floor.floor}`}
                    >
                      <figcaption>
                        <span>
                          Floor {floor.floor}{floor.partial && " · Elevator core only"} <span className="muted">· {buildingName(floor.building)}</span>
                        </span>
                        <span className="tags">
                          {start?.floor === floor.floor && start.building === floor.building && (
                            <span className="tag start">You are here</span>
                          )}
                          {routeBuilding === floor.building && route?.floors.includes(floor.floor) && (
                            <span className="tag route">On your route</span>
                          )}
                        </span>
                      </figcaption>
                      <FloorPlan2D
                        floor={floor}
                        nodes={nodes}
                        route={route}
                        startNode={start?.node ?? null}
                        selectedRoom={selectedRoom}
                        classRooms={classRooms}
                        officeRooms={officeRooms}
                        closed={closedSet}
                        onRoomClick={setSelectedRoom}
                        onToggleClosure={toggleClosure}
                        inList={shownFloors.length > 1}
                      />
                    </figure>
                  ))}
                </div>
              )}

              <div className="map-legend" aria-hidden>
                <span>
                  <i className="legend-dot start" /> You
                </span>
                <span>
                  <i className="legend-dot goal" /> Destination
                </span>
                <span>
                  <i className="legend-line" /> Route
                </span>
                {classesHere && (
                  <span>
                    <i className="legend-dot class" /> My classes
                  </span>
                )}
                {officesHere && (
                  <span>
                    <i className="legend-dot office" /> Professors' offices
                  </span>
                )}
              </div>

              {selected && (
                <div className="room-popover" role="dialog" aria-label={`${roomTitle(selected)} actions`}>
                  <div className="popover-head">
                    <span>
                      <strong>{selected.numbered ? selected.id : selected.name}</strong>{" "}
                      {selected.numbered && selected.name !== selected.id ? selected.name : ""}
                    </span>
                    <button type="button" className="btn-close" onClick={() => setSelectedRoom(null)} aria-label="Close">
                      <Icon name="close" size={16} />
                    </button>
                  </div>
                  <p className="popover-meta">
                    Floor {selected.floor} · {buildingName(selected.building)}
                  </p>
                  {selectedCourses && (
                    <p className="popover-class">
                      <Icon name="calendar" size={14} /> Your class: {selectedCourses.join(", ")}
                    </p>
                  )}
                  {selectedOffices.map((p) => (
                    <p key={p.id} className="popover-class popover-office">
                      <Icon name="user" size={14} />
                      <span>
                        Office of {professorName(p)}
                        {p.course && p.name ? ` (${p.course})` : ""}
                        {p.hours.length > 0 && <span className="popover-hours">Office hours: {p.hours.map(slotText).join("; ")}</span>}
                      </span>
                    </p>
                  ))}
                  <button
                    type="button"
                    className="btn btn-primary btn-block"
                    onClick={() => {
                      setGoal(selected.id);
                      setSelectedRoom(null);
                    }}
                  >
                    <Icon name="flag" /> Go here
                  </button>
                </div>
              )}
            </div>

            {wide && <RoutePanel route={route} error={routeError} loading={routing} onLost={handleLost} variant="side" />}
          </div>
        </main>
      </div>
    </div>
  );
}
