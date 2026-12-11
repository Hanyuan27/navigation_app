// Home: where you are, where you are going, your next class.

import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";
import Icon from "../../components/Icon";
import NextClass from "../../components/NextClass";
import NextOfficeHours from "../../components/NextOfficeHours";
import { Badge, Banner, Button, Card, Chip, IconBubble, Row, SectionTitle, TabScreen, Txt } from "../../components/ui";
import { useNow } from "../../components/useNow";
import { capitalize, formatDuration, formatFloors, roomTitle } from "../../lib/geometry";
import { upcomingOfficeHours } from "../../lib/professors";
import { upcomingClass } from "../../lib/schedule";
import { useApp, useHealthOnFocus } from "../../state/AppState";

export default function Home() {
  const app = useApp();
  const router = useRouter();
  const now = useNow();
  useHealthOnFocus();
  const { c } = app.theme;
  if (!app.building || !app.campus) return null;

  const { start, goal, route, rooms, nodes, campus } = app;
  const next = upcomingClass(app.classes, now);
  const nextHours = upcomingOfficeHours(app.professors, now);
  const goalRoom = goal ? rooms.get(goal) : undefined;
  const goalNode = goal && !goalRoom ? nodes.get(goal) : undefined;
  const goalText = goalRoom
    ? `${roomTitle(goalRoom)} · floor ${goalRoom.floor}`
    : goalNode
      ? `${capitalize(goalNode.label ?? goalNode.type)} · floor ${goalNode.floor}`
      : null;
  const mapped = campus.buildings.filter((b) => b.mapped_floors.length > 0);
  const shownId = app.shownBuilding;
  // Named places in the shown building (restrooms, labs, offices...), each once.
  const quickPicks = [
    ...new Set(
      app.building.floors
        .filter((f) => f.building === shownId)
        .flatMap((f) => f.rooms)
        .filter((r) => r.type !== "classroom" && r.type !== "room" && r.name && r.name !== r.id)
        .map((r) => r.label ?? r.name),
    ),
  ].slice(0, 6);

  return (
    <TabScreen kicker={campus.name} title="IndoorNav">
      <Card>
        <Row style={{ alignItems: "flex-start" }}>
          <IconBubble name="locate" tone="green" />
          <View style={{ flex: 1, gap: 2 }}>
            <Txt size={13} muted>
              You are at
            </Txt>
            <Txt size={19} weight="700">
              {start ? `${start.label} · floor ${start.floor}` : "Not set yet"}
            </Txt>
            <Txt size={14} muted>
              {start
                ? app.buildingName(start.building)
                : app.campusId
                  ? `${app.buildingName(app.campusId)}. Now type the nearest room number.`
                  : "Type the nearest room number, or photograph a door sign."}
            </Txt>
          </View>
        </Row>
        <Button
          title={start ? "Change location" : "Find my location"}
          icon="locate"
          variant={start ? "secondary" : "primary"}
          onPress={() => router.push("/locate")}
        />
      </Card>

      <Pressable
        onPress={() => router.push("/destination")}
        accessibilityRole="search"
        accessibilityLabel="Where to? Search a room number or a place"
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          minHeight: 54,
          paddingHorizontal: 16,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: c.lineStrong,
          backgroundColor: c.surface,
          opacity: pressed ? 0.8 : 1,
        })}
      >
        <Icon name="search" size={22} color={c.brand} />
        <Txt size={17} muted>
          Where to? Room number or place
        </Txt>
      </Pressable>

      {goalText ? (
        <Card tone="soft">
          <Row style={{ alignItems: "flex-start" }}>
            <IconBubble name="flag" tone="red" />
            <View style={{ flex: 1, gap: 2 }}>
              <Txt size={13} muted>
                Destination
              </Txt>
              <Txt size={17} weight="700">
                {goalText}
              </Txt>
              {route ? (
                <Txt size={14} color={c.ink2}>
                  {Math.round(route.distance)} m · about {formatDuration(route.walking_seconds)}
                  {route.floors.length > 1 ? ` · floors ${formatFloors(route.floors)}` : ""}
                </Txt>
              ) : app.routeError ? (
                <Txt size={14} color={c.redInk}>
                  {app.routeError}
                </Txt>
              ) : null}
              {app.accessible ? <Badge label="Step-free" tone="green" icon="accessible" /> : null}
            </View>
          </Row>
          <Row>
            <Button
              title={start ? "Directions" : "Find my location"}
              icon={start ? "flag" : "locate"}
              small
              flex
              onPress={() => router.push(start ? "/navigate" : "/locate")}
            />
            <Button title="Clear" small variant="secondary" onPress={() => app.setGoal(null)} />
          </Row>
        </Card>
      ) : null}

      {next ? (
        <NextClass up={next} now={now} />
      ) : (
        <Card tone="violet">
          <Row style={{ alignItems: "flex-start" }}>
            <IconBubble name="calendar" tone="violet" />
            <View style={{ flex: 1, gap: 2 }}>
              <Txt size={17} weight="700">
                {app.classes.length ? "No more classes this week" : "Add your class schedule"}
              </Txt>
              <Txt size={14} color={c.ink2}>
                {app.classes.length
                  ? "Your classrooms stay highlighted in violet on the map."
                  : "Type your classes or photograph your schedule. Your classrooms are highlighted on the map."}
              </Txt>
            </View>
          </Row>
          <Button title="My classes" icon="calendar" variant="violet" small onPress={() => router.navigate("/schedule")} />
        </Card>
      )}
      {nextHours ? <NextOfficeHours up={nextHours} now={now} /> : null}

      {quickPicks.length ? (
        <View style={{ gap: 10 }}>
          <SectionTitle>{`Popular in ${app.buildingName(shownId)}`}</SectionTitle>
          <Row wrap gap={8}>
            {quickPicks.map((name) => (
              <Chip key={name} label={name} onPress={() => router.push({ pathname: "/destination", params: { q: name } })} />
            ))}
          </Row>
        </View>
      ) : null}

      {app.health && !app.agentOn ? (
        <Banner tone="info" title="Assistant and photo reading are off">
          {`${app.health.agent.reason ?? "The server has no OpenAI key."} Typed room numbers, routes and both maps still work.`}
        </Banner>
      ) : null}

      <Txt size={13} muted center>
        {`Indoor maps: ${mapped.map((b) => `${b.name} floors ${formatFloors(b.mapped_floors)}`).join(" and ")}. Traced from floor plans: shapes and distances are approximate.`}
      </Txt>
    </TabScreen>
  );
}
