import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "./api/client";
import type { AgentResponse, Building, Candidate, EdgePair, Health, MapNode, RoutePlan } from "./types";
import { capitalize, type ChatMessage, type LocationSource, type PendingLocation, type StartLocation } from "./appTypes";
import { edgeKey, nodeIndex } from "./lib/geometry";
import { useMediaQuery } from "./lib/useMediaQuery";
import AgentChat from "./components/AgentChat";
import DestinationPanel from "./components/DestinationPanel";
import FloorPlan2D from "./components/FloorPlan2D";
import LocationPanel from "./components/LocationPanel";
import RoutePanel from "./components/RoutePanel";

// three.js is large: load the 3D view on demand so the panels appear at once.
const BuildingScene = lazy(() => import("./components/BuildingScene"));
const QrSheet = lazy(() => import("./components/QrSheet"));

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

export default function App() {
  const [building, setBuilding] = useState<Building | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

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
  const [showQr, setShowQr] = useState(false);
  // Wide screens show the route beside the map; narrower ones as step 3 in the sidebar.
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

  // A scanned QR sticker opens /?at=<id>: propose that spot, the user confirms.
  useEffect(() => {
    if (!building) return;
    const at = new URLSearchParams(window.location.search).get("at");
    if (!at) return;
    window.history.replaceState(null, "", window.location.pathname);
    api
      .locate(`${building.qr_prefix}${at}`)
      .then((result) => setPending({ result, source: "qr" }))
      .catch(() => {});
  }, [building]);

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

  const confirmLocation = useCallback((c: Candidate, source: LocationSource) => {
    setStart({ node: c.node, label: c.room ?? c.label, floor: c.floor, source });
    setPending(null);
  }, []);

  const toggleClosure = useCallback((pair: EdgePair) => {
    const key = edgeKey(pair[0], pair[1]);
    setClosures((list) =>
      list.some(([a, b]) => edgeKey(a, b) === key) ? list.filter(([a, b]) => edgeKey(a, b) !== key) : [...list, pair],
    );
  }, []);

  const closeQr = useCallback(() => setShowQr(false), []);

  const handleLost = () => {
    setStart(null);
    setPending(null);
    document.getElementById("where")?.scrollIntoView({ behavior: "smooth", block: "start" });
    window.setTimeout(() => document.getElementById("sign-input")?.focus(), 350);
  };

  // ----- assistant -----
  const applyAgent = (res: AgentResponse) => {
    if (res.route) {
      const node = nodes.get(res.route.start);
      setStart({
        node: res.route.start,
        label: res.route.start_label,
        floor: node?.floor ?? res.route.floors[0],
        source: "agent",
      });
      setGoal(res.route.goal_room ?? res.route.goal);
      setAccessible(res.route.accessible);
      setPending(null);
      return;
    }
    if (res.goal_room) setGoal(res.goal_room);
    if (res.accessible) setAccessible(true);
    if (res.location) setPending({ result: res.location, source: "agent" });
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
        accessible,
        blocked_edges: closures,
      });
      setChat((c) => [...c, { role: "assistant", text: res.reply, mode: res.mode, trace: res.trace, notice: res.notice }]);
      applyAgent(res);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setChat((c) => [...c, { role: "assistant", text: `Sorry, something went wrong: ${message}`, error: true }]);
    } finally {
      setAgentBusy(false);
    }
  };

  // ----- render -----
  if (!building) {
    return (
      <div className="splash">
        <h1>CUNY IndoorNav</h1>
        {loadError ? (
          <div className="notice error" role="alert">
            <p>
              <strong>Can't reach the navigation server.</strong> ({loadError})
            </p>
            <p className="small">
              Start it from <code>backend/</code>: <code>uvicorn app.main:app --reload --port 8000</code>, then reload
              this page.
            </p>
          </div>
        ) : (
          <p className="muted">Loading the building…</p>
        )}
      </div>
    );
  }

  const floors = building.floors.map((f) => f.floor).sort((a, b) => b - a);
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
  const roomCount = rooms.size;

  return (
    <>
      <div className="app">
        <aside className="sidebar">
          <header className="brand">
            <div>
              <h1>CUNY IndoorNav</h1>
              <p className="small muted">Indoor campus navigation · prototype</p>
            </div>
            <div className="status-chips">
              <span className="chip static" title="Loaded from data/floors">
                {building.floors.length} floors · {roomCount} rooms
              </span>
              {health && health.data_errors > 0 && <span className="chip static warn">{health.data_errors} data errors</span>}
            </div>
          </header>

          <AgentChat health={health} messages={chat} busy={agentBusy} onSend={(t) => void sendToAgent(t)} />

          <section className="card" id="where" aria-labelledby="where-title">
            <div className="card-head">
              <h2 id="where-title">
                <span className="step-no">1</span> Where are you?
              </h2>
            </div>
            <LocationPanel
              building={building}
              health={health}
              start={start}
              pending={pending}
              onPending={setPending}
              onConfirm={confirmLocation}
              onShowQr={() => setShowQr(true)}
            />
          </section>

          <section className="card" aria-labelledby="to-title">
            <div className="card-head">
              <h2 id="to-title">
                <span className="step-no">2</span> Where to?
              </h2>
            </div>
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
          </section>

          {!wide && <RoutePanel route={route} error={routeError} loading={routing} onLost={handleLost} variant="card" />}

          <p className="small muted footnote">
            Demo data: building F is a fictional layout, not the real BMCC floor plan. Map, 3D model and routes are all
            generated from <code>data/floors/*.json</code>.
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
                3D
              </button>
              <button type="button" aria-pressed={view === "2d"} onClick={() => setView("2d")}>
                2D plan
              </button>
            </div>
            <div className="segmented" role="group" aria-label="Floors">
              <button type="button" aria-pressed={floorFilter === "all"} onClick={() => setFloorFilter("all")}>
                All floors
              </button>
              {floors.map((f) => (
                <button key={f} type="button" aria-pressed={floorFilter === f} onClick={() => setFloorFilter(f)}>
                  Floor {f}
                </button>
              ))}
            </div>
            <span className="small muted toolbar-hint">
              {view === "2d" ? "Tap a room to pick it · tap a corridor to close it" : "Drag to rotate · scroll to zoom · tap a room"}
            </span>
          </div>

          <div className="stage-body">
            <div className="map">
              {sceneUsed && (
                <div className="scene-wrap" hidden={view !== "3d"}>
                  <SceneBoundary
                    fallback={
                      <div className="map-message">
                        <p>The 3D view could not start on this device (WebGL unavailable).</p>
                        <button type="button" onClick={() => setView("2d")}>
                          Show the 2D plan
                        </button>
                      </div>
                    }
                  >
                    <Suspense fallback={<div className="map-message">Loading 3D view…</div>}>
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
                        Floor {floor.floor}
                        {route?.floors.includes(floor.floor) && <span className="badge">on your route</span>}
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

              {selected && (
                <div className="room-popover card" role="dialog" aria-label={`${selected.id} actions`}>
                  <p>
                    <strong>{selected.id}</strong> {selected.name}
                    <span className="muted small"> · floor {selected.floor}</span>
                  </p>
                  <div className="row">
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => {
                        setStart({ node: selected.entrance, label: selected.id, floor: selected.floor, source: "map" });
                        setPending(null);
                        setSelectedRoom(null);
                      }}
                    >
                      I'm here
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setGoal(selected.id);
                        setSelectedRoom(null);
                      }}
                    >
                      Go here
                    </button>
                    <button type="button" className="link" onClick={() => setSelectedRoom(null)} aria-label="Close">
                      ✕
                    </button>
                  </div>
                </div>
              )}
            </div>

            {wide && <RoutePanel route={route} error={routeError} loading={routing} onLost={handleLost} variant="side" />}
          </div>
        </main>
      </div>

      {showQr && (
        <Suspense fallback={null}>
          <QrSheet building={building} onClose={closeQr} />
        </Suspense>
      )}
    </>
  );
}
