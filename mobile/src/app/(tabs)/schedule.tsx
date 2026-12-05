// My classes: the week by day, each class bound to its classroom. Mapped
// classrooms are highlighted in violet on the map. Saved on this phone only.

import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";
import Icon from "../../components/Icon";
import NextClass from "../../components/NextClass";
import { Banner, Button, Card, IconButton, Row, TabScreen, Txt } from "../../components/ui";
import { useNow } from "../../components/useNow";
import { notify } from "../../lib/device";
import { byDay, courseName, DAY_NAMES, roomText, timeRange, upcomingClass, type ClassEntry } from "../../lib/schedule";
import { useApp, useHealthOnFocus } from "../../state/AppState";

export default function ScheduleTab() {
  const app = useApp();
  const router = useRouter();
  const now = useNow();
  useHealthOnFocus();
  const { c } = app.theme;
  if (!app.building) return null;

  const up = upcomingClass(app.classes, now);
  const groups = byDay(app.classes);
  const onMap = app.classes.filter((e) => e.status === "mapped").length;

  return (
    <TabScreen
      kicker="Schedule"
      title="My classes"
      right={<IconButton icon="plus" label="Add a class" onPress={() => router.push("/class-edit")} />}
    >
      {up ? <NextClass up={up} now={now} /> : null}

      <Row>
        <Button title="Add a class" icon="plus" variant="secondary" small flex onPress={() => router.push("/class-edit")} />
        <Button title="Import schedule" icon="camera" small flex onPress={() => router.push("/schedule-import")} />
      </Row>
      {app.schedulePhoto && !app.schedulePhoto.available ? (
        <Txt size={13} muted>
          Reading a schedule photo needs OpenAI on the server. You can still add your classes by hand.
        </Txt>
      ) : null}

      {app.classes.length === 0 ? (
        <Banner tone="violet" title="No classes yet">
          Add each class with its room number (like F1304 or S535). Your classrooms are highlighted in violet on the
          map, and Home shows directions to your next class.
        </Banner>
      ) : (
        groups.map(([day, list]) => (
          <View key={day ?? "none"} style={{ gap: 8 }}>
            <Txt size={14} weight="700" color={c.ink2} accessibilityRole="header">
              {day ? DAY_NAMES[day] : "No day set"}
            </Txt>
            <Card style={{ paddingVertical: 4, gap: 0 }}>
              {list.map((entry, i) => (
                <ClassRow key={entry.id} entry={entry} divider={i > 0} />
              ))}
            </Card>
          </View>
        ))
      )}

      {app.classes.length ? (
        <Txt size={13} muted>
          {`${onMap} of ${app.classes.length} classes are on the indoor map. Your schedule is saved on this phone only.`}
        </Txt>
      ) : null}
    </TabScreen>
  );
}

function ClassRow({ entry, divider }: { entry: ClassEntry; divider: boolean }) {
  const app = useApp();
  const router = useRouter();
  const { c } = app.theme;
  const room = entry.room ? app.rooms.get(entry.room) : undefined;
  const label = entry.status === "empty" ? "Online / TBA" : roomText(entry, app.rooms);

  const show = () => {
    if (!room) return;
    const note = app.showRoom(room.id);
    if (note) notify("In the other building", note);
    else router.navigate("/map");
  };
  const directions = () => {
    if (room) router.push(app.goToRoom(room.id) === "navigate" ? "/navigate" : "/locate");
  };

  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, borderTopWidth: divider ? 1 : 0, borderColor: c.line }}>
      <Pressable
        onPress={() => router.push({ pathname: "/class-edit", params: { id: entry.id } })}
        accessibilityRole="button"
        accessibilityLabel={`${courseName(entry)}, ${timeRange(entry) || "no time"}, ${label}. Edit`}
        style={({ pressed }) => ({ flex: 1, flexDirection: "row", gap: 12, alignItems: "center", opacity: pressed ? 0.7 : 1 })}
      >
        <View style={{ width: 78 }}>
          <Txt size={13} weight="700" color={c.ink2}>
            {timeRange(entry) || "No time"}
          </Txt>
        </View>
        <View style={{ flex: 1 }}>
          <Txt weight="700" numberOfLines={1}>
            {entry.course || entry.title}
          </Txt>
          {entry.course && entry.title ? (
            <Txt size={13} muted numberOfLines={1}>
              {entry.title}
            </Txt>
          ) : null}
        </View>
      </Pressable>
      <Pressable
        onPress={show}
        disabled={!room}
        accessibilityRole="button"
        accessibilityLabel={room ? `Show ${label} on the map` : label}
        accessibilityState={{ disabled: !room }}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 4,
          minHeight: 36,
          maxWidth: 130,
          paddingHorizontal: 10,
          borderRadius: 999,
          borderWidth: 1,
          backgroundColor: room ? c.violetSoft : c.surface2,
          borderColor: room ? c.violetLine : c.line,
          opacity: pressed ? 0.75 : 1,
        })}
      >
        <Icon name={room ? "pin" : entry.status === "empty" ? "info" : "building"} size={14} color={room ? c.violet : c.muted} />
        <Txt size={13} weight="700" color={room ? c.violet : c.ink2} numberOfLines={1}>
          {label}
        </Txt>
      </Pressable>
      {room ? <IconButton icon="flag" label={`Directions to ${label}`} onPress={directions} /> : null}
    </View>
  );
}
