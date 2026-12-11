// Colors and type sizes. Same tokens as frontend/src/index.css, so the phone
// and the web app look like one product. Profile can turn on larger text and
// high contrast; the phone's own font size setting applies on top.

import { createContext, useContext } from "react";

const base = {
  ink: "#101828",
  ink2: "#344054",
  muted: "#667085",
  line: "#e4e7ec",
  lineStrong: "#d0d5dd",
  canvas: "#f3f5fa",
  surface: "#ffffff",
  surface2: "#f8fafc",
  mapBg: "#eef2f7",
  onBrand: "#ffffff",

  brand: "#1f3a93",
  brandStrong: "#162b70",
  brandSoft: "#eef2ff",

  accent: "#2563eb", // the route
  green: "#16a34a",
  greenInk: "#067647",
  greenSoft: "#ecfdf3",
  greenLine: "#abefc6",
  red: "#dc2626",
  redInk: "#b42318",
  redSoft: "#fef3f2",
  redLine: "#fecdca",
  amber: "#b54708",
  amberSoft: "#fffaeb",
  amberLine: "#fedf89",
  sky: "#026aa2",
  skySoft: "#f0f9ff",
  skyLine: "#b9e6fe",
  violet: "#6941c6", // your classes
  violetSoft: "#f4f3ff",
  violetLine: "#d9d6fe",
  teal: "#0f766e", // your professors' offices
  tealInk: "#115e59",
  tealSoft: "#f0fdfa",
  tealLine: "#99f6e4",
};

export type Palette = typeof base;

const highContrast: Partial<Palette> = {
  ink: "#000000",
  ink2: "#101828",
  muted: "#344054",
  line: "#98a2b3",
  lineStrong: "#475467",
  canvas: "#ffffff",
  brand: "#162b70",
  accent: "#1d4ed8",
  greenInk: "#054f31",
  redInk: "#912018",
  amber: "#93370d",
  sky: "#065986",
  violet: "#53389e",
  teal: "#115e59",
  tealInk: "#134e4a",
};

export interface Theme {
  c: Palette;
  /** Font size for a base size, with the larger-text setting applied. */
  fs: (size: number) => number;
  largeText: boolean;
  highContrast: boolean;
  radius: number;
}

export function makeTheme(largeText: boolean, contrast: boolean): Theme {
  const scale = largeText ? 1.2 : 1;
  return {
    c: contrast ? { ...base, ...highContrast } : base,
    fs: (size) => Math.round(size * scale * 10) / 10,
    largeText,
    highContrast: contrast,
    radius: 16,
  };
}

export const ThemeContext = createContext<Theme>(makeTheme(false, false));

export const useTheme = () => useContext(ThemeContext);
