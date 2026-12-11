// The building's floors stacked in an isometric view (the phone's "3D" view),
// drawn from the same floor JSON as the 2D plan and the A* graph. The gap
// between floors grows with the footprint so every floor stays visible. Turn
// it in quarter steps; the route climbs between floors at stairs and elevators.

import { useMemo, type ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Svg, { G, Line, Path, Polyline } from "react-native-svg";
import { boxOf, labelPoint, outlineOf, pointInPolygon, polygonArea, roomColor, roomLabel, runsOnFloor } from "../lib/geometry";
import type { Floor, MapNode, Point, Room, RoutePlan } from "../lib/types";
import { useTheme } from "../theme";
import { fillFor, GoalMarker, MapControls, pathOf, Pill, pointsOf, StartMarker, textWidth } from "./mapParts";
import { useMapView } from "./mapView";

const COS = Math.cos(Math.PI / 6);
const SIN = Math.sin(Math.PI / 6);

function isoGeometry(floors: Floor[], rotation: number) {
  const sorted = [...floors].sort((a, b) => a.floor - b.floor);
  const footprint = sorted.flatMap((f) => (f.outline.length >= 3 ? f.outline : f.rooms.flatMap((r) => outlineOf(r))));
  const b = boxOf(footprint.length ? footprint : [[0, 0]]);
  const bx = (b.minX + b.maxX) / 2;
  const by = (b.minY + b.maxY) / 2;
  const angle = ((((rotation % 4) + 4) % 4) * Math.PI) / 2;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  // Map (x east, y north) -> screen (x right, y down), before lifting by floor.
  const flat = (x: number, y: number): Point => {
    const dx = x - bx;
    const dy = y - by;
    const u = dx * cos - dy * sin;
    const v = -(dx * sin + dy * cos);
    return [(u - v) * COS, (u + v) * SIN];
  };
  const flatBox = boxOf(footprint.length ? footprint.map(([x, y]) => flat(x, y)) : [[0, 0]]);
  const slab = Math.max(flatBox.maxY - flatBox.minY, 1);
  const gap = slab * 0.78;
  const thick = Math.max(0.6, slab * 0.025);
  const lift = new Map(sorted.map((f, i) => [f.floor, i * gap]));
  const project = (x: number, y: number, floor: number): Point => {
    const [X, Y] = flat(x, y);
    return [X, Y - (lift.get(floor) ?? 0)];
  };

  const layers = sorted.map((f) => {
    const top = f.outline.length >= 3 ? f.outline.map(([x, y]) => project(x, y, f.floor)) : null;
    const shapes = (id: string, outline: Point[]) => {
      const pts = outline.map(([x, y]) => project(x, y, f.floor));
      const [lx, ly] = labelPoint(outline);
      return { id, pts, d: pathOf(pts), area: Math.abs(polygonArea(pts)), lp: project(lx, ly, f.floor) };
    };
    const left = top ? top.reduce((m, p) => (p[0] < m[0] ? p : m), top[0]) : null;
    return {
      floor: f,
      top,
      topD: top ? pathOf(top) : null,
      sideD: top ? pathOf(top.map(([X, Y]): Point => [X, Y + thick])) : null,
      rooms: f.rooms.map((room) => ({ room, ...shapes(room.id, outlineOf(room)) })),
      areas: f.areas.map((area) => ({ zone: area, ...shapes(area.id, outlineOf(area)) })),
      labelAt: left,
    };
  });
  const all = layers.flatMap((l) => [...(l.top ?? []), ...l.rooms.flatMap((r) => r.pts)]);
  const box = boxOf(all.length ? all : [[0, 0]], slab * 0.12);
  return { layers, project, box: { ...box, minY: box.minY - slab * 0.1 }, lift };
}

export interface IsometricProps {
  floors: Floor[]; // floors of one building
  nodes: Map<string, MapNode>;
  rotation: number; // quarter turns
  route?: RoutePlan | null;
  start?: string | null;
  goal?: string | null;
  selectedRoom?: string | null;
  classRooms?: Map<string, string[]>;
  officeRooms?: Map<string, string[]>; // room id -> your professors with an office there
  onRoomPress?: (room: Room) => void;
  extraControls?: ReactNode;
  style?: StyleProp<ViewStyle>;
}

export default function Isometric({
  floors,
  nodes,
  rotation,
  route,
  start,
  goal,
  selectedRoom,
  classRooms,
  officeRooms,
  onRoomPress,
  extraControls,
  style,
}: IsometricProps) {
  const t = useTheme();
  const geo = useMemo(() => isoGeometry(floors, rotation), [floors, rotation]);

  const mv = useMapView(geo.box, (x, y) => {
    if (!onRoomPress) return;
    // Top floor first; a tap on a floor's corridor does not reach the floor below.
    for (const layer of [...geo.layers].reverse()) {
      const hit = layer.rooms.filter((r) => pointInPolygon(x, y, r.pts)).sort((a, b) => a.area - b.area)[0];
      if (hit) return onRoomPress(hit.room);
      if (layer.top && pointInPolygon(x, y, layer.top)) return;
    }
  });

  const building = floors[0]?.building ?? "";
  const shown = (n: MapNode | undefined) => (n && n.building === building && geo.lift.has(n.floor) ? n : undefined);
  const at = (n: MapNode) => {
    const [X, Y] = geo.project(n.x, n.y, n.floor);
    return mv.toScreen(X, Y);
  };
  const runsByFloor = new Map(
    geo.layers.map((l) => [l.floor.floor, route ? runsOnFloor(route.path, nodes, building, l.floor.floor) : []]),
  );
  // Vertical legs between two shown floors.
  const climbs: [MapNode, MapNode][] = [];
  if (route) {
    for (let i = 0; i + 1 < route.path.length; i++) {
      const a = shown(nodes.get(route.path[i]));
      const b = shown(nodes.get(route.path[i + 1]));
      if (a && b && a.floor !== b.floor) climbs.push([a, b]);
    }
  }
  const startNode = shown(start ? nodes.get(start) : undefined);
  const goalRoom = goal ? floors.flatMap((f) => f.rooms).find((r) => r.id === goal) : undefined;
  const goalNode = shown(route ? nodes.get(route.goal) : goalRoom ? nodes.get(goalRoom.entrance) : goal ? nodes.get(goal) : undefined);

  const s = mv.scale;
  const fs = Math.min(13, t.fs(11));
  const pills: ReactNode[] = [];
  for (const layer of geo.layers) {
    for (const r of layer.rooms) {
      const courses = classRooms?.get(r.id);
      const profs = officeRooms?.get(r.id);
      const important = courses?.length || profs?.length || r.id === goal || r.id === selectedRoom;
      if (!important) continue;
      const p = mv.toScreen(r.lp[0], r.lp[1]);
      if (!mv.onScreen(p)) continue;
      const main = roomLabel(r.room).main;
      if (courses?.length) {
        pills.push(<Pill key={r.id} at={p} text={`${main} · ${courses[0]}`} bg={t.c.violet} fontSize={fs} />);
      } else if (profs?.length && r.id !== goal) {
        pills.push(<Pill key={r.id} at={p} text={`${main} · ${profs[0]}`} bg={t.c.teal} fontSize={fs} />);
      } else {
        pills.push(<Pill key={r.id} at={p} text={main} bg={r.id === goal ? "#b42318" : t.c.ink2} fontSize={fs} dy={r.id === goal ? -30 : 0} />);
      }
    }
  }

  const floorList = geo.layers.map((l) => l.floor.floor).join(", ");
  const description = `${floors[0]?.building_name ?? "Building"}, floors ${floorList} stacked, seen from above at an angle. Approximate.${
    route ? " The route is drawn in blue." : ""
  }`;

  return (
    <View style={[{ backgroundColor: t.c.mapBg, overflow: "hidden" }, style]} onLayout={mv.onLayout}>
      {mv.ready ? (
        <Svg width={mv.size.w} height={mv.size.h} style={StyleSheet.absoluteFill} pointerEvents="none">
          <G transform={mv.transform}>
            {geo.layers.map((layer) => (
              <G key={layer.floor.floor}>
                {layer.sideD ? <Path d={layer.sideD} fill="#b8c2d3" /> : null}
                {layer.topD ? <Path d={layer.topD} fill={t.c.surface} stroke={t.c.lineStrong} strokeWidth={1.5 / s} /> : null}
                {layer.areas.map((a) => (
                  <Path key={a.id} d={a.d} fill={roomColor(a.zone.type)} stroke="#ffffff" strokeWidth={0.8 / s} />
                ))}
                {layer.rooms.map((r) => {
                  const isClass = !!classRooms?.has(r.id);
                  const isOffice = !!officeRooms?.has(r.id);
                  const ring = (isClass || isOffice) && r.id !== goal;
                  return (
                    <Path
                      key={r.id}
                      d={r.d}
                      fill={fillFor(r.id, r.room.type, goal, selectedRoom, isClass, isOffice)}
                      stroke={ring ? (isClass ? t.c.violet : t.c.teal) : "#ffffff"}
                      strokeWidth={(isClass || isOffice ? 2 : 0.8) / s}
                    />
                  );
                })}
                {(runsByFloor.get(layer.floor.floor) ?? []).map((run, i) => {
                  const points = pointsOf(run.map((n) => geo.project(n.x, n.y, n.floor)));
                  return (
                    <G key={i}>
                      <Polyline points={points} fill="none" stroke="#ffffff" strokeWidth={8 / s} strokeLinecap="round" strokeLinejoin="round" />
                      <Polyline points={points} fill="none" stroke={t.c.accent} strokeWidth={4.5 / s} strokeLinecap="round" strokeLinejoin="round" />
                    </G>
                  );
                })}
              </G>
            ))}
          </G>
          {climbs.map(([a, b], i) => {
            const p = at(a);
            const q = at(b);
            return (
              <G key={`climb-${i}`}>
                <Line x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} stroke="#ffffff" strokeWidth={8} strokeLinecap="round" />
                <Line x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} stroke={t.c.accent} strokeWidth={4.5} strokeDasharray="7 6" strokeLinecap="round" />
              </G>
            );
          })}
          {geo.layers.map((layer) => {
            if (!layer.labelAt) return null;
            const text = `Floor ${layer.floor.floor}`;
            const [x, y] = mv.toScreen(layer.labelAt[0], layer.labelAt[1]);
            const half = (textWidth(text, fs) + 12) / 2;
            return (
              <Pill
                key={`floor-${layer.floor.floor}`}
                at={[Math.max(x, half + 6), y]}
                text={text}
                bg={t.c.brand}
                fontSize={fs}
                dy={-14}
              />
            );
          })}
          {pills}
          {startNode ? <StartMarker at={at(startNode)} /> : null}
          {goalNode ? <GoalMarker at={at(goalNode)} /> : null}
        </Svg>
      ) : null}
      <View
        style={StyleSheet.absoluteFill}
        {...mv.panHandlers}
        accessible
        accessibilityRole="image"
        accessibilityLabel={description}
        accessibilityHint={onRoomPress ? "Drag to move, pinch to zoom, tap a room to select it." : "Drag to move, pinch to zoom."}
      />
      <MapControls onZoomIn={() => mv.zoomBy(1.6)} onZoomOut={() => mv.zoomBy(1 / 1.6)} onFit={mv.fit} extra={extraControls} />
    </View>
  );
}
