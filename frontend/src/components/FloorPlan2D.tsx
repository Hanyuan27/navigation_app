import type { EdgePair, Floor, MapNode, RoutePlan } from "../types";
import { edgeKey, floorBounds, roomColor } from "../lib/geometry";
import { onActivate, prefersReducedMotion } from "../lib/a11y";

// Flat floor plan drawn from the same floor JSON as the 3D model and the A* graph.
// Tap a room to pick it; tap a corridor segment to mark it closed (or open again).

interface Props {
  floor: Floor;
  nodes: Map<string, MapNode>; // every node in the building (routes cross floors)
  route: RoutePlan | null;
  startNode: string | null;
  selectedRoom: string | null;
  closed: Set<string>; // edge keys the user marked closed
  onRoomClick: (roomId: string) => void;
  onToggleClosure: (pair: EdgePair) => void;
}

const NAME_SIZE = 0.85;
const ID_SIZE = 1.2;

/** Split a label over two lines when it would not fit the room's width. */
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

interface Transfer {
  node: MapNode;
  text: string;
}

export default function FloorPlan2D(props: Props) {
  const { floor, nodes, route, startNode, selectedRoom, closed, onRoomClick, onToggleClosure } = props;
  const b = floorBounds(floor, 2);
  const width = b.maxX - b.minX;
  const height = b.maxY - b.minY;
  const sx = (x: number) => +(x - b.minX).toFixed(3);
  const sy = (y: number) => +(b.maxY - y).toFixed(3);
  const floorNodes = new Map(floor.nodes.map((n) => [n.id, n]));

  // Route pieces on this floor, plus where it leaves for / arrives from another floor.
  const runs: MapNode[][] = [];
  const transfers: Transfer[] = [];
  if (route) {
    let current: MapNode[] = [];
    route.path.forEach((id, i) => {
      const node = nodes.get(id);
      if (!node) return;
      if (node.floor === floor.floor) {
        current.push(node);
        const prev = i > 0 ? nodes.get(route.path[i - 1]) : undefined;
        if (prev && prev.floor !== floor.floor) transfers.push({ node, text: `from floor ${prev.floor}` });
        const next = nodes.get(route.path[i + 1] ?? "");
        if (next && next.floor !== floor.floor)
          transfers.push({ node, text: `${next.floor > floor.floor ? "up" : "down"} to floor ${next.floor}` });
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
  const textLines = (lines: string[], x: number, y: number, size: number, className: string) =>
    lines.map((line, i) => (
      <text key={i} x={x} y={y + i * size * 1.15} fontSize={size} className={className} textAnchor="middle">
        {line}
      </text>
    ));

  return (
    <svg
      className="plan-svg"
      viewBox={`0 0 ${width} ${height}`}
      role="group"
      aria-label={`Floor ${floor.floor} plan`}
    >
      <polygon points={floor.outline.map(([x, y]) => `${sx(x)},${sy(y)}`).join(" ")} className="plan-outline" />

      {floor.areas.map((area) => (
        <g key={area.id} className="plan-area">
          <rect
            x={sx(area.x)}
            y={sy(area.y + area.depth)}
            width={area.width}
            height={area.depth}
            fill={roomColor(area.type)}
          />
          {textLines(
            wrap(area.label, area.width, NAME_SIZE),
            sx(area.x + area.width / 2),
            sy(area.y + area.depth / 2),
            NAME_SIZE,
            "plan-area-label",
          )}
        </g>
      ))}

      {floor.rooms.map((room) => {
        const isGoal = route?.goal_room === room.id;
        const isSelected = selectedRoom === room.id;
        const cx = sx(room.x + room.width / 2);
        const cy = sy(room.y + room.depth / 2);
        const showName = room.name !== room.id && room.name !== "Classroom";
        return (
          <g
            key={room.id}
            className={`plan-room${isGoal ? " goal" : ""}${isSelected ? " selected" : ""}`}
            role="button"
            tabIndex={0}
            aria-label={`${room.id} ${room.name}, floor ${room.floor}`}
            onClick={() => onRoomClick(room.id)}
            onKeyDown={onActivate(() => onRoomClick(room.id))}
          >
            <rect
              x={sx(room.x)}
              y={sy(room.y + room.depth)}
              width={room.width}
              height={room.depth}
              fill={isGoal ? "#fca5a5" : isSelected ? "#fde68a" : roomColor(room.type)}
            />
            <text x={cx} y={cy - (showName ? 0.4 : -0.4)} fontSize={ID_SIZE} className="plan-room-id" textAnchor="middle">
              {room.id}
            </text>
            {showName && textLines(wrap(room.name, room.width, NAME_SIZE), cx, cy + 1.1, NAME_SIZE, "plan-room-name")}
          </g>
        );
      })}

      {floor.edges.map((edge) => {
        const a = floorNodes.get(edge.from);
        const c = floorNodes.get(edge.to);
        if (!a || !c) return null;
        const key = edgeKey(edge.from, edge.to);
        const isClosed = edge.blocked || closed.has(key);
        const mx = sx((a.x + c.x) / 2);
        const my = sy((a.y + c.y) / 2);
        const describe = `Passage ${edge.from} to ${edge.to}, ${isClosed ? "closed" : "open"}`;
        return (
          <g key={key} className={`plan-edge${isClosed ? " closed" : ""}`}>
            <line x1={sx(a.x)} y1={sy(a.y)} x2={sx(c.x)} y2={sy(c.y)} className="plan-edge-line" />
            {isClosed && (
              <text x={mx} y={my + 0.45} fontSize={1.3} textAnchor="middle" className="plan-edge-x">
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
        const points = run.map((n) => `${sx(n.x)},${sy(n.y)}`);
        const length = run.slice(1).reduce((sum, n, j) => sum + Math.hypot(n.x - run[j].x, n.y - run[j].y), 0);
        return (
          <g key={i} className="plan-route">
            <polyline points={points.join(" ")} />
            {animate && run.length > 1 && (
              <circle r={0.55} className="plan-walker">
                <animateMotion dur={`${Math.max(2, length / 5).toFixed(1)}s`} repeatCount="indefinite" path={`M${points.join(" L")}`} />
              </circle>
            )}
          </g>
        );
      })}

      {transfers.map((t, i) => (
        <g key={`t${i}`} className="plan-transfer">
          <circle cx={sx(t.node.x)} cy={sy(t.node.y)} r={0.8} />
          <text x={sx(t.node.x)} y={sy(t.node.y) - 1.4} fontSize={0.9} textAnchor="middle">
            {t.text}
          </text>
        </g>
      ))}

      {start && (
        <g className="plan-marker start">
          <circle cx={sx(start.x)} cy={sy(start.y)} r={0.85} />
          <text x={sx(start.x)} y={sy(start.y) + (start.y > 0 ? -1.2 : 2)} fontSize={0.95} textAnchor="middle">
            You are here
          </text>
        </g>
      )}
      {goal && (
        <g className="plan-marker goal">
          <circle cx={sx(goal.x)} cy={sy(goal.y)} r={0.85} />
          <text x={sx(goal.x)} y={sy(goal.y) + (goal.y > 0 ? -1.2 : 2)} fontSize={0.95} textAnchor="middle">
            Destination
          </text>
        </g>
      )}
    </svg>
  );
}
