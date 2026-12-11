// One floor as a 2D plan, drawn from the floor JSON (the same coordinates as
// the A* graph). North is up. Drag to pan, pinch or use the buttons to zoom,
// tap a room to select it. Room labels appear once they fit.

import { useMemo, type ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Svg, { G, Path, Polyline, Text as SvgText } from "react-native-svg";
import {
  boxOf,
  floorBox,
  labelPoint,
  outlineOf,
  pointInPolygon,
  polygonArea,
  roomColor,
  roomLabel,
  roomTitle,
  runsOnFloor,
  runWidth,
} from "../lib/geometry";
import type { Floor, MapNode, Point, Room, RoutePlan } from "../lib/types";
import { useTheme } from "../theme";
import { fillFor, GoalMarker, MapControls, pathOf, Pill, pointsOf, RoomText, StartMarker, textWidth } from "./mapParts";
import { useMapView } from "./mapView";

const flip = (points: Point[]): Point[] => points.map(([x, y]) => [x, -y]);

interface Shape {
  id: string;
  outline: Point[];
  d: string;
  area: number;
  lp: Point; // label point (map coordinates)
  run: number; // room for a label at lp, in meters
  height: number;
}

function shapeOf(id: string, outline: Point[]): Shape {
  const lp = labelPoint(outline);
  const b = boxOf(outline);
  return {
    id,
    outline,
    d: pathOf(flip(outline)),
    area: Math.abs(polygonArea(outline)),
    lp,
    run: runWidth(outline, lp[0], lp[1]),
    height: b.maxY - b.minY,
  };
}

function planGeometry(floor: Floor) {
  return {
    outline: floor.outline.length >= 3 ? pathOf(flip(floor.outline)) : null,
    rooms: floor.rooms.map((room) => ({ room, ...shapeOf(room.id, outlineOf(room)) })),
    areas: floor.areas.map((area) => ({ zone: area, ...shapeOf(area.id, outlineOf(area)) })),
  };
}

export interface FloorPlanProps {
  floor: Floor;
  nodes: Map<string, MapNode>;
  route?: RoutePlan | null;
  start?: string | null; // start node id
  goal?: string | null; // destination room id (or node id)
  selectedRoom?: string | null;
  classRooms?: Map<string, string[]>;
  officeRooms?: Map<string, string[]>; // room id -> your professors with an office there
  onRoomPress?: (room: Room) => void;
  /** Center on this room when the plan appears (remount with a new key to move again). */
  focusRoom?: string | null;
  controls?: boolean;
  extraControls?: ReactNode;
  style?: StyleProp<ViewStyle>;
}

export default function FloorPlan({
  floor,
  nodes,
  route,
  start,
  goal,
  selectedRoom,
  classRooms,
  officeRooms,
  onRoomPress,
  focusRoom,
  controls = true,
  extraControls,
  style,
}: FloorPlanProps) {
  const t = useTheme();
  const geo = useMemo(() => planGeometry(floor), [floor]);
  const box = useMemo(() => {
    const b = floorBox(floor, 2);
    return { minX: b.minX, maxX: b.maxX, minY: -b.maxY, maxY: -b.minY };
  }, [floor]);
  const focus = focusRoom ? geo.rooms.find((r) => r.id === focusRoom) : undefined;

  const mv = useMapView(
    box,
    (x, y) => {
      if (!onRoomPress) return;
      const hit = geo.rooms.filter((r) => pointInPolygon(x, -y, r.outline)).sort((a, b) => a.area - b.area)[0];
      if (hit) onRoomPress(hit.room);
    },
    focus ? { x: focus.lp[0], y: -focus.lp[1], zoom: 2.4 } : null,
  );

  const here = (n: MapNode | undefined) => (n && n.building === floor.building && n.floor === floor.floor ? n : undefined);
  const runs = route ? runsOnFloor(route.path, nodes, floor.building, floor.floor) : [];
  // Where the route leaves this floor (stairs, elevator or escalator) and which floor it goes to.
  const changes: { node: MapNode; to: number }[] = [];
  if (route) {
    for (let i = 0; i + 1 < route.path.length; i++) {
      const a = here(nodes.get(route.path[i]));
      const b = nodes.get(route.path[i + 1]);
      if (a && b && b.floor !== a.floor) changes.push({ node: a, to: b.floor });
    }
  }
  const goalRoom = goal ? geo.rooms.find((r) => r.id === goal) : undefined;
  const startNode = here(start ? nodes.get(start) : undefined);
  const goalNode = here(
    route ? nodes.get(route.goal) : goalRoom ? nodes.get(goalRoom.room.entrance) : goal ? nodes.get(goal) : undefined,
  );

  const s = mv.scale;
  const fs = Math.min(13, t.fs(11));
  const labels: ReactNode[] = [];
  const pills: ReactNode[] = [];
  for (const r of geo.rooms) {
    const at = mv.toScreen(r.lp[0], -r.lp[1]);
    if (!mv.onScreen(at)) continue;
    const courses = classRooms?.get(r.id);
    const profs = officeRooms?.get(r.id);
    const { main, sub } = roomLabel(r.room);
    const marks = [...(courses ?? []), ...(profs ?? [])];
    const subText = marks.length ? marks.join(", ") : sub;
    const widthPx = r.run * s;
    const heightPx = r.height * s;
    if (widthPx >= textWidth(main, fs) + 4 && heightPx >= fs * 1.5) {
      const fitsSub = !!subText && heightPx >= fs * 2.9 && widthPx >= textWidth(subText, fs * 0.88) + 4;
      labels.push(
        <RoomText
          key={r.id}
          at={at}
          main={main}
          sub={fitsSub ? subText : null}
          fontSize={fs}
          color={t.c.ink}
          subColor={courses ? "#3b1a7a" : profs ? "#134e4a" : t.c.ink2}
        />,
      );
    } else if (courses?.length) {
      const more = courses.length > 1 ? ` +${courses.length - 1}` : "";
      pills.push(<Pill key={r.id} at={at} text={`${courses[0]}${more}`} bg={t.c.violet} fontSize={fs} />);
    } else if (profs?.length) {
      const more = profs.length > 1 ? ` +${profs.length - 1}` : "";
      pills.push(<Pill key={r.id} at={at} text={`${profs[0]}${more}`} bg={t.c.teal} fontSize={fs} />);
    } else if (r.id === goal || r.id === selectedRoom) {
      pills.push(<Pill key={r.id} at={at} text={main} bg={r.id === goal ? "#b42318" : t.c.ink2} fontSize={fs} />);
    }
  }
  for (const a of geo.areas) {
    if (!a.zone.label) continue;
    const at = mv.toScreen(a.lp[0], -a.lp[1]);
    if (!mv.onScreen(at) || a.run * s < textWidth(a.zone.label, fs * 0.9) + 4 || a.height * s < fs * 1.4) continue;
    labels.push(
      <SvgText key={a.id} x={at[0]} y={at[1] + fs * 0.32} fontSize={fs * 0.9} fontWeight="600" fill={t.c.ink2} textAnchor="middle">
        {a.zone.label}
      </SvgText>,
    );
  }

  const classesHere = geo.rooms.filter((r) => classRooms?.has(r.id));
  const officesHere = geo.rooms.filter((r) => officeRooms?.has(r.id));
  const description = [
    `${floor.building_name}, floor ${floor.floor} plan. Approximate.`,
    runs.length ? "The route is drawn in blue." : "",
    startNode ? "Green dot: you." : "",
    goalNode ? "Red pin: destination." : "",
    classesHere.length ? `Your classes here: ${classesHere.map((r) => roomTitle(r.room)).join(", ")}.` : "",
    officesHere.length
      ? `Your professors' offices here: ${officesHere.map((r) => `${roomTitle(r.room)} (${officeRooms?.get(r.id)?.join(", ")})`).join(", ")}.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <View style={[{ backgroundColor: t.c.mapBg, overflow: "hidden" }, style]} onLayout={mv.onLayout}>
      {mv.ready ? (
        <Svg width={mv.size.w} height={mv.size.h} style={StyleSheet.absoluteFill} pointerEvents="none">
          <G transform={mv.transform}>
            {geo.outline ? <Path d={geo.outline} fill={t.c.surface} stroke={t.c.lineStrong} strokeWidth={2 / s} /> : null}
            {geo.areas.map((a) => (
              <Path key={a.id} d={a.d} fill={roomColor(a.zone.type)} stroke="#ffffff" strokeWidth={1 / s} />
            ))}
            {geo.rooms.map((r) => {
              const isClass = !!classRooms?.has(r.id);
              const isOffice = !!officeRooms?.has(r.id);
              const ring = (isClass || isOffice) && r.id !== goal;
              return (
                <Path
                  key={r.id}
                  d={r.d}
                  fill={fillFor(r.id, r.room.type, goal, selectedRoom, isClass, isOffice)}
                  stroke={ring ? (isClass ? t.c.violet : t.c.teal) : r.id === goal ? "#b42318" : "#ffffff"}
                  strokeWidth={(ring || r.id === goal ? 2.5 : 1.2) / s}
                />
              );
            })}
            {runs.map((run, i) => {
              const points = pointsOf(run.map((n): Point => [n.x, -n.y]));
              return (
                <G key={i}>
                  <Polyline points={points} fill="none" stroke="#ffffff" strokeWidth={9 / s} strokeLinecap="round" strokeLinejoin="round" />
                  <Polyline points={points} fill="none" stroke={t.c.accent} strokeWidth={5 / s} strokeLinecap="round" strokeLinejoin="round" />
                </G>
              );
            })}
          </G>
          {labels}
          {pills}
          {changes.map(({ node, to }) => (
            <Pill
              key={`${node.id}-${to}`}
              at={mv.toScreen(node.x, -node.y)}
              dy={-18}
              text={`${to > floor.floor ? "↑" : "↓"} Floor ${to}`}
              bg={t.c.accent}
              fontSize={fs}
            />
          ))}
          {startNode ? <StartMarker at={mv.toScreen(startNode.x, -startNode.y)} /> : null}
          {goalNode ? <GoalMarker at={mv.toScreen(goalNode.x, -goalNode.y)} /> : null}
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
      {controls ? (
        <MapControls onZoomIn={() => mv.zoomBy(1.6)} onZoomOut={() => mv.zoomBy(1 / 1.6)} onFit={mv.fit} extra={extraControls} />
      ) : null}
    </View>
  );
}
