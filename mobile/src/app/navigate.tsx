// Turn-by-turn directions. The route comes from the server's A* planner (and
// is validated there); this screen only shows it: the map of the current
// step's floor (or the floors stacked), the steps, and read-aloud.

import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import FloorPlan from "../components/FloorPlan";
import Icon, { type IconName } from "../components/Icon";
import Isometric from "../components/Isometric";
import { Badge, Banner, Button, Card, IconButton, Page, Row, Segmented, SwitchRow, Txt } from "../components/ui";
import { speak, stopSpeaking } from "../lib/device";
import { formatDuration, formatFloors } from "../lib/geometry";
import type { RoutePlan, Step } from "../lib/types";
import { useApp } from "../state/AppState";

export default function Navigate() {
  const app = useApp();
  const router = useRouter();
  const { c } = app.theme;
  if (!app.building) return null;

  if (!app.start) {
    return (
      <Page>
        <Banner tone="info" title="Where are you?">
          Type the nearest room number (or photograph a door sign) so IndoorNav knows where to start.
        </Banner>
        <Button title="Find my location" icon="locate" onPress={() => router.replace("/locate")} />
      </Page>
    );
  }
  if (!app.goal) {
    return (
      <Page>
        <Banner tone="info" title="Where to?">
          Choose a room number or a place.
        </Banner>
        <Button title="Choose a destination" icon="search" onPress={() => router.replace("/destination")} />
      </Page>
    );
  }
  if (app.routeError) {
    return (
      <Page>
        <Banner tone="error" title="No route">
          {app.routeError}
        </Banner>
        <Button title="Change destination" icon="search" onPress={() => router.replace("/destination")} />
        <Button title="Change my location" icon="locate" variant="secondary" onPress={() => router.replace("/locate")} />
      </Page>
    );
  }
  if (!app.route) {
    return (
      <Page>
        <Row style={{ paddingVertical: 24, justifyContent: "center" }}>
          <ActivityIndicator color={c.brand} />
          <Txt muted>Finding the route…</Txt>
        </Row>
      </Page>
    );
  }
  const route = app.route;
  // A new route starts again at step 1.
  return <RouteView key={`${route.path.join(">")}|${route.accessible}`} route={route} />;
}

const STEP_ICON: Record<Step["kind"], IconName> = {
  start: "locate",
  walk: "up",
  floor_change: "floors",
  arrive: "flag",
};

function RouteView({ route }: { route: RoutePlan }) {
  const app = useApp();
  const router = useRouter();
  const { c } = app.theme;
  const { height } = useWindowDimensions();
  const [mode, setMode] = useState<"2d" | "3d">("2d");
  const [rotation, setRotation] = useState(0);
  const [index, setIndex] = useState(0);
  const steps = route.steps;
  const step = steps[Math.min(index, steps.length - 1)];
  const last = index >= steps.length - 1;
  const readAloud = app.settings.readAloud;
  const stepText = step?.text ?? "";

  useEffect(() => {
    if (readAloud && stepText) speak(stepText);
  }, [readAloud, stepText]);
  useEffect(() => () => stopSpeaking(), []);

  const building = app.nodes.get(route.start)?.building ?? app.start?.building ?? "";
  const floorNum = step?.floor ?? app.start?.floor;
  const floors = (app.building?.floors ?? []).filter((f) => f.building === building);
  const floor = floors.find((f) => f.floor === floorNum) ?? floors[0];
  const routeFloors = floors.filter((f) => route.floors.includes(f.floor));

  const toggleRead = () => {
    const next = !readAloud;
    app.updateSettings({ readAloud: next });
    if (!next) stopSpeaking();
  };
  const lost = () => {
    stopSpeaking();
    app.clearLocation();
    router.replace("/locate");
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.canvas }}>
      <View style={{ paddingHorizontal: 12, paddingVertical: 8, backgroundColor: c.surface }}>
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: "2d", label: `Floor ${floor?.floor ?? ""} plan`, icon: "plan" },
            { value: "3d", label: "3D floors", icon: "cube" },
          ]}
        />
      </View>
      <View style={{ height: Math.max(240, height * 0.36), borderBottomWidth: 1, borderColor: c.line }}>
        {mode === "2d" && floor ? (
          <FloorPlan
            key={`${building}-${floor.floor}`}
            floor={floor}
            nodes={app.nodes}
            route={route}
            start={route.start}
            goal={app.goal}
            classRooms={app.classRooms}
            style={{ flex: 1 }}
          />
        ) : (
          <Isometric
            key={`iso-${rotation}`}
            floors={routeFloors.length ? routeFloors : floors}
            nodes={app.nodes}
            rotation={rotation}
            route={route}
            start={route.start}
            goal={app.goal}
            classRooms={app.classRooms}
            extraControls={<IconButton icon="rotate" label="Turn the view" onPress={() => setRotation((r) => (r + 1) % 4)} size={40} />}
            style={{ flex: 1 }}
          />
        )}
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}>
        <View style={{ gap: 4 }}>
          <Txt size={18} weight="800" numberOfLines={2}>
            {`${route.start_label} → ${route.goal_label}`}
          </Txt>
          <Txt size={14} color={c.ink2}>
            {`${Math.round(route.distance)} m · about ${formatDuration(route.walking_seconds)}${
              route.floors.length > 1 ? ` · floors ${formatFloors(route.floors)}` : ` · floor ${route.floors[0]}`
            }`}
          </Txt>
          <Row gap={6} wrap>
            {route.accessible ? <Badge label="Step-free" tone="green" icon="accessible" /> : null}
            {route.validation.uses_elevator ? <Badge label="Elevator" tone="brand" /> : null}
            {route.validation.uses_stairs ? <Badge label="Stairs" tone="amber" /> : null}
            {app.routing ? <Badge label="Updating…" tone="muted" /> : null}
          </Row>
        </View>

        {!route.validation.valid ? (
          <Banner tone="error" title="This route failed its checks">
            {route.validation.issues.join(" ")}
          </Banner>
        ) : null}

        {step ? (
          <Card tone={last ? "plain" : "soft"} style={{ gap: 12 }}>
            <Row style={{ justifyContent: "space-between" }}>
              <Txt size={13} weight="700" color={c.brand}>
                {`Step ${index + 1} of ${steps.length}`}
              </Txt>
              <IconButton icon={readAloud ? "stop" : "volume"} label={readAloud ? "Stop reading aloud" : "Read aloud"} onPress={toggleRead} active={readAloud} size={40} />
            </Row>
            <View style={{ height: 6, borderRadius: 3, backgroundColor: c.line, overflow: "hidden" }}>
              <View style={{ width: `${((index + 1) / steps.length) * 100}%`, height: 6, backgroundColor: c.brand }} />
            </View>
            <Row style={{ alignItems: "flex-start" }} gap={12}>
              <Icon name={STEP_ICON[step.kind]} size={28} color={step.kind === "arrive" ? c.red : c.brand} />
              <Txt size={20} weight="700" style={{ flex: 1 }} accessibilityLiveRegion="polite">
                {step.text}
              </Txt>
            </Row>
            <Row>
              <Button title="Back" icon="back" variant="secondary" small disabled={index === 0} onPress={() => setIndex((i) => Math.max(0, i - 1))} />
              {last ? (
                <Button title="Done" icon="check" small flex onPress={() => router.back()} />
              ) : (
                <Button title="Next step" icon="forward" small flex onPress={() => setIndex((i) => Math.min(steps.length - 1, i + 1))} />
              )}
            </Row>
          </Card>
        ) : null}

        <Row>
          <Button title="Recalculate" icon="refresh" variant="secondary" small flex busy={app.routing} onPress={app.recalculate} />
          <Button title="I'm lost" icon="alert" variant="danger" small flex onPress={lost} />
        </Row>

        <Card style={{ paddingVertical: 6 }}>
          <SwitchRow icon="accessible" label="Step-free route" description="Elevators only." value={app.accessible} onValueChange={app.setStepFree} />
        </Card>

        <Txt size={16} weight="700" accessibilityRole="header">
          All steps
        </Txt>
        <Card style={{ paddingVertical: 4, gap: 0 }}>
          {steps.map((s, i) => (
            <Pressable
              key={`${s.node}-${i}`}
              onPress={() => setIndex(i)}
              accessibilityRole="button"
              accessibilityState={{ selected: i === index }}
              accessibilityLabel={`Step ${i + 1}: ${s.text}`}
              style={{ flexDirection: "row", gap: 12, paddingVertical: 10, borderTopWidth: i ? 1 : 0, borderColor: c.line }}
            >
              <View
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 13,
                  backgroundColor: i === index ? c.brand : i < index ? c.greenSoft : c.surface2,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {i < index ? (
                  <Icon name="check" size={14} color={c.greenInk} strokeWidth={3} />
                ) : (
                  <Txt size={12} weight="700" color={i === index ? "#ffffff" : c.ink2}>
                    {String(i + 1)}
                  </Txt>
                )}
              </View>
              <View style={{ flex: 1 }}>
                <Txt size={15} weight={i === index ? "700" : "400"}>
                  {s.text}
                </Txt>
                <Txt size={12} muted>
                  {`Floor ${s.floor}${s.distance >= 1 ? ` · ${Math.round(s.distance)} m` : ""}`}
                </Txt>
              </View>
            </Pressable>
          ))}
        </Card>
        <Txt size={12} muted>
          Routes come from the IndoorNav planner (A*) on traced floor plans; distances are approximate.
        </Txt>
      </ScrollView>
    </View>
  );
}
