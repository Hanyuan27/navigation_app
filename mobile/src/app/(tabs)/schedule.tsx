// My classes: the week by day, each class bound to its classroom, and your
// professors with their offices and office hours. Mapped classrooms are
// highlighted in violet on the map, offices in teal. Saved on this phone only.

import { useRouter } from "expo-router";
import { Linking, Pressable, View } from "react-native";
import Icon from "../../components/Icon";
import NextClass from "../../components/NextClass";
import NextOfficeHours from "../../components/NextOfficeHours";
import { Banner, Button, Card, IconButton, Row, SectionTitle, TabScreen, Txt } from "../../components/ui";
import { useNow } from "../../components/useNow";
import { notify } from "../../lib/device";
import { professorName, slotText, upcomingOfficeHours, type ProfessorEntry } from "../../lib/professors";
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
  const nextHours = upcomingOfficeHours(app.professors, now);
  const officesOnMap = app.professors.filter((p) => p.status === "mapped").length;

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

      <SectionTitle>Professors &amp; office hours</SectionTitle>
      {nextHours ? <NextOfficeHours up={nextHours} now={now} /> : null}
      <Row>
        <Button title="Add a professor" icon="plus" variant="secondary" small flex onPress={() => router.push("/professor-edit")} />
        <Button title="Scan syllabus" icon="camera" variant="teal" small flex onPress={() => router.push("/syllabus-import")} />
      </Row>
      {app.syllabusPhoto && !app.syllabusPhoto.available ? (
        <Txt size={13} muted>
          Reading a syllabus photo needs OpenAI on the server. You can still add your professors by hand.
        </Txt>
      ) : null}
      {app.professors.length === 0 ? (
        <Banner tone="teal" title="No professors yet">
          Scan the syllabus page with your professor&apos;s office and office hours, or add them by hand. Their offices are
          marked in teal on the map, with directions to the next office hours.
        </Banner>
      ) : (
        <Card style={{ paddingVertical: 4, gap: 0 }}>
          {app.professors.map((entry, i) => (
            <ProfessorRow key={entry.id} entry={entry} divider={i > 0} />
          ))}
        </Card>
      )}
      {app.professors.length ? (
        <Txt size={13} muted>
          {`${officesOnMap} of ${app.professors.length} offices are on the indoor map. Saved on this phone only.`}
        </Txt>
      ) : null}
    </TabScreen>
  );
}

function ProfessorRow({ entry, divider }: { entry: ProfessorEntry; divider: boolean }) {
  const app = useApp();
  const router = useRouter();
  const { c } = app.theme;
  const room = entry.room ? app.rooms.get(entry.room) : undefined;
  const label = entry.status === "empty" && !entry.roomText ? "No office" : roomText(entry, app.rooms);
  const hours = entry.hours.length ? entry.hours.map(slotText) : ["Office hours not set"];

  const show = () => {
    if (!room) return;
    const note = app.showRoom(room.id);
    if (note) notify("In the other building", note);
    else router.navigate("/map");
  };
  const directions = () => {
    if (room) router.push(app.goToRoom(room.id) === "navigate" ? "/navigate" : "/locate");
  };
  const write = () => {
    Linking.openURL(`mailto:${entry.email}`).catch(() => notify("No email app", entry.email));
  };

  return (
    <View style={{ paddingVertical: 10, gap: 4, borderTopWidth: divider ? 1 : 0, borderColor: c.line }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Pressable
          onPress={() => router.push({ pathname: "/professor-edit", params: { id: entry.id } })}
          accessibilityRole="button"
          accessibilityLabel={`${professorName(entry)}, ${entry.course ? `${entry.course}, ` : ""}office ${label}, ${hours.join("; ")}. Edit`}
          style={({ pressed }) => ({ flex: 1, gap: 2, opacity: pressed ? 0.7 : 1 })}
        >
          <Txt weight="700" numberOfLines={1}>
            {professorName(entry)}
          </Txt>
          {entry.course && entry.name ? (
            <Txt size={13} muted numberOfLines={1}>
              {entry.course}
            </Txt>
          ) : null}
          {hours.map((h, i) => (
            <Row key={i} gap={5}>
              <Icon name="clock" size={13} color={c.muted} />
              <Txt size={13} color={c.ink2} style={{ flex: 1 }}>
                {h}
              </Txt>
            </Row>
          ))}
          {entry.note ? (
            <Txt size={13} muted>
              {entry.note}
            </Txt>
          ) : null}
        </Pressable>
        <Pressable
          onPress={show}
          disabled={!room}
          accessibilityRole="button"
          accessibilityLabel={room ? `Show office ${label} on the map` : label}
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
            backgroundColor: room ? c.tealSoft : c.surface2,
            borderColor: room ? c.tealLine : c.line,
            opacity: pressed ? 0.75 : 1,
          })}
        >
          <Icon name={room ? "pin" : entry.status === "empty" ? "info" : "building"} size={14} color={room ? c.tealInk : c.muted} />
          <Txt size={13} weight="700" color={room ? c.tealInk : c.ink2} numberOfLines={1}>
            {label}
          </Txt>
        </Pressable>
        {room ? <IconButton icon="flag" label={`Directions to ${label}`} onPress={directions} /> : null}
      </View>
      {entry.email ? (
        <Pressable
          onPress={write}
          accessibilityRole="link"
          accessibilityLabel={`Email ${professorName(entry)}: ${entry.email}`}
          style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", minHeight: 32, opacity: pressed ? 0.7 : 1 })}
        >
          <Icon name="mail" size={14} color={c.tealInk} />
          <Txt size={13} weight="600" color={c.tealInk}>
            {entry.email}
          </Txt>
        </Pressable>
      ) : null}
    </View>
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
