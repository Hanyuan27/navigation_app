// Import a class schedule from a photo: the server asks OpenAI to read it and
// checks each room against the map; the user reviews every class (and fixes
// rooms that need it) before anything is saved on the phone.

import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Image, Pressable, View } from "react-native";
import Icon from "../components/Icon";
import Isometric from "../components/Isometric";
import NextClass from "../components/NextClass";
import { Banner, Button, Card, Chip, IconBubble, Page, Row, TextField, Txt } from "../components/ui";
import { useNow } from "../components/useNow";
import { errorText } from "../lib/api";
import { roomTitle } from "../lib/geometry";
import { pickPhoto, type PhotoSource } from "../lib/photo";
import {
  courseName, daysText, newId, placeFrom, timeRange, upcomingClass, WEEKDAYS, type ClassEntry, type ClassPlace,
} from "../lib/schedule";
import { parseClock } from "../lib/time";
import type { RoomCheck, ScheduleClassReading } from "../lib/types";
import { useApp, useHealthOnFocus } from "../state/AppState";

interface ReviewItem {
  key: string;
  reading: ScheduleClassReading;
  check: RoomCheck;
  place: ClassPlace | null;
  include: boolean;
  fix: string;
  busy: boolean;
  error: string | null;
}

const sameClass = (a: ClassEntry, b: ClassEntry) =>
  a.course.trim().toLowerCase() === b.course.trim().toLowerCase() &&
  a.title.trim().toLowerCase() === b.title.trim().toLowerCase() &&
  a.start === b.start && a.end === b.end &&
  a.days.join() === b.days.join() &&
  (a.room ?? a.roomText) === (b.room ?? b.roomText);

function meetingTimes(reading: ScheduleClassReading) {
  const start = parseClock(reading.start);
  const end = parseClock(reading.end);
  if ((reading.start.trim() && !start) || (reading.end.trim() && !end) || (start && end && end <= start)) {
    return null;
  }
  return { start, end };
}

export default function ScheduleImport() {
  const app = useApp();
  const router = useRouter();
  const { c } = app.theme;
  const now = useNow();
  const [phase, setPhase] = useState<"pick" | "review" | "done">("pick");
  const [preview, setPreview] = useState<string | null>(null);
  const [photoProgress, setPhotoProgress] = useState<"picking" | "reading" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<{ message: string; confidence: string } | null>(null);
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [added, setAdded] = useState<ClassEntry[]>([]);
  const [skipped, setSkipped] = useState(0);
  useHealthOnFocus();

  async function read(source: PhotoSource) {
    if (photoProgress || !app.schedulePhoto?.available) return;
    setError(null);
    setPhotoProgress("picking");
    try {
      const photo = await pickPhoto(source, 2048);
      if (!photo) return;
      setPhotoProgress("reading");
      const result = await app.api.readSchedule(photo.base64, photo.mediaType);
      setPreview(photo.uri);
      setSummary({ message: result.message, confidence: result.confidence });
      setItems(
        result.classes.map((reading, i) => ({
          key: String(i),
          reading,
          check: reading.room,
          place: placeFrom(reading.room),
          include: true,
          fix: reading.room.number ?? reading.room.text,
          busy: false,
          error: null,
        })),
      );
      setPhase("review");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPhotoProgress(null);
    }
  }

  const update = (key: string, patch: Partial<ReviewItem>) =>
    setItems((list) => list.map((it) => (it.key === key ? { ...it, ...patch } : it)));

  async function recheck(item: ReviewItem) {
    const text = item.fix.trim();
    if (item.busy) return;
    update(item.key, { busy: true, error: null });
    try {
      const [result] = await app.api.checkRooms([text], app.campusId);
      update(item.key, { check: result, place: placeFrom(result), busy: false });
    } catch (err) {
      update(item.key, { busy: false, error: errorText(err) });
    }
  }

  const missingName = items.some((it) => it.include && !(it.reading.course.trim() || it.reading.title.trim()));
  const ready = items.filter((it) => it.include && it.place && meetingTimes(it.reading) !== null &&
    (it.reading.course.trim() || it.reading.title.trim()));
  const waiting = items.filter((it) => it.include && !it.place);
  const badTimes = items.some((it) => it.include && meetingTimes(it.reading) === null);

  function addAll() {
    const fresh: ClassEntry[] = [];
    for (const item of ready) {
      const times = meetingTimes(item.reading);
      if (!item.place || !times) continue;
      const entry: ClassEntry = {
        id: newId(),
        course: item.reading.course.trim(),
        title: item.reading.title.trim(),
        days: item.reading.days,
        ...times,
        ...item.place,
      };
      if (![...app.classes, ...fresh].some((old) => sameClass(old, entry))) fresh.push(entry);
    }
    app.setClasses((list) => [...list, ...fresh]);
    setAdded(fresh);
    setSkipped(ready.length - fresh.length);
    const next = upcomingClass(fresh, now)?.entry;
    const classroom = next?.room ? app.rooms.get(next.room) : undefined;
    if (classroom && app.start?.building === classroom.building) app.goToRoom(classroom.id);
    setPhase("done");
  }

  if (phase === "pick") {
    return (
      <Page>
        <Card>
          <Row style={{ alignItems: "flex-start" }}>
            <IconBubble name="image" tone="violet" />
            <View style={{ flex: 1, gap: 4 }}>
              <Txt size={18} weight="700">
                Photo of your schedule
              </Txt>
              <Txt size={14} color={c.ink2}>
                A screenshot from CUNYfirst or a printed schedule works. IndoorNav reads the courses, days, times and
                rooms, checks each room against the map, and you review everything before it is saved.
              </Txt>
            </View>
          </Row>
          {photoProgress === "reading" ? (
            <Row style={{ paddingVertical: 12 }} gap={12}>
              <ActivityIndicator color={c.violet} />
              <Txt color={c.ink2}>Reading your schedule… this can take up to a minute.</Txt>
            </Row>
          ) : (
            <Row>
              <Button title="Take photo" icon="camera" variant="violet" small flex onPress={() => void read("camera")} disabled={!app.schedulePhoto?.available || photoProgress !== null} />
              <Button title="Choose photo" icon="image" variant="secondary" small flex onPress={() => void read("library")} disabled={!app.schedulePhoto?.available || photoProgress !== null} />
            </Row>
          )}
        </Card>
        {app.schedulePhoto && !app.schedulePhoto.available ? (
          <Banner tone="warn" title="Photo reading is off">
            {`${app.schedulePhoto.reason ?? "Schedule photos are unavailable on this server."} You can add classes by hand.`}
          </Banner>
        ) : null}
        {!app.schedulePhoto ? <Txt size={13} muted>Checking whether the server can read schedule photos…</Txt> : null}
        {error ? <Banner tone="error">{error}</Banner> : null}
        <Txt size={13} muted>
          The photo goes to the IndoorNav server, which asks OpenAI to read it. Nothing is stored there; your schedule
          is saved on this phone only.
        </Txt>
        <Button title="Add a class by hand" icon="edit" variant="ghost" onPress={() => router.replace("/class-edit")} />
      </Page>
    );
  }

  if (phase === "done") {
    const next = upcomingClass(added, now);
    const mappedRooms = added.filter((e) => e.status === "mapped" && e.room).map((e) => app.rooms.get(e.room as string));
    const byBuilding = new Map<string, number>();
    for (const room of mappedRooms) if (room) byBuilding.set(room.building, (byBuilding.get(room.building) ?? 0) + 1);
    const showId = [...byBuilding.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const floors = showId ? (app.building?.floors ?? []).filter((f) => f.building === showId) : [];
    return (
      <Page footer={<Button title="Done" icon="check" onPress={() => router.back()} />}>
        <Banner tone="success" title={added.length ? `Added ${added.length} class${added.length === 1 ? "" : "es"}` : "Nothing new to add"}>
          {(added.length
            ? `${mappedRooms.length} ${mappedRooms.length === 1 ? "is" : "are"} on the indoor map, highlighted in violet.`
            : "These classes were already on your schedule.") +
            (added.length && skipped ? ` ${skipped} ${skipped === 1 ? "was" : "were"} already on your schedule.` : "")}
        </Banner>
        {next ? <NextClass up={next} now={now} /> : null}
        {showId && floors.length ? (
          <Card style={{ padding: 0, overflow: "hidden" }}>
            <View style={{ padding: 14, paddingBottom: 6 }}>
              <Txt weight="700">{`Your classrooms in ${app.buildingName(showId)}`}</Txt>
            </View>
            <Isometric floors={floors} nodes={app.nodes} rotation={0} classRooms={app.classRooms} style={{ height: 340 }} />
          </Card>
        ) : null}
        {added.map((e) => (
          <Row key={e.id}>
            <Icon name={e.status === "mapped" ? "pin" : "info"} size={18} color={e.status === "mapped" ? c.violet : c.muted} />
            <Txt style={{ flex: 1 }}>
              {[courseName(e), daysText(e.days), timeRange(e), e.status === "empty" ? "Online / TBA" : (e.number ?? e.roomText)]
                .filter(Boolean).join(" · ")}
            </Txt>
          </Row>
        ))}
      </Page>
    );
  }

  return (
    <Page
      footer={
        <>
          {waiting.length ? (
            <Txt size={13} color={c.amber}>
              {`${waiting.length} class${waiting.length === 1 ? " needs" : "es need"} a room check. Fix ${waiting.length === 1 ? "it" : "them"} or untick ${waiting.length === 1 ? "it" : "them"}.`}
            </Txt>
          ) : null}
          {missingName ? <Txt size={13} color={c.amber}>Enter a course code or title for each selected class.</Txt> : null}
          {badTimes ? <Txt size={13} color={c.amber}>Correct the highlighted times or uncheck those classes.</Txt> : null}
          <Row>
            <Button title="Retake" icon="camera" variant="secondary" onPress={() => setPhase("pick")} />
            <Button
              title={`Add ${ready.length} class${ready.length === 1 ? "" : "es"}`}
              icon="check"
              variant="violet"
              flex
              disabled={!ready.length || waiting.length > 0 || badTimes || missingName}
              onPress={addAll}
            />
          </Row>
        </>
      }
    >
      {preview && <Image source={{ uri: preview }} accessibilityLabel="Schedule photo" resizeMode="contain" style={{ width: "100%", height: 240 }} />}
      {summary ? (
        <Banner tone={summary.confidence === "low" ? "warn" : "info"} title="Check what was read">
          {summary.message}
        </Banner>
      ) : null}
      {items.length === 0 ? <Txt muted>No classes were found in the photo. Try a sharper photo, or add them by hand.</Txt> : null}
      {items.map((it) => (
        <ReviewCard key={it.key} item={it} onUpdate={(patch) => update(it.key, patch)} onRecheck={() => void recheck(it)} />
      ))}
    </Page>
  );
}

function ReviewCard({
  item,
  onUpdate,
  onRecheck,
}: {
  item: ReviewItem;
  onUpdate: (patch: Partial<ReviewItem>) => void;
  onRecheck: () => void;
}) {
  const app = useApp();
  const { c } = app.theme;
  const [editingDetails, setEditingDetails] = useState(false);
  const r = item.reading;
  const room = item.place?.room ? app.rooms.get(item.place.room) : undefined;
  const times = meetingTimes(r);
  const when = [daysText(r.days), times ? timeRange(times) : "Check time"].filter(Boolean).join(" · ") || "No day or time read";
  const updateReading = (change: Partial<ScheduleClassReading>) => onUpdate({ reading: { ...r, ...change } });

  return (
    <Card style={{ opacity: item.include ? 1 : 0.6 }}>
      <Pressable
        onPress={() => onUpdate({ include: !item.include })}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: item.include }}
        accessibilityLabel={`${courseName(r)}, ${when}`}
        style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
      >
        <View
          style={{
            width: 26,
            height: 26,
            borderRadius: 7,
            borderWidth: 2,
            borderColor: item.include ? c.violet : c.lineStrong,
            backgroundColor: item.include ? c.violet : c.surface,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {item.include ? <Icon name="check" size={16} color="#ffffff" strokeWidth={3} /> : null}
        </View>
        <View style={{ flex: 1 }}>
          <Txt weight="700">{courseName(r)}</Txt>
          {r.course && r.title ? <Txt size={13}>{r.title}</Txt> : null}
          <Txt size={13} muted>
            {when}
          </Txt>
        </View>
      </Pressable>

      {item.include ? (
        <View style={{ paddingLeft: 38, gap: 8 }}>
          <Pressable onPress={() => setEditingDetails((value) => !value)} accessibilityRole="button" accessibilityState={{ expanded: editingDetails }}>
            <Txt size={13} weight="700" color={c.violet}>{editingDetails ? "Done editing" : "Edit course, days and times"}</Txt>
          </Pressable>
          {editingDetails ? (
            <>
              <TextField label="Course" value={r.course} maxLength={40} onChangeText={(course) => updateReading({ course })} />
              <TextField label="Title" value={r.title} maxLength={80} onChangeText={(title) => updateReading({ title })} />
              <Row wrap gap={6}>
                {WEEKDAYS.map((day) => (
                  <Chip
                    key={day}
                    label={day}
                    tone={r.days.includes(day) ? "violet" : undefined}
                    onPress={() => updateReading({ days: WEEKDAYS.filter((d) => d === day ? !r.days.includes(d) : r.days.includes(d)) })}
                  />
                ))}
              </Row>
              <Row>
                <TextField label="Starts" value={r.start} onChangeText={(start) => updateReading({ start })} placeholder="9:30 AM" style={{ flex: 1 }} />
                <TextField label="Ends" value={r.end} onChangeText={(end) => updateReading({ end })} placeholder="10:45 AM" style={{ flex: 1 }} />
              </Row>
            </>
          ) : null}
          {!times ? <Txt size={13} color={c.redInk}>Enter a valid time and make sure class ends after it starts.</Txt> : null}
        </View>
      ) : null}

      {item.place ? (
        <Row style={{ paddingLeft: 38 }} gap={6}>
          <Icon name={room ? "pin" : "info"} size={16} color={room ? c.violet : item.place.status === "unmapped" ? c.amber : c.muted} />
          <Txt size={14} color={room ? c.violet : c.ink2} style={{ flex: 1 }}>
            {room
              ? `${roomTitle(room)} · floor ${room.floor}, ${app.buildingName(room.building)}`
              : item.place.status === "empty"
                ? "No room: online or TBA"
                : item.check.message}
          </Txt>
          {item.include && <Button title="Change" small variant="secondary" onPress={() => onUpdate({
            place: null, fix: item.place?.number ?? item.place?.roomText ?? "", error: null,
          })} />}
        </Row>
      ) : item.include ? (
        <View style={{ paddingLeft: 38, gap: 8 }}>
          <Txt size={14} color={c.ink2}>{placeFrom(item.check) ? "Enter the room or leave it blank for online or TBA, then tap Check." : item.check.message}</Txt>
          {!item.busy && item.check.options.length ? (
            <Row wrap gap={8}>
              {item.check.options.map((option) => {
                const opt = app.rooms.get(option);
                return (
                  <Chip
                    key={option}
                    tone="violet"
                    label={opt ? `${roomTitle(opt)} · floor ${opt.floor}` : option}
                    onPress={() => opt && onUpdate({ place: placeFrom(item.check, opt) })}
                  />
                );
              })}
            </Row>
          ) : null}
          <Row style={{ alignItems: "flex-end" }}>
            <TextField
              label="Room number"
              editable={!item.busy}
              value={item.fix}
              onChangeText={(fix) => onUpdate({ fix })}
              placeholder="F1304"
              autoCapitalize="characters"
              autoCorrect={false}
              onSubmitEditing={onRecheck}
              style={{ flex: 1 }}
            />
            <Button title="Check" small variant="secondary" busy={item.busy} onPress={onRecheck} style={{ minHeight: 50 }} />
          </Row>
          {item.error ? (
            <Txt size={13} color={c.redInk}>
              {item.error}
            </Txt>
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}
