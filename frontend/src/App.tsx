import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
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
import { edgeKey, nodeIndex } from "./lib/geometry";
import { useMediaQuery } from "./lib/useMediaQuery";
import AgentChat from "./components/AgentChat";
import BuildingPicker from "./components/BuildingPicker";
import DestinationPanel from "./components/DestinationPanel";
import FloorPlan2D from "./components/FloorPlan2D";
import Icon from "./components/Icon";
import LocationPanel from "./components/LocationPanel";
import RoutePanel from "./components/RoutePanel";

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

export default function App() {
  const [building, setBuilding] = useState<Building | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Which campus building the user is in: from the device location, a tap, or a room number.
  const [campusId, setCampusId] = useState<string | null>(null);
  const [campusSource, setCampusSource] = useState<CampusSource | null>(null);

  const [start, setStart] = useState<StartLocation | null>(null);
  const [pending, setPending] = useState<PendingLocation | null>(null);
  const [goal, setGoal] = useState<string | null>(null);
  const [accessible, setAccessible] = useState(false);
  const [closures, setClosures] = useState<EdgePair[]>([]);

  const [route, setRoute] = useState<RoutePlan | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [routing, setRouting] = useState(false);

  const [view, setView] = useState<View>(() => (narrowScreen() ? "2d" : "3d"));
  // Once opened, the 3D view stays mounted (paused while hidden): cheaper to
  // switch back, and drei's HTML labels dislike being torn down.
  const [sceneUsed, setSceneUsed] = useState(() => view === "3d");
  const [floorFilter, setFloorFilter] = useState<number | "all">("all");
  const [selectedRoom, setSelectedRoom] = useState<string | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [agentBusy, setAgentBusy] = useState(false);
  // Wide screens show the route beside the map; narrower ones in the side panel.
  const wide = useMediaQuery("(min-width: 1280px)");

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

  const chooseCampus = useCallback((id: string, source: CampusSource) => {
    setCampusId(id);
    setCampusSource(source);
  }, []);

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
    setStart({ node: c.node, label: c.room ?? c.label, floor: c.floor, building: where, source });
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

  const floors = [...new Set(building.floors.map((f) => f.floor))].sort((a, b) => b - a);
  const goalRoom = goal ? rooms.get(goal) : undefined;
  const goalNode = goal && !goalRoom ? nodes.get(goal) : undefined;
  const goalLabel = goalRoom
    ? `${goalRoom.id} ${goalRoom.name} · floor ${goalRoom.floor}`
    : goalNode
      ? `${capitalize(goalNode.label ?? goalNode.type)} · floor ${goalNode.floor}`
      : goal;
  const selected = selectedRoom ? rooms.get(selectedRoom) : undefined;
  const shownFloors = building.floors
    .filter((f) => floorFilter === "all" || f.floor === floorFilter)
    .sort((a, b) => b.floor - a.floor);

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
          <span className="pill demo" title="The indoor floor plans are a fictional demo layout, not the real BMCC floors.">
            Demo floor plans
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
            building={building}
            goal={goal}
            goalLabel={goalLabel}
            start={start}
            accessible={accessible}
            closures={closures}
            onGoal={setGoal}
            onAccessible={setAccessible}
            onReopenAll={() => setClosures([])}
          />

          {!wide && <RoutePanel route={route} error={routeError} loading={routing} onLost={handleLost} variant="card" />}

          <AgentChat health={health} messages={chat} busy={agentBusy} onSend={(t) => void sendToAgent(t)} />

          <p className="footnote">
            Demo data: the indoor floors are a fictional layout, not the real BMCC plans. The map, 3D model and routes all
            come from <code>data/floors/*.json</code>. Building footprint © OpenStreetMap contributors.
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
            <div className="segmented" role="group" aria-label="Floors">
              <button type="button" aria-pressed={floorFilter === "all"} onClick={() => setFloorFilter("all")}>
                All floors
              </button>
              {floors.map((f) => (
                <button key={f} type="button" aria-pressed={floorFilter === f} onClick={() => setFloorFilter(f)}>
                  Floor {f}
                  {start?.floor === f && (
                    <span className="you-dot" title="You are on this floor">
                      <span className="visually-hidden"> (you are here)</span>
                    </span>
                  )}
                </button>
              ))}
            </div>
            <span className="toolbar-hint">
              {view === "2d" ? "Tap a room to go there · tap a corridor to close it" : "Drag to rotate · scroll to zoom · tap a room"}
            </span>
          </div>

          <div className="stage-body">
            <div className="map">
              {noIndoorMap && campusBuilding && (
                <div className="map-banner" role="note">
                  <Icon name="info" size={16} />
                  <span>
                    <strong>{campusBuilding.name}</strong> isn't on the indoor map yet. The map shows{" "}
                    {mappedBuildings
                      .map((b) => `${b.name} (floor${b.mapped_floors.length > 1 ? "s" : ""} ${formatFloors(b.mapped_floors)})`)
                      .join(" and ")}
                    , a fictional demo layout.
                  </span>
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
                        route={route}
                        startNode={start?.node ?? null}
                        visibleFloor={floorFilter}
                        selectedRoom={selectedRoom}
                        onRoomClick={setSelectedRoom}
                        active={view === "3d"}
                      />
                    </Suspense>
                  </SceneBoundary>
                </div>
              )}

              {view === "2d" && (
                <div className="plans">
                  {shownFloors.map((floor) => (
                    <figure key={`${floor.building}-${floor.floor}`} className="plan">
                      <figcaption>
                        <span>
                          Floor {floor.floor} <span className="muted">· {buildingName(floor.building)}</span>
                        </span>
                        <span className="tags">
                          {start?.floor === floor.floor && start.building === floor.building && (
                            <span className="tag start">You are here</span>
                          )}
                          {route?.floors.includes(floor.floor) && <span className="tag route">On your route</span>}
                        </span>
                      </figcaption>
                      <div className="plan-scroll">
                        <FloorPlan2D
                          floor={floor}
                          nodes={nodes}
                          route={route}
                          startNode={start?.node ?? null}
                          selectedRoom={selectedRoom}
                          closed={closedSet}
                          onRoomClick={setSelectedRoom}
                          onToggleClosure={toggleClosure}
                        />
                      </div>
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
              </div>

              {selected && (
                <div className="room-popover" role="dialog" aria-label={`${selected.id} actions`}>
                  <div className="popover-head">
                    <span>
                      <strong>{selected.id}</strong> {selected.name}
                    </span>
                    <button type="button" className="btn-close" onClick={() => setSelectedRoom(null)} aria-label="Close">
                      <Icon name="close" size={16} />
                    </button>
                  </div>
                  <p className="popover-meta">
                    Floor {selected.floor} · {buildingName(selected.building)}
                  </p>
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
