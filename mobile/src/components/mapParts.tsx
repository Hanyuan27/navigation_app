// Pieces shared by the floor plan and the stacked view: markers, label pills,
// zoom buttons, room colors and path helpers.

import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { Circle, G, Path, Rect, Text as SvgText } from "react-native-svg";
import { CLASS_ROOM_COLOR, GOAL_COLOR, OFFICE_ROOM_COLOR, roomColor, SELECTED_COLOR } from "../lib/geometry";
import type { Point } from "../lib/types";
import { useTheme } from "../theme";
import { IconButton } from "./ui";

export const START_COLOR = "#16a34a";
export const GOAL_PIN_COLOR = "#dc2626";

/** SVG path data for a closed polygon. */
export function pathOf(points: Point[]): string {
  return points.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`).join("") + "Z";
}

export function pointsOf(points: Point[]): string {
  return points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
}

/** Rough label width in pixels (system sans, semibold). */
export const textWidth = (text: string, fontSize: number) => text.length * fontSize * 0.6;

/** Room fill: destination, then the selected room, then your classes, then your professors' offices, then the room type. */
export function fillFor(
  roomId: string,
  type: string,
  goal: string | null | undefined,
  selected: string | null | undefined,
  isClass: boolean,
  isOffice = false,
) {
  if (roomId === goal) return GOAL_COLOR;
  if (roomId === selected) return SELECTED_COLOR;
  if (isClass) return CLASS_ROOM_COLOR;
  if (isOffice) return OFFICE_ROOM_COLOR;
  return roomColor(type);
}

export function StartMarker({ at }: { at: [number, number] }) {
  return (
    <G>
      <Circle cx={at[0]} cy={at[1]} r={13} fill={START_COLOR} opacity={0.2} />
      <Circle cx={at[0]} cy={at[1]} r={7.5} fill={START_COLOR} stroke="#ffffff" strokeWidth={2.5} />
    </G>
  );
}

/** A map pin whose tip is at the point. */
export function GoalMarker({ at }: { at: [number, number] }) {
  const [x, y] = at;
  return (
    <G>
      <Path
        d={`M${x} ${y}c-5-7-10-11.5-10-17a10 10 0 1 1 20 0c0 5.5-5 10-10 17z`}
        fill={GOAL_PIN_COLOR}
        stroke="#ffffff"
        strokeWidth={2}
      />
      <Circle cx={x} cy={y - 17} r={3.8} fill="#ffffff" />
    </G>
  );
}

export function Pill({
  at,
  text,
  bg,
  fg = "#ffffff",
  fontSize = 11,
  dy = 0,
}: {
  at: [number, number];
  text: string;
  bg: string;
  fg?: string;
  fontSize?: number;
  dy?: number;
}) {
  const w = textWidth(text, fontSize) + 12;
  const h = fontSize + 9;
  const x = at[0];
  const y = at[1] + dy;
  return (
    <G>
      <Rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx={h / 2} fill={bg} stroke="#ffffff" strokeWidth={1.5} />
      <SvgText x={x} y={y + fontSize * 0.36} fontSize={fontSize} fontWeight="700" fill={fg} textAnchor="middle">
        {text}
      </SvgText>
    </G>
  );
}

/** A label inside a room (no background). */
export function RoomText({
  at,
  main,
  sub,
  fontSize,
  color,
  subColor,
}: {
  at: [number, number];
  main: string;
  sub?: string | null;
  fontSize: number;
  color: string;
  subColor?: string;
}) {
  const [x, y] = at;
  if (!sub) {
    return (
      <SvgText x={x} y={y + fontSize * 0.36} fontSize={fontSize} fontWeight="700" fill={color} textAnchor="middle">
        {main}
      </SvgText>
    );
  }
  return (
    <G>
      <SvgText x={x} y={y - fontSize * 0.2} fontSize={fontSize} fontWeight="700" fill={color} textAnchor="middle">
        {main}
      </SvgText>
      <SvgText x={x} y={y + fontSize * 0.95} fontSize={fontSize * 0.88} fontWeight="600" fill={subColor ?? color} textAnchor="middle">
        {sub}
      </SvgText>
    </G>
  );
}

/** Zoom buttons over a map, plus any extra buttons (e.g. rotate). */
export function MapControls({
  onZoomIn,
  onZoomOut,
  onFit,
  extra,
}: {
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  extra?: ReactNode;
}) {
  return (
    <View style={{ position: "absolute", right: 10, top: 10, gap: 8 }}>
      <IconButton icon="plus" label="Zoom in" onPress={onZoomIn} size={40} />
      <IconButton icon="minus" label="Zoom out" onPress={onZoomOut} size={40} />
      <IconButton icon="fit" label="Show the whole floor" onPress={onFit} size={40} />
      {extra}
    </View>
  );
}

export function MapLegend({ classes, offices = false, route }: { classes: boolean; offices?: boolean; route: boolean }) {
  const t = useTheme();
  const items: [string, string][] = [];
  if (route) items.push(["You", START_COLOR], ["Destination", GOAL_PIN_COLOR], ["Route", t.c.accent]);
  if (classes) items.push(["My classes", CLASS_ROOM_COLOR]);
  if (offices) items.push(["Professors' offices", OFFICE_ROOM_COLOR]);
  if (!items.length) return null;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }} accessible accessibilityLabel={`Legend: ${items.map((i) => i[0]).join(", ")}`}>
      {items.map(([label, color]) => (
        <View key={label} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: color }} />
          <SmallText>{label}</SmallText>
        </View>
      ))}
    </View>
  );
}

function SmallText({ children }: { children: string }) {
  const t = useTheme();
  return <Text style={{ fontSize: t.fs(13), color: t.c.ink2 }}>{children}</Text>;
}
