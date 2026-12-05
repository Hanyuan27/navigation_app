// Pan, pinch-zoom and tap for the map views. The content (a floor plan or the
// stacked view) is drawn in its own units; this hook keeps the visible window
// (center + zoom), turns drags and pinches into window changes and taps into
// content coordinates. It uses React Native's PanResponder, so it works in
// Expo Go and on the web without extra native modules.

import { useEffect, useRef, useState } from "react";
import { PanResponder, type LayoutChangeEvent } from "react-native";

export interface ContentBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface MapWindow {
  cx: number;
  cy: number;
  zoom: number; // 1 = the whole content fits
}

const MIN_ZOOM = 0.8;
const MAX_ZOOM = 12;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function useMapView(
  box: ContentBox,
  onTap?: (x: number, y: number) => void,
  initial?: { x: number; y: number; zoom: number } | null,
) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<MapWindow>(() =>
    initial
      ? { cx: initial.x, cy: initial.y, zoom: clamp(initial.zoom, MIN_ZOOM, MAX_ZOOM) }
      : { cx: (box.minX + box.maxX) / 2, cy: (box.minY + box.maxY) / 2, zoom: 1 },
  );

  // Latest values for the gesture handlers, which are created once.
  const live = useRef({ size, view, box, onTap });
  useEffect(() => {
    live.current = { ...live.current, box, onTap };
  });

  const baseScale = (w: number, h: number, b: ContentBox) =>
    w > 0 && h > 0 ? Math.min(w / Math.max(b.maxX - b.minX, 1e-6), h / Math.max(b.maxY - b.minY, 1e-6)) : 1;

  const apply = (next: MapWindow) => {
    const b = live.current.box;
    const fixed = {
      zoom: clamp(next.zoom, MIN_ZOOM, MAX_ZOOM),
      cx: clamp(next.cx, b.minX, b.maxX),
      cy: clamp(next.cy, b.minY, b.maxY),
    };
    live.current.view = fixed;
    setView(fixed);
  };

  const gesture = useRef<{
    start: MapWindow;
    dx0: number;
    dy0: number;
    pinch: { d: number; view: MapWindow; ax: number; ay: number } | null;
    moved: boolean;
  } | null>(null);

  const [responder] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        gesture.current = { start: live.current.view, dx0: 0, dy0: 0, pinch: null, moved: false };
      },
      onPanResponderMove: (evt, g) => {
        const st = gesture.current;
        if (!st) return;
        const { w, h } = live.current.size;
        const base = baseScale(w, h, live.current.box);
        const touches = evt.nativeEvent.touches;
        if (touches.length >= 2) {
          const [a, b] = touches;
          const d = Math.max(1, Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY));
          const mx = (a.locationX + b.locationX) / 2;
          const my = (a.locationY + b.locationY) / 2;
          if (!st.pinch) {
            const v = live.current.view;
            const s0 = base * v.zoom;
            st.pinch = { d, view: v, ax: v.cx + (mx - w / 2) / s0, ay: v.cy + (my - h / 2) / s0 };
          }
          const zoom = clamp((st.pinch.view.zoom * d) / st.pinch.d, MIN_ZOOM, MAX_ZOOM);
          const s = base * zoom;
          st.moved = true;
          apply({ zoom, cx: st.pinch.ax - (mx - w / 2) / s, cy: st.pinch.ay - (my - h / 2) / s });
          return;
        }
        if (st.pinch) {
          // One finger lifted: keep panning from here.
          st.pinch = null;
          st.start = live.current.view;
          st.dx0 = g.dx;
          st.dy0 = g.dy;
        }
        const dx = g.dx - st.dx0;
        const dy = g.dy - st.dy0;
        if (!st.moved && Math.abs(dx) + Math.abs(dy) < 8) return;
        st.moved = true;
        const s = base * st.start.zoom;
        apply({ ...st.start, cx: st.start.cx - dx / s, cy: st.start.cy - dy / s });
      },
      onPanResponderRelease: (evt) => {
        const st = gesture.current;
        gesture.current = null;
        const tap = live.current.onTap;
        if (!st || st.moved || !tap) return;
        const { w, h } = live.current.size;
        const v = live.current.view;
        const s = baseScale(w, h, live.current.box) * v.zoom;
        tap((evt.nativeEvent.locationX - w / 2) / s + v.cx, (evt.nativeEvent.locationY - h / 2) / s + v.cy);
      },
      onPanResponderTerminate: () => {
        gesture.current = null;
      },
    }),
  );

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    live.current.size = { w: width, h: height };
    setSize({ w: width, h: height });
  };

  const s = baseScale(size.w, size.h, box) * view.zoom;
  const toScreen = (x: number, y: number): [number, number] => [(x - view.cx) * s + size.w / 2, (y - view.cy) * s + size.h / 2];
  const onScreen = ([x, y]: [number, number], margin = 40) =>
    x > -margin && y > -margin && x < size.w + margin && y < size.h + margin;

  return {
    size,
    ready: size.w > 0 && size.h > 0,
    onLayout,
    panHandlers: responder.panHandlers,
    /** Screen pixels per content unit. */
    scale: s,
    toScreen,
    onScreen,
    /** SVG transform from content units to screen pixels. */
    transform: `matrix(${s} 0 0 ${s} ${size.w / 2 - view.cx * s} ${size.h / 2 - view.cy * s})`,
    zoomBy: (factor: number) => apply({ ...live.current.view, zoom: live.current.view.zoom * factor }),
    fit: () => apply({ cx: (box.minX + box.maxX) / 2, cy: (box.minY + box.maxY) / 2, zoom: 1 }),
    centerOn: (x: number, y: number, zoom?: number) => apply({ cx: x, cy: y, zoom: zoom ?? live.current.view.zoom }),
  };
}
