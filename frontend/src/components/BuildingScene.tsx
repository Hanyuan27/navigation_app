import { createRef, useEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Html, Line, OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import type { Building, Floor, MapNode, RoutePlan } from "../types";
import {
  CLASS_ROOM_COLOR,
  DOOR_WIDTH,
  OFFICE_ROOM_COLOR,
  WALL_HEIGHT,
  WALL_THICKNESS,
  buildWalls,
  buildingBounds,
  displayElevation,
  floorGapScale,
  isLongBuilding,
  labelPoint,
  makeToScene,
  outlineOf,
  roomLabel,
  roomTitle,
  nodeIndex,
  roomColor,
  type Bounds,
} from "../lib/geometry";
import { prefersReducedMotion } from "../lib/a11y";

// The simplified 3D model is generated from the floor JSON (design doc section 3):
// slabs from the outline, room floors and walls from the room outlines
// (rectangles or polygons), and the A* route drawn through the same node
// coordinates. It shows one building at a time.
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
  visibleBuilding: string | null; // the building on the map (each building is a separate map)
  route: RoutePlan | null;
  startNode: string | null;
  visibleFloor: number | "all";
  selectedRoom: string | null;
  classRooms?: Map<string, string[]>; // rooms on the user's schedule -> their courses (highlighted)
  officeRooms?: Map<string, string[]>; // the user's professors' offices -> their names (highlighted)
  onRoomClick: (roomId: string) => void;
  active: boolean; // false while the 2D view is shown: stop rendering
}

const NO_ROOMS = new Map<string, string[]>();

const LABEL_Z = [20, 0]; // keep 3D labels below the UI overlays
const LABEL_LIFT = WALL_HEIGHT + 0.9;
const floorKey = (f: { building: string; floor: number }) => `${f.building}-${f.floor}`;

export default function BuildingScene(props: Props) {
  const {
    building, visibleBuilding, route, startNode, visibleFloor, selectedRoom,
    classRooms = NO_ROOMS, officeRooms = NO_ROOMS, onRoomClick, active,
  } = props;
  // One building at a time: each building is its own map, with its own coordinates.
  const shownFloors = useMemo(() => {
    const own = building.floors.filter((f) => f.building === visibleBuilding);
    return own.length ? own : building.floors;
  }, [building, visibleBuilding]);
  const shownBuilding = shownFloors[0]?.building ?? null;
  const bounds = useMemo(() => buildingBounds(shownFloors), [shownFloors]);
  const gapScale = useMemo(() => floorGapScale(shownFloors, bounds), [shownFloors, bounds]);
  // Fiterman Hall's floor 4 is nine floors below 13: unmapped floors in between are squeezed out.
  const elevate = useMemo(() => displayElevation(shownFloors), [shownFloors]);
  const focusFloor = shownFloors.find((f) => f.floor === visibleFloor);
  const core = !!focusFloor?.partial;
  const frame = useMemo(() => focusFloor?.partial ? buildingBounds([focusFloor]) : bounds, [focusFloor, bounds]);
  const toScene = useMemo(() => makeToScene(frame, gapScale, elevate), [frame, gapScale, elevate]);
  const nodes = useMemo(() => nodeIndex(building), [building]);
  const labelLayer = useRef<HTMLDivElement>(null);
  const portal = labelLayer as unknown as Portal;
  const slabRefs = useMemo(
    () => new Map(building.floors.map((f) => [floorKey(f), createRef<THREE.Mesh>()])),
    [building],
  );
  // Labels scale with the rooms, not the building, so a long building does not get huge labels.
  const labelScale = useMemo(() => {
    const sizes = shownFloors.flatMap((f) => f.rooms.map((r) => Math.sqrt(r.width * r.depth))).sort((a, b) => a - b);
    return 6 * (sizes.length ? sizes[Math.floor(sizes.length / 2)] : 5);
  }, [shownFloors]);

  const span = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
  const routeBuilding = route ? (nodes.get(route.start)?.building ?? null) : null;
  const routeFloors = route && routeBuilding === shownBuilding ? route.floors : null;
  const routeFloorsKey = routeFloors ? routeFloors.join(",") : "";
  const isVisible = (at: { building: string; floor: number }) =>
    at.building === shownBuilding && (visibleFloor === "all" || visibleFloor === at.floor);
  const isDimmed = (floor: number) => routeFloors !== null && visibleFloor === "all" && !routeFloors.includes(floor);

  const targetY = (focusFloor ? elevate(focusFloor.elevation) : (elevate(bounds.minZ) + elevate(bounds.maxZ)) / 2) * gapScale;
  const stacked = visibleFloor === "all" && shownFloors.length > 1;

  // Opaque slabs hide the labels of the floors underneath them.
  const occluders = useMemo(() => {
    const onRoute = routeFloorsKey ? routeFloorsKey.split(",").map(Number) : null;
    return shownFloors
      .filter((f) => visibleFloor === "all" || visibleFloor === f.floor)
      .filter((f) => !(onRoute && visibleFloor === "all" && !onRoute.includes(f.floor)))
      .map((f) => slabRefs.get(floorKey(f))!) as unknown as Occluders;
  }, [shownFloors, slabRefs, visibleFloor, routeFloorsKey]);

  const start = startNode ? nodes.get(startNode) : undefined;
  const goal = route ? nodes.get(route.goal) : undefined;
  const goalRoom = route?.goal_room ? building.floors.flatMap((f) => f.rooms).find((r) => r.id === route.goal_room) : undefined;
  const goalText = goalRoom ? roomTitle(goalRoom) : route ? route.goal_label.replace(/^the /, "") : "";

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
      <CameraRig
        bounds={frame}
        core={core}
        targetY={targetY}
        stack={stacked ? (elevate(bounds.maxZ) - elevate(bounds.minZ)) * gapScale : 0}
        fitKey={`${shownBuilding}:${visibleFloor}`}
      />
      <LabelDensity layer={labelLayer} factor={labelScale} />

      {building.floors.map((floor) => (
        <FloorModel
          key={`${floor.building}-${floor.floor}`}
          floor={floor}
          toScene={toScene}
          slabRef={slabRefs.get(floorKey(floor))!}
          occluders={occluders}
          portal={portal}
          hidden={!isVisible(floor)}
          dimmed={floor.building === shownBuilding && isDimmed(floor.floor)}
          goalRoom={route?.goal_room ?? null}
          selectedRoom={selectedRoom}
          classRooms={classRooms}
          officeRooms={officeRooms}
          onRoomClick={onRoomClick}
          labelScale={labelScale}
          floorTag={stacked}
        />
      ))}

      {route && <RouteLine route={route} nodes={nodes} toScene={toScene} isVisible={isVisible} />}
      <Pin
        node={start && isVisible(start) ? start : null}
        toScene={toScene}
        occluders={occluders}
        portal={portal}
        color="#16a34a"
        label="You are here"
      />
      <Pin
        node={goal && isVisible(goal) ? goal : null}
        toScene={toScene}
        occluders={occluders}
        portal={portal}
        color="#dc2626"
        label={goalText.charAt(0).toUpperCase() + goalText.slice(1)}
      />
    </Canvas>
    </div>
  );
}

/** Frame the shown building for the current canvas size (re-fits when the building or the floor filter changes). */
function CameraRig(props: { bounds: Bounds; core: boolean; targetY: number; stack: number; fitKey: string }) {
  const { bounds, core, targetY, stack, fitKey } = props; // stack: height of the stacked floors in the scene (0: one floor)
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; update: () => void } | null;

  useEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera) || size.width === 0 || size.height === 0) return;
    const width = bounds.maxX - bounds.minX;
    const depth = bounds.maxY - bounds.minY;
    // A long, narrow building (the Main Building runs north-south) is seen from its side,
    // so its length runs across the screen.
    const long = !core && isLongBuilding(bounds);
    const [across, deep] = long ? [depth, width] : [width, depth];
    // Stacked floors: a lower angle (about 40 degrees) looks in between the floors, which
    // floorGapScale spreads apart to match; one floor: steeper.
    // A long building is seen square from its side, so its length is not drawn at a slant.
    const [side, up, front] = core ? [0, 1, 0.49] : stack > 0 ? [0.25, 0.57, 0.68] : [0.25, 0.9, 0.6];
    const dir = (long ? new THREE.Vector3(front, up, 0.04) : new THREE.Vector3(side, up, front)).normalize();
    const vfov = THREE.MathUtils.degToRad(camera.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * (size.width / size.height));
    const fitAcross = across / 2 / Math.tan(hfov / 2);
    // On screen a floor's depth shrinks with the camera's slant, the stack's height with its elevation.
    const tall = deep * dir.y + stack * Math.sqrt(1 - dir.y * dir.y);
    const fitUp = (tall / 2 + 2) / Math.tan(vfov / 2);
    const distance = Math.max(core ? fitAcross * 1.45 : fitAcross, fitUp) * (core ? 1.16 : long ? 1.1 : 1.25);
    camera.position.set(dir.x * distance, targetY + dir.y * distance, dir.z * distance);
    camera.far = Math.max(width, depth) * 12;
    camera.updateProjectionMatrix();
    camera.lookAt(0, targetY, 0);
    if (controls) {
      controls.target.set(0, targetY, 0);
      controls.update();
    }
  }, [camera, controls, size.width, size.height, bounds, core, targetY, stack, fitKey]);

  return null;
}

/** From far away, room labels would be specks covering each other: hide them until the camera comes closer. */
function LabelDensity({ layer, factor }: { layer: RefObject<HTMLDivElement | null>; factor: number }) {
  const far = useRef<boolean | null>(null);
  useFrame(({ camera, controls }) => {
    const target = (controls as unknown as { target?: THREE.Vector3 } | null)?.target;
    if (!layer.current || !(camera instanceof THREE.PerspectiveCamera) || !target) return;
    // On-screen size of a label relative to its CSS size (how drei scales it with distanceFactor).
    const scale = factor / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.position.distanceTo(target));
    const next = scale < 0.5;
    if (next !== far.current) {
      far.current = next;
      layer.current.classList.toggle("far", next);
    }
  });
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
  classRooms: Map<string, string[]>;
  officeRooms: Map<string, string[]>;
  onRoomClick: (roomId: string) => void;
  labelScale: number;
  floorTag: boolean; // stacked floors: name each one (one floor: the map title says it)
}

// A cutaway landing door with two stainless panels, a dark reveal and a raised sill.
function LandingDoor({ position }: { position: Vec3 }) {
  const w = DOOR_WIDTH;
  const h = WALL_HEIGHT;
  return (
    <group position={position}>
      <mesh position={[0, h / 2, 0]}>
        <boxGeometry args={[w, h, 0.09]} />
        <meshStandardMaterial color="#253445" />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * w / 4, h / 2, 0]}>
          <boxGeometry args={[w / 2 - 0.035, h - 0.13, 0.14]} />
          <meshStandardMaterial color="#bbcfde" metalness={0.22} roughness={0.42} />
        </mesh>
      ))}
      <mesh position={[0, 0.04, 0]}>
        <boxGeometry args={[w, 0.08, 0.32]} />
        <meshStandardMaterial color="#8296a9" />
      </mesh>
      <mesh position={[0, h, 0]}>
        <boxGeometry args={[w * 0.24, 0.025, 0.075]} />
        <meshBasicMaterial color="#64ead8" />
      </mesh>
    </group>
  );
}

function FloorModel(props: FloorProps) {
  const {
    floor,
    toScene,
    slabRef,
    occluders,
    portal,
    hidden,
    dimmed,
    goalRoom,
    selectedRoom,
    classRooms,
    officeRooms,
    onRoomClick,
    labelScale,
    floorTag,
  } = props;
  const walls = useMemo(() => buildWalls(floor), [floor]);
  const level = floor.elevation;
  const base = toScene(0, 0, level)[1]; // the floor's height in the scene
  const hideLabels = hidden || dimmed;

  // Room and area floors: extruded from their outline (rectangle or polygon).
  const tiles = useMemo(() => {
    const tile = (outline: [number, number][]) =>
      new THREE.ExtrudeGeometry(
        new THREE.Shape(
          outline.map(([x, y]) => {
            const [sx, , sz] = toScene(x, y, 0);
            return new THREE.Vector2(sx, -sz);
          }),
        ),
        { depth: 0.05, bevelEnabled: false },
      );
    return new Map([...floor.rooms, ...floor.areas].map((s) => [s.id, tile(outlineOf(s))]));
  }, [floor, toScene]);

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
  // glow: a faint light of its own, so class rooms stand out from far away.
  const material = (color: string, opacity = 0.12, glow = false) => (
    <meshStandardMaterial
      color={color}
      emissive={glow ? color : "#000000"}
      emissiveIntensity={glow ? 0.35 : 0}
      transparent={dimmed}
      opacity={dimmed ? opacity : 1}
      depthWrite={!dimmed}
    />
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
      <mesh ref={slabRef} geometry={slab} rotation={[-Math.PI / 2, 0, 0]} position={[0, base - 0.2, 0]}>
        {material(floor.partial ? "#f1e9d7" : "#d5dce6", 0.08)}
      </mesh>

      {floor.rooms.map((room) => {
        const [lx, ly] = labelPoint(outlineOf(room));
        const [cx, cy, cz] = toScene(lx, ly, level, 0.03);
        const courses = classRooms.get(room.id);
        const professors = officeRooms.get(room.id);
        const color =
          room.id === goalRoom
            ? "#fca5a5"
            : room.id === selectedRoom
              ? "#fde68a"
              : courses
                ? CLASS_ROOM_COLOR
                : professors
                  ? OFFICE_ROOM_COLOR
                  : floor.partial && room.type === "lobby" ? "#f1e9d7" : roomColor(room.type);
        // A room on the user's schedule shows its course, and a professor's office the
        // professor, instead of the name.
        const { main, sub: name } = roomLabel(room);
        const mine = [...(courses ?? []), ...(professors ?? [])];
        const sub = mine.length ? mine.join(" · ") : name;
        return (
          <group key={room.id}>
            <mesh
              geometry={tiles.get(room.id)}
              rotation={[-Math.PI / 2, 0, 0]}
              position={[0, base + 0.005, 0]}
              onClick={(e) => {
                if (hidden) return;
                e.stopPropagation();
                onRoomClick(room.id);
              }}
              onPointerOver={hover(!hidden)}
              onPointerOut={hover(false)}
            >
              {material(color, 0.12, color === CLASS_ROOM_COLOR || color === OFFICE_ROOM_COLOR)}
            </mesh>
            {label(
              [cx, cy + (floor.partial ? 0.15 : LABEL_LIFT), cz],
              `scene-label${room.id === goalRoom ? " goal" : courses ? " class" : professors ? " office" : ""}`,
              <>
                <strong>{main}</strong>
                {sub && <span>{sub}</span>}
              </>,
            )}
          </group>
        );
      })}

      {floor.areas.map((area) => {
        const [lx, ly] = labelPoint(outlineOf(area));
        const [cx, cy, cz] = toScene(lx, ly, level, 0.03);
        return (
          <group key={area.id}>
            <mesh geometry={tiles.get(area.id)} rotation={[-Math.PI / 2, 0, 0]} position={[0, base + 0.005, 0]}>
              {material(roomColor(area.type))}
            </mesh>
            {area.rear_door && area.door && !dimmed && [area.door, area.rear_door].map(([x, y]) => (
              <LandingDoor key={y} position={toScene(x, y, level)} />
            ))}
            {area.label && (area.rear_door
              ? label([cx, cy + 0.55, cz], "scene-label cab", area.label)
              : label([cx, cy + LABEL_LIFT, cz], "scene-label area", area.label))}
          </group>
        );
      })}

      {walls.map((w, i) => {
        const length = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
        const [mx, my, mz] = toScene((w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2, level, WALL_HEIGHT / 2);
        return (
          <mesh key={i} position={[mx, my, mz]} rotation={[0, Math.atan2(w.y2 - w.y1, w.x2 - w.x1), 0]}>
            <boxGeometry args={[length + WALL_THICKNESS, WALL_HEIGHT, WALL_THICKNESS]} />
            {material(floor.partial ? "#465367" : "#e7ecf3", 0.06)}
          </mesh>
        );
      })}

      <Html
        position={toScene(
          Math.min(...floor.outline.map((p) => p[0])) * 0.88 + Math.max(...floor.outline.map((p) => p[0])) * 0.12,
          Math.min(...floor.outline.map((p) => p[1])),
          level,
          0.6,
        )}
        zIndexRange={LABEL_Z}
        occlude={occluders}
        portal={portal}
        pointerEvents="none"
      >
        <div className={`scene-floor-tag${hideLabels || !floorTag ? " scene-hidden" : ""}`}>Floor {floor.floor}</div>
      </Html>
    </group>
  );
}

interface RouteProps {
  route: RoutePlan;
  nodes: Map<string, MapNode>;
  toScene: ToScene;
  isVisible: (node: MapNode) => boolean;
}

function RouteLine({ route, nodes, toScene, isVisible }: RouteProps) {
  const points = route.path
    .map((id) => nodes.get(id))
    .filter((n): n is MapNode => Boolean(n))
    .map((n) => ({ node: n, p: toScene(n.x, n.y, n.z, 0.35) }));

  // Runs of consecutive visible points: with one floor shown, only its part is drawn.
  const runs: Vec3[][] = [];
  let current: Vec3[] = [];
  for (const point of points) {
    if (isVisible(point.node)) current.push(point.p);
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
