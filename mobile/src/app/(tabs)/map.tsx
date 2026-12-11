// The map of one building: a 2D plan per floor, or all floors stacked. Your
// classrooms are violet, your professors' offices teal; tap a room for directions.

import { useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import FloorPlan from "../../components/FloorPlan";
import Isometric from "../../components/Isometric";
import { MapLegend } from "../../components/mapParts";
import { Button, Card, Chip, IconButton, Row, Segmented, TabScreen, Txt } from "../../components/ui";
import { confirmAction } from "../../lib/device";
import { formatDuration, roomTitle } from "../../lib/geometry";
import { professorName, slotText } from "../../lib/professors";
import { useApp } from "../../state/AppState";

type Mode = "2d" | "3d";

export default function MapTab() {
  const app = useApp();
  const router = useRouter();
  const { c } = app.theme;
  const [mode, setMode] = useState<Mode>("2d");
  const [stackFloor, setStackFloor] = useState<number | "all">("all");
  const [rotation, setRotation] = useState(0);
  if (!app.building || !app.campus) return null;

  const id = app.shownBuilding;
  const floors = app.building.floors.filter((f) => f.building === id).sort((a, b) => b.floor - a.floor);
  const floorNums = floors.map((f) => f.floor);
  const floorNow =
    app.mapFloor !== null && floorNums.includes(app.mapFloor)
      ? app.mapFloor
      : app.start?.building === id
        ? app.start.floor
        : floorNums[0];
  const floor = floors.find((f) => f.floor === floorNow) ?? floors[0];
  const stack = stackFloor !== "all" && floorNums.includes(stackFloor) ? floors.filter((f) => f.floor === stackFloor) : floors;
  const selected = app.selectedRoom ? app.rooms.get(app.selectedRoom) : undefined;
  const courses = selected ? app.classRooms.get(selected.id) : undefined;
  const offices = selected ? app.professors.filter((p) => p.room === selected.id) : [];
  const route = app.route && app.nodes.get(app.route.start)?.building === id ? app.route : null;
  const start = app.start?.building === id ? app.start.node : null;
  const mapped = app.campus.buildings.filter((b) => b.mapped_floors.length > 0);
  const classesHere = [...app.classRooms.keys()].some((roomId) => app.rooms.get(roomId)?.building === id);
  const officesHere = [...app.officeRooms.keys()].some((roomId) => app.rooms.get(roomId)?.building === id);
  const focus = app.mapFocus && app.mapFocus.room === app.selectedRoom ? app.mapFocus : null;

  const pickBuilding = (next: string) => {
    if (next === id) return;
    const goalBuilding = app.goal ? (app.rooms.get(app.goal)?.building ?? app.nodes.get(app.goal)?.building) : null;
    const loses = (app.start && app.start.building !== next) || (goalBuilding && goalBuilding !== next);
    if (!loses) return app.chooseCampus(next, "manual");
    confirmAction(
      `Switch to ${app.buildingName(next)}?`,
      "Each building is its own map, so your location and destination in this building are cleared.",
      "Switch",
      () => app.chooseCampus(next, "manual"),
    );
  };

  const directions = () => {
    if (!selected) return;
    router.push(app.goToRoom(selected.id) === "navigate" ? "/navigate" : "/locate");
  };

  return (
    <TabScreen kicker={app.campus.name} title="Map" scroll={false}>
      <View style={{ paddingHorizontal: 16, gap: 10 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {mapped.map((b) => (
            <Chip key={b.id} label={b.name} icon="building" selected={b.id === id} onPress={() => pickBuilding(b.id)} />
          ))}
        </ScrollView>
        <Segmented<Mode>
          value={mode}
          onChange={setMode}
          options={[
            { value: "2d", label: "2D plan", icon: "plan" },
            { value: "3d", label: "3D floors", icon: "cube" },
          ]}
        />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {mode === "3d" ? (
            <Chip label="All floors" icon="layers" selected={stackFloor === "all"} onPress={() => setStackFloor("all")} />
          ) : null}
          {floorNums.map((n) => (
            <Chip
              key={n}
              label={`Floor ${n}`}
              selected={mode === "2d" ? n === floor?.floor : stackFloor === n}
              onPress={() => (mode === "2d" ? app.setMapFloor(n) : setStackFloor(n))}
            />
          ))}
        </ScrollView>
      </View>

      <View style={{ flex: 1, margin: 12, borderRadius: 16, overflow: "hidden", borderWidth: 1, borderColor: c.line }}>
        {!floor ? (
          <Txt style={{ padding: 20 }}>This building has no indoor map yet.</Txt>
        ) : mode === "2d" ? (
          <FloorPlan
            key={`${floor.building}-${floor.floor}-${focus?.n ?? 0}`}
            floor={floor}
            nodes={app.nodes}
            route={route}
            start={start}
            goal={app.goal}
            selectedRoom={app.selectedRoom}
            classRooms={app.classRooms}
            officeRooms={app.officeRooms}
            focusRoom={focus && selected?.floor === floor.floor ? focus.room : null}
            onRoomPress={(room) => app.setSelectedRoom(room.id === app.selectedRoom ? null : room.id)}
            style={{ flex: 1 }}
          />
        ) : (
          <Isometric
            key={`${id}-${stackFloor}-${rotation}`}
            floors={stack}
            nodes={app.nodes}
            rotation={rotation}
            route={route}
            start={start}
            goal={app.goal}
            selectedRoom={app.selectedRoom}
            classRooms={app.classRooms}
            officeRooms={app.officeRooms}
            onRoomPress={(room) => app.setSelectedRoom(room.id === app.selectedRoom ? null : room.id)}
            extraControls={<IconButton icon="rotate" label="Turn the view" onPress={() => setRotation((r) => (r + 1) % 4)} size={40} />}
            style={{ flex: 1 }}
          />
        )}
      </View>

      <View style={{ paddingHorizontal: 12, paddingBottom: 12, gap: 10 }}>
        {selected ? (
          <Card style={{ padding: 14 }}>
            <Row style={{ alignItems: "flex-start" }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Txt size={18} weight="700">
                  {roomTitle(selected)}
                </Txt>
                <Txt size={14} muted>
                  {`Floor ${selected.floor} · ${app.buildingName(selected.building)}`}
                </Txt>
                {courses ? (
                  <Txt size={14} weight="600" color={c.violet}>
                    {`Your class: ${courses.join(", ")}`}
                  </Txt>
                ) : null}
                {offices.map((p) => (
                  <View key={p.id}>
                    <Txt size={14} weight="600" color={c.tealInk}>
                      {`Office of ${professorName(p)}${p.course && p.name ? ` (${p.course})` : ""}`}
                    </Txt>
                    <Txt size={13} color={c.ink2}>
                      {p.hours.length ? `Office hours: ${p.hours.map(slotText).join("; ")}` : "Office hours not set"}
                    </Txt>
                  </View>
                ))}
              </View>
              <IconButton icon="close" label="Close" onPress={() => app.setSelectedRoom(null)} size={40} />
            </Row>
            <Button title={selected.id === app.goal ? "Show directions" : "Directions here"} icon="flag" onPress={directions} />
          </Card>
        ) : route ? (
          <Card style={{ padding: 12 }}>
            <Row>
              <View style={{ flex: 1 }}>
                <Txt size={15} weight="700" numberOfLines={1}>
                  {`${route.start_label} → ${route.goal_label}`}
                </Txt>
                <Txt size={13} muted>
                  {`${Math.round(route.distance)} m · about ${formatDuration(route.walking_seconds)}`}
                </Txt>
              </View>
              <Button title="Directions" small icon="flag" onPress={() => router.push("/navigate")} />
            </Row>
          </Card>
        ) : null}
        <MapLegend classes={classesHere} offices={officesHere} route={!!route} />
        <Txt size={12} muted>
          Traced from floor plans: shapes and distances are approximate.
        </Txt>
      </View>
    </TabScreen>
  );
}
