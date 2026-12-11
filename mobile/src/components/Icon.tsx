// Stroke icons on a 24x24 grid, ported from frontend/src/components/Icon.tsx.
// Decorative: every control that uses one also has a text label.

import type { ReactNode } from "react";
import type { ColorValue } from "react-native";
import Svg, { Circle, G, Path, Rect } from "react-native-svg";

const PATHS = {
  locate: (
    <>
      <Circle cx="12" cy="12" r="7" />
      <Circle cx="12" cy="12" r="2.5" />
      <Path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
    </>
  ),
  pin: (
    <>
      <Path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" />
      <Circle cx="12" cy="9.5" r="2.5" />
    </>
  ),
  camera: (
    <>
      <Path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
      <Circle cx="12" cy="13.5" r="3.5" />
    </>
  ),
  building: <Path d="M4 21V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v16M15 10h4a1 1 0 0 1 1 1v10M3 21h18M8 8h3M8 12h3M8 16h3" />,
  door: (
    <>
      <Path d="M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17M3 21h18" />
      <Path d="M14.5 12h.01" strokeWidth="3" />
    </>
  ),
  search: (
    <>
      <Circle cx="11" cy="11" r="7" />
      <Path d="m20 20-3.5-3.5" />
    </>
  ),
  flag: <Path d="M5 21V4M5 4h12l-2.5 4L17 12H5" />,
  sparkles: (
    <>
      <Path d="M11 3l1.9 5.1L18 10l-5.1 1.9L11 17l-1.9-5.1L4 10l5.1-1.9z" />
      <Path d="M18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" />
    </>
  ),
  send: <Path d="M21 3 10.5 13.5M21 3l-6.5 18-4-7.5L3 9.5z" />,
  chevron: <Path d="m6 9 6 6 6-6" />,
  forward: <Path d="m9 6 6 6-6 6" />,
  back: <Path d="m15 6-6 6 6 6" />,
  close: <Path d="M6 6l12 12M18 6 6 18" />,
  check: <Path d="m5 12.5 4.5 4.5L19 7" />,
  alert: (
    <>
      <Path d="M10.3 4.2 2.6 17.5A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z" />
      <Path d="M12 9.5v4M12 17h.01" />
    </>
  ),
  info: (
    <>
      <Circle cx="12" cy="12" r="9" />
      <Path d="M12 11v5.5M12 7.5h.01" />
    </>
  ),
  accessible: (
    <>
      <Circle cx="12" cy="4.5" r="1.8" />
      <Path d="M12 8v6h5l2 5" />
      <Path d="M9 10.5a5.5 5.5 0 1 0 7.6 7.2" />
    </>
  ),
  volume: (
    <>
      <Path d="M4 9.5v5h3.5L12 18V6L7.5 9.5z" />
      <Path d="M15.5 9a4.5 4.5 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" />
    </>
  ),
  stop: <Rect x="6.5" y="6.5" width="11" height="11" rx="2" />,
  cube: (
    <>
      <Path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z" />
      <Path d="m4 7.5 8 4.5 8-4.5M12 12v9" />
    </>
  ),
  plan: (
    <>
      <Path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z" />
      <Path d="M9 4v14M15 6v14" />
    </>
  ),
  refresh: (
    <>
      <Path d="M20 11a8 8 0 0 0-14.7-4.4L3 9.5" />
      <Path d="M3 4v5.5h5.5" />
      <Path d="M4 13a8 8 0 0 0 14.7 4.4L21 14.5" />
      <Path d="M21 20v-5.5h-5.5" />
    </>
  ),
  up: <Path d="M12 20V5M6 11l6-6 6 6" />,
  left: (
    <>
      <Path d="M9 5 4 10l5 5" />
      <Path d="M4 10h9a6 6 0 0 1 6 6v4" />
    </>
  ),
  right: (
    <>
      <Path d="m15 5 5 5-5 5" />
      <Path d="M20 10h-9a6 6 0 0 0-6 6v4" />
    </>
  ),
  floors: <Path d="M8 20V4M4 8l4-4 4 4M16 4v16M12 16l4 4 4-4" />,
  layers: (
    <>
      <Path d="m12 3 9 5-9 5-9-5z" />
      <Path d="m3 13 9 5 9-5" />
    </>
  ),
  calendar: (
    <>
      <Rect x="3.5" y="5" width="17" height="15.5" rx="2" />
      <Path d="M3.5 10h17M8 3v4M16 3v4" />
    </>
  ),
  edit: <Path d="M4 20h4L19 9a2.12 2.12 0 0 0-3-3L5 17v3zM14 7l3 3" />,
  plus: <Path d="M12 5v14M5 12h14" />,
  minus: <Path d="M5 12h14" />,
  image: (
    <>
      <Rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <Circle cx="9" cy="10" r="1.8" />
      <Path d="m4 18 5-5 4 4 2.5-2.5L20 18" />
    </>
  ),
  home: <Path d="M3 11.5 12 4l9 7.5M5.5 9.5V20h5v-5.5h3V20h5V9.5" />,
  mail: (
    <>
      <Rect x="3" y="5" width="18" height="14" rx="2" />
      <Path d="m3.5 7 8.5 6 8.5-6" />
    </>
  ),
  user: (
    <>
      <Circle cx="12" cy="8" r="4" />
      <Path d="M4 21a8 8 0 0 1 16 0" />
    </>
  ),
  rotate: (
    <>
      <Path d="M20 12a8 8 0 1 1-2.4-5.7" />
      <Path d="M20 4v5h-5" />
    </>
  ),
  fit: <Path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  clock: (
    <>
      <Circle cx="12" cy="12" r="9" />
      <Path d="M12 7v5l3.5 2" />
    </>
  ),
  trash: <Path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />,
  server: (
    <>
      <Rect x="3.5" y="4" width="17" height="7" rx="1.5" />
      <Rect x="3.5" y="13" width="17" height="7" rx="1.5" />
      <Path d="M7.5 7.5h.01M7.5 16.5h.01" />
    </>
  ),
  shield: <Path d="M12 3 5 6v5.5c0 4.4 3 8 7 9.5 4-1.5 7-5.1 7-9.5V6z" />,
  eye: (
    <>
      <Path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <Circle cx="12" cy="12" r="3" />
    </>
  ),
  text: <Path d="M4 7V5h10v2M9 5v14M7 19h4M14 12v-1.5h6V12M17 10.5V19M15.5 19h3" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

interface Props {
  name: IconName;
  size?: number;
  color: ColorValue;
  strokeWidth?: number;
}

export default function Icon({ name, size = 20, color, strokeWidth = 2 }: Props) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" pointerEvents="none">
      <G fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
        {PATHS[name]}
      </G>
    </Svg>
  );
}
