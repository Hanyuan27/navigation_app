import { createRef, useEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Html, Line, OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import type { Building, Floor, MapNode, RoutePlan } from "../types";
import {
  FLOOR_GAP_SCALE,
  WALL_HEIGHT,
  WALL_THICKNESS,
  buildWalls,
  buildingBounds,
  makeToScene,
  nodeIndex,
  roomColor,
  type Bounds,
} from "../lib/geometry";
import { prefersReducedMotion } from "../lib/a11y";

// The simplified 3D model is generated from the floor JSON (design doc section 3):
// slabs from the outline, walls extruded from room rectangles, and the A*
// route drawn through the same node coordinates.
//
// drei's <Html> labels must not be torn down while React is rendering (it
// races with React 19). So floors, labels and pins stay mounted and are hidden
// instead, and every label renders into one fixed `portal` layer: without it a
// label re-targets itself once R3F connects its events, right after mount.

type ToScene = ReturnType<typeof makeToScene>;
type Vec3 = [number, number, number];
type Occluders = RefObject<THREE.Object3D>[];
type Portal = RefObject<HTMLElement>;

interface Props {
  building: Building;
  route: RoutePlan | null;
  startNode: string | null;
  visibleFloor: number | "all";
  selectedRoom: string | null;
  onRoomClick: (roomId: string) => void;
  active: boolean; // false while the 2D view is shown: stop rendering
}

const LABEL_Z = [20, 0]; // keep 3D labels below the UI overlays
const LABEL_LIFT = WALL_HEIGHT + 0.9;

export default function BuildingScene(props: Props) {
  const { building, route, startNode, visibleFloor, selectedRoom, onRoomClick, active } = props;
  const bounds = useMemo(() => buildingBounds(building), [building]);
  const toScene = useMemo(() => makeToScene(bounds), [bounds]);
  const nodes = useMemo(() => nodeIndex(building), [building]);
  const labelLayer = useRef<HTMLDivElement>(null);
  const portal = labelLayer as unknown as Portal;
  const slabRefs = useMemo(
    () => new Map(building.floors.map((f) => [f.floor, createRef<THREE.Mesh>()])),
    [building],
  );

  const span = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
  const routeFloors = route ? route.floors : null;
  const routeFloorsKey = routeFloors ? routeFloors.join(",") : "";
  const isVisible = (floor: number) => visibleFloor === "all" || visibleFloor === floor;
  const isDimmed = (floor: number) => routeFloors !== null && visibleFloor === "all" && !routeFloors.includes(floor);

  const focusFloor = building.floors.find((f) => f.floor === visibleFloor);
  const targetY = focusFloor
    ? focusFloor.elevation * FLOOR_GAP_SCALE
    : ((bounds.minZ + bounds.maxZ) / 2) * FLOOR_GAP_SCALE;

  // Opaque slabs hide the labels of the floors underneath them.
  const occluders = useMemo(() => {
    const onRoute = routeFloorsKey ? routeFloorsKey.split(",").map(Number) : null;
    return building.floors
      .filter((f) => visibleFloor === "all" || visibleFloor === f.floor)
      .filter((f) => !(onRoute && visibleFloor === "all" && !onRoute.includes(f.floor)))
      .map((f) => slabRefs.get(f.floor)!) as unknown as Occluders;
  }, [building, slabRefs, visibleFloor, routeFloorsKey]);

  const start = startNode ? nodes.get(startNode) : undefined;
  const goal = route ? nodes.get(route.goal) : undefined;

  return (
    <div className="scene-root">
      <div ref={labelLayer} className="scene-labels" />
    <Canvas frameloop={active ? "always" : "never"} camera={{ fov: 45, near: 0.5, far: span * 12 }} dpr={[1, 2]}>
      <color attach="background" args={["#eef2f7"]} />
      <hemisphereLight args={["#ffffff", "#b8c4d4", 1.1]} />
      <directionalLight position={[span * 0.3, span, span * 0.5]} intensity={1.2} />
      <OrbitControls
        makeDefault
        target={[0, targetY, 0]}
        maxPolarAngle={Math.PI / 2.05}
        minDistance={6}
        maxDistance={span * 3}
      />
      <CameraRig bounds={bounds} targetY={targetY} fitKey={String(visibleFloor)} />

      {building.floors.map((floor) => (
        <FloorModel
          key={`${floor.building}-${floor.floor}`}
          floor={floor}
          toScene={toScene}
          slabRef={slabRefs.get(floor.floor)!}
          occluders={occluders}
          portal={portal}
          hidden={!isVisible(floor.floor)}
          dimmed={isDimmed(floor.floor)}
          goalRoom={route?.goal_room ?? null}
          selectedRoom={selectedRoom}
          onRoomClick={onRoomClick}
          labelScale={span * 0.7}
        />
      ))}

      {route && <RouteLine route={route} nodes={nodes} toScene={toScene} isVisible={isVisible} />}
      <Pin
        node={start && isVisible(start.floor) ? start : null}
        toScene={toScene}
        occluders={occluders}
        portal={portal}
        color="#16a34a"
        label="You are here"
      />
      <Pin
        node={goal && isVisible(goal.floor) ? goal : null}
        toScene={toScene}
        occluders={occluders}
        portal={portal}
        color="#dc2626"
        label={route?.goal_label ?? ""}
      />
    </Canvas>
    </div>
  );
}

/** Frame the whole building for the current canvas size (re-fits when the floor filter changes). */
function CameraRig({ bounds, targetY, fitKey }: { bounds: Bounds; targetY: number; fitKey: string }) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; update: () => void } | null;

  useEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera) || size.width === 0 || size.height === 0) return;
    const width = bounds.maxX - bounds.minX;
    const depth = bounds.maxY - bounds.minY;
    const stack = fitKey === "all" ? (bounds.maxZ - bounds.minZ) * FLOOR_GAP_SCALE : 0;
    const vfov = THREE.MathUtils.degToRad(camera.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * (size.width / size.height));
    const across = width / 2 / Math.tan(hfov / 2);
    const up = ((depth * 0.8 + stack) / 2 + 2) / Math.tan(vfov / 2);
    const distance = Math.max(across, up) * 1.25;
    // Stacked floors: a lower (45 degree) angle shows the floor below; one floor: steeper.
    const dir = (fitKey === "all" ? new THREE.Vector3(0.25, 0.72, 0.68) : new THREE.Vector3(0.25, 0.9, 0.6)).normalize();
    camera.position.set(dir.x * distance, targetY + dir.y * distance, dir.z * distance);
    camera.lookAt(0, targetY, 0);
    if (controls) {
      controls.target.set(0, targetY, 0);
      controls.update();
    }
  }, [camera, controls, size.width, size.height, bounds, targetY, fitKey]);

  return null;
}

interface FloorProps {
  floor: Floor;
  toScene: ToScene;
  slabRef: RefObject<THREE.Mesh | null>;
  occluders: Occluders;
  portal: Portal;
  hidden: boolean;
  dimmed: boolean;
  goalRoom: string | null;
  selectedRoom: string | null;
  onRoomClick: (roomId: string) => void;
  labelScale: number;
}

function FloorModel(props: FloorProps) {
  const { floor, toScene, slabRef, occluders, portal, hidden, dimmed, goalRoom, selectedRoom, onRoomClick, labelScale } =
    props;
  const walls = useMemo(() => buildWalls(floor), [floor]);
  const level = floor.elevation;
  const hideLabels = hidden || dimmed;

  const slab = useMemo(() => {
    const shape = new THREE.Shape(
      floor.outline.map(([x, y]) => {
        const [sx, , sz] = toScene(x, y, 0);
        return new THREE.Vector2(sx, -sz);
      }),
    );
    return new THREE.ExtrudeGeometry(shape, { depth: 0.2, bevelEnabled: false });
  }, [floor, toScene]);

  // Dimmed floors (not on the current route) turn into faint ghosts.
  const material = (color: string, opacity = 0.12) => (
    <meshStandardMaterial color={color} transparent={dimmed} opacity={dimmed ? opacity : 1} depthWrite={!dimmed} />
  );
  const hover = (on: boolean) => (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    document.body.style.cursor = on ? "pointer" : "";
  };
  const label = (position: Vec3, className: string, content: ReactNode) => (
    <Html
      position={position}
      center
      distanceFactor={labelScale}
      zIndexRange={LABEL_Z}
      occlude={occluders}
      portal={portal}
      pointerEvents="none"
    >
      <div className={`${className}${hideLabels ? " scene-hidden" : ""}`}>{content}</div>
    </Html>
  );

  return (
    <group visible={!hidden}>
      <mesh ref={slabRef} geometry={slab} rotation={[-Math.PI / 2, 0, 0]} position={[0, level * FLOOR_GAP_SCALE - 0.2, 0]}>
        {material("#d5dce6", 0.08)}
      </mesh>

      {floor.rooms.map((room) => {
        const [cx, cy, cz] = toScene(room.x + room.width / 2, room.y + room.depth / 2, level, 0.03);
        const color = room.id === goalRoom ? "#fca5a5" : room.id === selectedRoom ? "#fde68a" : roomColor(room.type);
        return (
          <group key={room.id}>
            <mesh
              position={[cx, cy, cz]}
              onClick={(e) => {
                if (hidden) return;
                e.stopPropagation();
                onRoomClick(room.id);
              }}
              onPointerOver={hover(!hidden)}
              onPointerOut={hover(false)}
            >
              <boxGeometry args={[room.width - 0.1, 0.05, room.depth - 0.1]} />
              {material(color)}
            </mesh>
            {label(
              [cx, cy + LABEL_LIFT, cz],
              `scene-label${room.id === goalRoom ? " goal" : ""}`,
              <>
                <strong>{room.id}</strong>
                {room.name !== room.id && room.name !== "Classroom" && <span>{room.name}</span>}
              </>,
            )}
          </group>
        );
      })}

      {floor.areas.map((area) => {
        const [cx, cy, cz] = toScene(area.x + area.width / 2, area.y + area.depth / 2, level, 0.03);
        return (
          <group key={area.id}>
            <mesh position={[cx, cy, cz]}>
              <boxGeometry args={[area.width - 0.1, 0.05, area.depth - 0.1]} />
              {material(roomColor(area.type))}
            </mesh>
            {label([cx, cy + LABEL_LIFT, cz], "scene-label area", area.label)}
          </group>
        );
      })}

      {walls.map((w, i) => {
        const length = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
        const [mx, my, mz] = toScene((w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2, level, WALL_HEIGHT / 2);
        return (
          <mesh key={i} position={[mx, my, mz]} rotation={[0, Math.atan2(w.y2 - w.y1, w.x2 - w.x1), 0]}>
            <boxGeometry args={[length + WALL_THICKNESS, WALL_HEIGHT, WALL_THICKNESS]} />
            {material("#e7ecf3", 0.06)}
          </mesh>
        );
      })}

      {label(
        toScene(Math.min(...floor.outline.map((p) => p[0])) + 5, Math.min(...floor.outline.map((p) => p[1])), level, 0.6),
        "scene-floor-tag",
        `Floor ${floor.floor}`,
      )}
    </group>
  );
}

interface RouteProps {
  route: RoutePlan;
  nodes: Map<string, MapNode>;
  toScene: ToScene;
  isVisible: (floor: number) => boolean;
}

function RouteLine({ route, nodes, toScene, isVisible }: RouteProps) {
  const points = route.path
    .map((id) => nodes.get(id))
    .filter((n): n is MapNode => Boolean(n))
    .map((n) => ({ floor: n.floor, p: toScene(n.x, n.y, n.z, 0.35) }));

  // Runs of consecutive visible points: with one floor shown, only its part is drawn.
  const runs: Vec3[][] = [];
  let current: Vec3[] = [];
  for (const point of points) {
    if (isVisible(point.floor)) current.push(point.p);
    else if (current.length) {
      runs.push(current);
      current = [];
    }
  }
  if (current.length) runs.push(current);
  const drawn = runs.filter((run) => run.length > 1);
  const showWalker = !prefersReducedMotion() && drawn.length === 1 && drawn[0].length === points.length;

  return (
    <group>
      {drawn.map((run, i) => (
        <group key={i}>
          <Line points={run} color="#2563eb" lineWidth={6} />
          {/* faint copy drawn through walls so the route never disappears from view */}
          <Line points={run} color="#2563eb" lineWidth={3} transparent opacity={0.35} depthTest={false} renderOrder={5} />
        </group>
      ))}
      {showWalker && <Walker key={route.path.join(">")} points={drawn[0]} />}
    </group>
  );
}

function Walker({ points }: { points: Vec3[] }) {
  const ref = useRef<THREE.Mesh>(null);
  const progress = useRef(0);
  const lengths = useMemo(
    () => points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1], p[2] - points[i][2])),
    [points],
  );
  const total = lengths.reduce((a, b) => a + b, 0);

  useFrame((_, delta) => {
    if (!ref.current || total === 0) return;
    progress.current = (progress.current + delta * 8) % total;
    let remaining = progress.current;
    for (let i = 0; i < lengths.length; i++) {
      if (remaining <= lengths[i]) {
        const t = lengths[i] === 0 ? 0 : remaining / lengths[i];
        const a = points[i];
        const b = points[i + 1];
        ref.current.position.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
        return;
      }
      remaining -= lengths[i];
    }
  });

  return (
    <mesh ref={ref} position={points[0]} renderOrder={6}>
      <sphereGeometry args={[0.45, 20, 20]} />
      <meshStandardMaterial color="#1d4ed8" emissive="#1d4ed8" emissiveIntensity={0.4} />
    </mesh>
  );
}

interface PinProps {
  node: MapNode | null;
  toScene: ToScene;
  occluders: Occluders;
  portal: Portal;
  color: string;
  label: string;
}

/** Start / destination marker. Always mounted (see the note at the top); hidden without a node. */
function Pin({ node, toScene, occluders, portal, color, label }: PinProps) {
  const position: Vec3 = node ? toScene(node.x, node.y, node.z) : [0, -1000, 0];
  return (
    <group position={position} visible={node !== null}>
      <mesh position={[0, 0.9, 0]}>
        <cylinderGeometry args={[0.08, 0.08, 1.8, 12]} />
        <meshStandardMaterial color={color} />
      </mesh>
      <mesh position={[0, 2, 0]}>
        <sphereGeometry args={[0.5, 24, 24]} />
        <meshStandardMaterial color={color} />
      </mesh>
      <Html position={[0, 3.1, 0]} center zIndexRange={LABEL_Z} occlude={occluders} portal={portal} pointerEvents="none">
        <div className={`scene-pin${node ? "" : " scene-hidden"}`} style={{ background: color }}>
          {label}
        </div>
      </Html>
    </group>
  );
}
