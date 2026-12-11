import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import type { EdgePair, Floor, MapNode, Point, RoutePlan } from "../types";
import {
  CLASS_ROOM_COLOR,
  DOOR_WIDTH,
  edgeKey,
  floorBounds,
  labelPoint,
  OFFICE_ROOM_COLOR,
  outlineOf,
  passageNamer,
  roomColor,
  roomLabel,
  roomTitle,
  runWidth,
} from "../lib/geometry";
import { onActivate, prefersReducedMotion } from "../lib/a11y";

// Flat floor plan drawn from the same floor JSON as the 3D model and the A* graph.
// Tap a room to pick it; tap a corridor segment to mark it closed (or open again).
// Drag to pan, pinch or scroll to zoom (Ctrl/⌘ + scroll when several plans are listed,
// so a plain scroll moves down the list). It zooms to the route (or to you) by itself.

interface Props {
  floor: Floor;
  nodes: Map<string, MapNode>; // every node in the building (routes cross floors)
  route: RoutePlan | null;
  startNode: string | null;
  selectedRoom: string | null;
  classRooms?: Map<string, string[]>; // rooms on the user's schedule -> their courses (highlighted)
  officeRooms?: Map<string, string[]>; // the user's professors' offices -> their names (highlighted)
  closed: Set<string>; // edge keys the user marked closed
  onRoomClick: (roomId: string) => void;
  onToggleClosure: (pair: EdgePair) => void;
  inList?: boolean; // one of several plans in a scrolling list: plain wheel scrolls, Ctrl/⌘ + wheel zooms
}

/** The part of the plan in view, in plan units (meters, y down). */
interface ViewBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Transfer {
  node: MapNode;
  text: string;
}

interface Block {
  lines: string[];
  size: number;
  className: string;
}

const NAME_SIZE = 0.85; // label sizes in meters, so labels zoom with the plan
const ID_SIZE = 1.2;
const CHAR_W = 0.6; // average glyph width relative to the font size
const MIN_TEXT_PX = 6; // labels smaller than this on screen are left out
const MIN_SPAN = 6; // closest zoom: 6 m across the shorter side
const FOCUS_MIN = 28; // zoomed to a route, the view is at least 28 m across
const FOCUS_PAD = 5;

/** Split a label over two lines when it would not fit the width. */
function wrap(text: string, width: number, size: number): string[] {
  const maxChars = Math.max(4, Math.floor((width - 0.8) / (size * 0.55)));
  if (text.length <= maxChars || !text.includes(" ")) return [text];
  const words = text.split(" ");
  let best = 1;
  let bestDiff = Infinity;
  for (let i = 1; i < words.length; i++) {
    const diff = Math.abs(words.slice(0, i).join(" ").length - words.slice(i).join(" ").length);
    if (diff < bestDiff) {
      best = i;
      bestDiff = diff;
    }
  }
  return [words.slice(0, best).join(" "), words.slice(best).join(" ")];
}

/** The largest font size (at most max) at which the lines fit in width x height. */
function fitSize(lines: string[], width: number, height: number, max: number): number {
  const longest = Math.max(3, ...lines.map((l) => l.length));
  return Math.min(max, (width - 0.4) / (longest * CHAR_W), (height - 0.3) / (lines.length * 1.2));
}

/** Height of the vertical run through (x, y) inside the shape. */
function runHeight(outline: Point[], x: number, y: number): number {
  return runWidth(
    outline.map(([a, b]): Point => [b, a]),
    y,
    x,
  );
}

/** Text blocks stacked and centered on (x, y). */
function Label({ x, y, blocks }: { x: number; y: number; blocks: Block[] }) {
  const gap = 0.2;
  const heights = blocks.map((b) => b.lines.length * b.size * 1.15);
  let top = y - (heights.reduce((sum, h) => sum + h, 0) + gap * Math.max(0, blocks.length - 1)) / 2;
  return (
    <>
      {blocks.map((b, i) => {
        const at = top;
        top += heights[i] + gap;
        return b.lines.map((line, j) => (
          <text
            key={`${i}-${j}`}
            x={x}
            y={at + (j + 0.5) * b.size * 1.15}
            fontSize={b.size}
            className={b.className}
            textAnchor="middle"
            dominantBaseline="central"
          >
            {line}
          </text>
        ));
      })}
    </>
  );
}

export default function FloorPlan2D(props: Props) {
  const {
    floor, nodes, route, startNode, selectedRoom, classRooms, officeRooms, closed, onRoomClick, onToggleClosure, inList = false,
  } = props;
  const b = floorBounds(floor, 2);
  const width = b.maxX - b.minX;
  const height = b.maxY - b.minY;
  const sx = (x: number) => +(x - b.minX).toFixed(3);
  const sy = (y: number) => +(b.maxY - y).toFixed(3);
  const points = (outline: Point[]) => outline.map(([x, y]) => `${sx(x)},${sy(y)}`).join(" ");
  const floorNodes = new Map(floor.nodes.map((n) => [n.id, n]));
  const namePassage = useMemo(() => passageNamer(floor), [floor]);
  const onFloor = (n: MapNode) => n.floor === floor.floor && n.building === floor.building;

  // Route pieces on this floor, plus where it leaves for / arrives from another floor.
  const runs: MapNode[][] = [];
  const transfers: Transfer[] = [];
  if (route) {
    // Where a ride on the stairs (or elevator, escalator) ends: several floors in one go
    // count as one ride, as in the directions ("Take the stairs up to floor 6").
    const rideEnd = (from: number, step: 1 | -1) => {
      const hop = (k: number) => route.segments[step > 0 ? k : k - 1]?.kind;
      const kind = hop(from);
      let k = from;
      while (k + step >= 0 && k + step < route.path.length && hop(k) === kind) k += step;
      return nodes.get(route.path[k]);
    };
    let current: MapNode[] = [];
    route.path.forEach((id, i) => {
      const node = nodes.get(id);
      if (!node) return;
      if (onFloor(node)) {
        current.push(node);
        const prev = i > 0 ? nodes.get(route.path[i - 1]) : undefined;
        const next = nodes.get(route.path[i + 1] ?? "");
        const arrives = prev !== undefined && !onFloor(prev);
        const leaves = next !== undefined && !onFloor(next);
        const to = leaves ? (rideEnd(i, 1) ?? next).floor : floor.floor;
        const onward = `${to > floor.floor ? "up" : "down"} to floor ${to}`;
        // A floor the ride only passes through gets one label, not two on the same spot.
        if (arrives && leaves) transfers.push({ node, text: `keep going ${onward}` });
        else if (arrives) transfers.push({ node, text: `from floor ${(rideEnd(i, -1) ?? prev).floor}` });
        else if (leaves) transfers.push({ node, text: onward });
      } else if (current.length) {
        runs.push(current);
        current = [];
      }
    });
    if (current.length) runs.push(current);
  }
  const animate = !prefersReducedMotion();
  const start = startNode ? floorNodes.get(startNode) : undefined;
  const goal = route ? floorNodes.get(route.goal) : undefined;

  // ----- the view: zoomed to the route (or to you) until the user pans or zooms -----
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setSize((s) => (s.w === r.width && s.h === r.height ? s : { w: r.width, h: r.height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  /** The box grown to the plan's on-screen shape, so the whole box is in view. */
  const fitBox = (v: ViewBox): ViewBox => {
    if (!size.w || !size.h) return v;
    const aspect = size.w / size.h;
    if (v.w / v.h > aspect) {
      const h = v.w / aspect;
      return { x: v.x, y: v.y - (h - v.h) / 2, w: v.w, h };
    }
    const w = v.h * aspect;
    return { x: v.x - (w - v.w) / 2, y: v.y, w, h: v.h };
  };

  const full: ViewBox = { x: 0, y: 0, w: width, h: height };
  // The view to come back to: the route on this floor, you, and the whole destination room.
  const goalRoom = goal && route?.goal_room ? floor.rooms.find((r) => r.id === route.goal_room) : undefined;
  const focusPoints: Point[] = [
    ...[...runs.flat(), ...[start, goal].filter((n): n is MapNode => n !== undefined)].map((n): Point => [n.x, n.y]),
    ...(goalRoom ? outlineOf(goalRoom) : []),
  ].map(([x, y]): Point => [sx(x), sy(y)]);
  let focus = full;
  if (focusPoints.length) {
    const xs = focusPoints.map((p) => p[0]);
    const ys = focusPoints.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const w = Math.max(FOCUS_MIN, x1 - x0 + 2 * FOCUS_PAD);
    const h = Math.max(FOCUS_MIN, y1 - y0 + 2 * FOCUS_PAD);
    if (w < width || h < height) focus = { x: (x0 + x1 - w) / 2, y: (y0 + y1 - h) / 2, w, h };
  }
  // A new route (or a new position) brings the view back to it.
  const focusKey = `${floor.building}-${floor.floor}|${route?.path.join(">") ?? ""}|${start?.id ?? ""}`;
  const [stored, setStored] = useState<{ key: string; view: ViewBox } | null>(null);
  const shown = fitBox(stored?.key === focusKey ? stored.view : focus);
  const unit = size.w ? shown.w / size.w : 0.05; // meters per screen pixel
  const fullFit = fitBox(full);

  const live = useRef(shown); // the view as gestures change it, ahead of React's render
  const setView = (v: ViewBox) => {
    // Keep the middle of the view over the plan.
    const cx = Math.min(Math.max(v.x + v.w / 2, 0), width);
    const cy = Math.min(Math.max(v.y + v.h / 2, 0), height);
    const next = { x: cx - v.w / 2, y: cy - v.h / 2, w: v.w, h: v.h };
    live.current = next;
    setStored({ key: focusKey, view: next });
  };
  const clampWidth = (v: ViewBox, w: number) =>
    Math.min(fullFit.w * 1.2, Math.max(MIN_SPAN * Math.max(1, v.w / v.h), w));

  /** Zoom by factor (> 1 zooms in), keeping the plan point under (clientX, clientY) in place. */
  const zoomAt = (factor: number, clientX?: number, clientY?: number) => {
    const el = svgRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const v = live.current;
    const fx = clientX === undefined ? 0.5 : (clientX - r.left) / r.width;
    const fy = clientY === undefined ? 0.5 : (clientY - r.top) / r.height;
    const w = clampWidth(v, v.w / factor);
    const h = v.h * (w / v.w);
    setView({ x: v.x + fx * (v.w - w), y: v.y + fy * (v.h - h), w, h });
  };

  const zoomRef = useRef(zoomAt);
  const inListRef = useRef(inList);
  useLayoutEffect(() => {
    zoomRef.current = zoomAt;
    inListRef.current = inList;
    live.current = shown;
  });
  // Wheel zoom needs a non-passive listener to keep the page from scrolling.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      // A trackpad pinch arrives as a wheel event with ctrlKey set.
      if (inListRef.current && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomRef.current(Math.exp(-delta * 0.002), e.clientX, e.clientY);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Drag to pan; two fingers pinch to zoom.
  const gesture = useRef({
    pointers: new Map<number, { x: number; y: number }>(),
    origin: null as { view: ViewBox; x: number; y: number; dist: number } | null,
    moved: false,
  });
  const centroid = () => {
    const pts = [...gesture.current.pointers.values()];
    return {
      x: pts.reduce((sum, p) => sum + p.x, 0) / pts.length,
      y: pts.reduce((sum, p) => sum + p.y, 0) / pts.length,
      dist: pts.length > 1 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0,
    };
  };
  const restart = () => {
    const g = gesture.current;
    g.origin = g.pointers.size ? { view: live.current, ...centroid() } : null;
  };
  const onPointerDown = (e: PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const g = gesture.current;
    if (!g.pointers.size) g.moved = false;
    g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    restart();
  };
  const onPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const g = gesture.current;
    if (!g.origin || !g.pointers.has(e.pointerId)) return;
    g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const now = centroid();
    if (!g.moved) {
      if (g.pointers.size < 2 && Math.hypot(now.x - g.origin.x, now.y - g.origin.y) < 5) return;
      g.moved = true;
    }
    const el = e.currentTarget;
    if (!el.hasPointerCapture(e.pointerId)) el.setPointerCapture(e.pointerId);
    const r = el.getBoundingClientRect();
    const v = g.origin.view;
    const k = g.origin.dist > 0 && now.dist > 0 ? now.dist / g.origin.dist : 1;
    const w = clampWidth(v, v.w / k);
    const h = v.h * (w / v.w);
    // The plan point that was under the pointer(s) stays under them.
    const px = v.x + ((g.origin.x - r.left) / r.width) * v.w;
    const py = v.y + ((g.origin.y - r.top) / r.height) * v.h;
    setView({ x: px - ((now.x - r.left) / r.width) * w, y: py - ((now.y - r.top) / r.height) * h, w, h });
  };
  const onPointerEnd = (e: PointerEvent<SVGSVGElement>) => {
    const g = gesture.current;
    if (!g.pointers.delete(e.pointerId)) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    restart();
  };
  // A drag ends in a click on whatever is under the pointer: that is not a choice.
  const onClickCapture = (e: MouseEvent) => {
    if (gesture.current.moved) {
      e.stopPropagation();
      gesture.current.moved = false;
    }
  };

  // Markers keep their size on screen; their label goes above them, or below at the top edge.
  const markerLabelY = (n: MapNode) => (sy(n.y) - shown.y > 26 * unit ? sy(n.y) - 15 * unit : sy(n.y) + 15 * unit);
  const markers = [
    { node: start, kind: "start", text: "You are here" },
    { node: goal, kind: "goal", text: "Destination" },
  ];

  return (
    <div className="plan-view">
      <svg
        ref={svgRef}
        className="plan-svg"
        viewBox={`${shown.x.toFixed(2)} ${shown.y.toFixed(2)} ${shown.w.toFixed(2)} ${shown.h.toFixed(2)}`}
        role="group"
        aria-label={`Floor ${floor.floor} plan`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onClickCapture={onClickCapture}
      >
        <polygon points={points(floor.outline)} className="plan-outline" />

        {floor.areas.map((area) => {
          const outline = outlineOf(area);
          const [lx, ly] = labelPoint(outline);
          const w = runWidth(outline, lx, ly) || area.width;
          const h = runHeight(outline, lx, ly) || area.depth;
          const lines = area.label ? wrap(area.label, w, NAME_SIZE) : [];
          const textSize = lines.length ? fitSize(lines, w, h, NAME_SIZE) : 0;
          return (
            <g key={area.id} className={`plan-area${area.open ? " open" : ""}`}>
              <polygon className="shape" points={points(outline)} fill={roomColor(area.type)} />
              {area.rear_door && area.door && [area.door, area.rear_door].map(([x, y]) => (
                <g key={y} transform={`translate(${sx(x)} ${sy(y)})`} stroke="#263b53" strokeWidth={0.045}>
                  <rect x={-DOOR_WIDTH / 2} y={-0.09} width={DOOR_WIDTH} height={0.18} fill="#e5f3ff" />
                  <path d="M0,-0.09 V0.09" />
                </g>
              ))}
              {lines.length > 0 && textSize / unit >= MIN_TEXT_PX && (
                <Label x={sx(lx)} y={sy(ly)} blocks={[{ lines, size: textSize, className: "plan-area-label" }]} />
              )}
            </g>
          );
        })}

        {floor.rooms.map((room) => {
          const isGoal = route?.goal_room === room.id;
          const isSelected = selectedRoom === room.id;
          const courses = classRooms?.get(room.id);
          const professors = officeRooms?.get(room.id);
          const outline = outlineOf(room);
          const [lx, ly] = labelPoint(outline);
          const w = runWidth(outline, lx, ly) || room.width;
          const h = runHeight(outline, lx, ly) || room.depth;
          // The door number (with the name below it), or the name of a room without a number.
          // A room on the user's schedule shows its course, and a professor's office the
          // professor, instead of the name.
          const { main, sub: name } = roomLabel(room);
          const mine = [...(courses ?? []), ...(professors ?? [])];
          const sub = mine.length ? mine.join(" · ") : name;
          const mainLines = room.numbered ? [main] : wrap(main, w, NAME_SIZE);
          const mainSize = fitSize(mainLines, w, sub ? h * 0.55 : h, room.numbered ? ID_SIZE : 1);
          const subLines = sub ? wrap(sub, w, NAME_SIZE) : [];
          const subSize = sub ? Math.min(mainSize * 0.8, fitSize(subLines, w, h - mainSize * 1.4, NAME_SIZE)) : 0;
          const blocks: Block[] = [];
          if (mainSize / unit >= MIN_TEXT_PX) {
            blocks.push({ lines: mainLines, size: mainSize, className: "plan-room-id" });
            if (sub && subSize / unit >= MIN_TEXT_PX)
              blocks.push({ lines: subLines, size: subSize, className: "plan-room-name" });
          }
          return (
            <g
              key={room.id}
              className={`plan-room${room.open ? " open" : ""}${isGoal ? " goal" : ""}${isSelected ? " selected" : ""}${courses ? " class" : professors ? " office" : ""}`}
              role="button"
              tabIndex={0}
              aria-label={
                `${roomTitle(room)}, floor ${room.floor}` +
                (courses ? `, your class ${courses.join(", ")}` : "") +
                (professors ? `, office of ${professors.join(", ")}` : "")
              }
              onClick={() => onRoomClick(room.id)}
              onKeyDown={onActivate(() => onRoomClick(room.id))}
            >
              <polygon
                className="shape"
                points={points(outline)}
                fill={
                  isGoal
                    ? "#fca5a5"
                    : isSelected
                      ? "#fde68a"
                      : courses
                        ? CLASS_ROOM_COLOR
                        : professors
                          ? OFFICE_ROOM_COLOR
                          : roomColor(room.type)
                }
              />
              <Label x={sx(lx)} y={sy(ly)} blocks={blocks} />
            </g>
          );
        })}

        {floor.edges.map((edge) => {
          const a = floorNodes.get(edge.from);
          const c = floorNodes.get(edge.to);
          if (!a || !c) return null;
          const key = edgeKey(edge.from, edge.to);
          const isClosed = edge.blocked || closed.has(key);
          const describe = `${namePassage(a, c)}, ${isClosed ? "closed" : "open"}`;
          return (
            <g key={key} className={`plan-edge${isClosed ? " closed" : ""}`}>
              <line x1={sx(a.x)} y1={sy(a.y)} x2={sx(c.x)} y2={sy(c.y)} className="plan-edge-line" />
              {isClosed && (
                <text
                  x={sx((a.x + c.x) / 2)}
                  y={sy((a.y + c.y) / 2)}
                  fontSize={16 * unit}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className="plan-edge-x"
                >
                  ×
                </text>
              )}
              {!edge.blocked && (
                <line
                  x1={sx(a.x)}
                  y1={sy(a.y)}
                  x2={sx(c.x)}
                  y2={sy(c.y)}
                  className="plan-edge-hit"
                  style={{ strokeWidth: Math.min(1.4, 14 * unit) }}
                  role="button"
                  tabIndex={0}
                  aria-label={`${describe}. Activate to mark it ${isClosed ? "open" : "closed"}.`}
                  onClick={() => onToggleClosure([edge.from, edge.to])}
                  onKeyDown={onActivate(() => onToggleClosure([edge.from, edge.to]))}
                >
                  <title>{isClosed ? "Closed - tap to reopen" : "Tap to mark this passage closed"}</title>
                </line>
              )}
            </g>
          );
        })}

        {runs.map((run, i) => {
          const pts = run.map((n) => `${sx(n.x)},${sy(n.y)}`);
          const length = run.slice(1).reduce((sum, n, j) => sum + Math.hypot(n.x - run[j].x, n.y - run[j].y), 0);
          return (
            <g key={i} className="plan-route">
              <polyline points={pts.join(" ")} />
              {animate && run.length > 1 && (
                <circle r={5 * unit} className="plan-walker">
                  <animateMotion
                    dur={`${Math.max(2, length / 5).toFixed(1)}s`}
                    repeatCount="indefinite"
                    path={`M${pts.join(" L")}`}
                  />
                </circle>
              )}
            </g>
          );
        })}

        {transfers.map((t, i) => (
          <g key={`t${i}`} className="plan-transfer">
            <circle cx={sx(t.node.x)} cy={sy(t.node.y)} r={7 * unit} />
            <text
              x={sx(t.node.x)}
              y={markerLabelY(t.node)}
              fontSize={11 * unit}
              textAnchor="middle"
              dominantBaseline="central"
              style={{ strokeWidth: 3 * unit }}
            >
              {t.text}
            </text>
          </g>
        ))}

        {markers.map(({ node, kind, text }) =>
          node ? (
            <g key={kind} className={`plan-marker ${kind}`}>
              <circle cx={sx(node.x)} cy={sy(node.y)} r={7 * unit} />
              <text
                x={sx(node.x)}
                y={markerLabelY(node)}
                fontSize={12 * unit}
                textAnchor="middle"
                dominantBaseline="central"
                style={{ strokeWidth: 3 * unit }}
              >
                {text}
              </text>
            </g>
          ) : null,
        )}
      </svg>

      <div className="plan-zoom" role="group" aria-label="Zoom the plan">
        <button type="button" onClick={() => zoomAt(1.6)} aria-label="Zoom in">
          +
        </button>
        <button type="button" onClick={() => zoomAt(1 / 1.6)} aria-label="Zoom out">
          −
        </button>
        <button
          type="button"
          className="fit"
          onClick={() => setStored(null)}
          title={focusPoints.length ? "Back to your route" : "Show the whole floor"}
        >
          Fit
        </button>
      </div>
    </div>
  );
}
