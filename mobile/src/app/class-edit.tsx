// Add or edit a class: course, days, times and the room. The server checks
// the room number against the map (it stores nothing); several matches or an
// unknown number need a pick or a fix before the class can be saved.

import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState, type ReactNode } from "react";
import { View } from "react-native";
import { Banner, Button, Card, Chip, Row, Page, TextField, Txt } from "../components/ui";
import { errorText } from "../lib/api";
import { confirmAction, notify } from "../lib/device";
import { roomTitle } from "../lib/geometry";
import {
  formatClock,
  minutesOf,
  newId,
  placeFrom,
  WEEKDAYS,
  type ClassEntry,
  type ClassPlace,
} from "../lib/schedule";
import { parseClock } from "../lib/time";
import type { RoomCheck, Weekday } from "../lib/types";
import { useApp } from "../state/AppState";

const EMPTY_PLACE: ClassPlace = { roomText: "", room: null, number: null, building: null, floor: null, status: "empty" };

export default function ClassEdit() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const app = useApp();
  const router = useRouter();
  const { c } = app.theme;
  const existing = id ? app.classes.find((e) => e.id === id) : undefined;

  const [course, setCourse] = useState(existing?.course ?? "");
  const [title, setTitle] = useState(existing?.title ?? "");
  const [days, setDays] = useState<Weekday[]>(existing?.days ?? []);
  const [start, setStart] = useState(existing?.start ? formatClock(existing.start) : "");
  const [end, setEnd] = useState(existing?.end ? formatClock(existing.end) : "");
  const [roomInput, setRoomInput] = useState(existing?.roomText ?? "");
  const [check, setCheck] = useState<RoomCheck | null>(null);
  const [place, setPlace] = useState<ClassPlace | null>(
    existing
      ? {
          roomText: existing.roomText,
          room: existing.room,
          number: existing.number,
          building: existing.building,
          floor: existing.floor,
          status: existing.status,
        }
      : null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The room text that was last resolved: the saved place, else the last check.
  const resolvedText = place ? place.roomText : (check?.text ?? "");
  const roomChanged = roomInput.trim() !== resolvedText.trim();
  const placeRoom = place?.room ? app.rooms.get(place.room) : undefined;

  const toggleDay = (d: Weekday) => setDays((list) => (list.includes(d) ? list.filter((x) => x !== d) : [...list, d]));

  async function checkRoom(): Promise<ClassPlace | null> {
    const text = roomInput.trim();
    setError(null);
    if (!text) {
      setCheck(null);
      setPlace(EMPTY_PLACE);
      return EMPTY_PLACE;
    }
    setBusy(true);
    try {
      const [result] = await app.api.checkRooms([text], app.campusId);
      setCheck(result);
      const next = placeFrom(result);
      setPlace(next);
      return next;
    } catch (err) {
      setError(errorText(err));
      return null;
    } finally {
      setBusy(false);
    }
  }

  const pick = (roomId: string) => {
    const room = app.rooms.get(roomId);
    if (!check || !room) return;
    setPlace(placeFrom(check, room));
  };

  async function save() {
    setError(null);
    if (!course.trim() && !title.trim()) return setError("Add the course code or the class name.");
    const s = start.trim() ? parseClock(start) : "";
    if (start.trim() && !s) return setError(`"${start.trim()}" is not a time. Write it like 10:00 AM or 14:30.`);
    const e = end.trim() ? parseClock(end) : "";
    if (end.trim() && !e) return setError(`"${end.trim()}" is not a time. Write it like 11:15 AM or 15:45.`);
    if (s && e && (minutesOf(e) ?? 0) <= (minutesOf(s) ?? 0)) return setError("The class has to end after it starts.");

    let where = place;
    if (roomChanged || (!where && !check)) where = await checkRoom();
    else if (!where) return setError("Pick one of the rooms above, or fix the room number.");
    if (!where) return; // the room check shows what to fix

    const entry: ClassEntry = {
      id: existing?.id ?? newId(),
      course: course.trim().slice(0, 40),
      title: title.trim().slice(0, 80),
      days: WEEKDAYS.filter((d) => days.includes(d)),
      start: s,
      end: e,
      ...where,
    };
    app.setClasses((list) => (existing ? list.map((x) => (x.id === existing.id ? entry : x)) : [...list, entry]));
    router.back();
  }

  const remove = () => {
    if (!existing) return;
    confirmAction("Remove this class?", `${existing.course || existing.title} is removed from your schedule.`, "Remove", () => {
      app.setClasses((list) => list.filter((x) => x.id !== existing.id));
      router.back();
    }, true);
  };

  const directions = () => {
    if (!placeRoom) return;
    router.dismissAll();
    router.push(app.goToRoom(placeRoom.id) === "navigate" ? "/navigate" : "/locate");
  };
  const show = () => {
    if (!placeRoom) return;
    const note = app.showRoom(placeRoom.id);
    if (note) return notify("In the other building", note);
    router.dismissAll();
    router.navigate("/map");
  };

  // What the room field means right now.
  let roomStatus: ReactNode = null;
  if (place && !roomChanged) {
    if (place.status === "mapped" && placeRoom) {
      roomStatus = (
        <Banner tone="violet" icon="pin" title={roomTitle(placeRoom)}>
          {`Floor ${placeRoom.floor}, ${app.buildingName(placeRoom.building)}. Highlighted in violet on the map.`}
        </Banner>
      );
    } else if (place.status === "unmapped") {
      roomStatus = (
        <Banner tone="warn" title={place.number ?? place.roomText}>
          {check?.message ??
            `Floor ${place.floor ?? "?"} of ${app.buildingName(place.building)} is not on the indoor map yet. The class is saved without a map highlight.`}
        </Banner>
      );
    } else if (place.status === "empty") {
      roomStatus = <Banner tone="info">No room: online, TBA, or not known yet.</Banner>;
    }
  } else if (check && !roomChanged && !place) {
    roomStatus = (
      <Banner tone={check.status === "ambiguous" ? "warn" : "error"} title="Check the room">
        <Txt size={14} color={c.ink2}>
          {check.message}
        </Txt>
        {check.options.length ? (
          <Row wrap gap={8}>
            {check.options.map((option) => {
              const room = app.rooms.get(option);
              return (
                <Chip
                  key={option}
                  label={room ? `${roomTitle(room)} · floor ${room.floor}` : option}
                  tone="violet"
                  onPress={() => pick(option)}
                />
              );
            })}
          </Row>
        ) : null}
      </Banner>
    );
  }

  return (
    <Page
      footer={
        <Row>
          {existing ? <Button title="Remove" icon="trash" variant="danger" onPress={remove} /> : null}
          <Button title={existing ? "Save" : "Add class"} icon="check" flex busy={busy} onPress={save} />
        </Row>
      }
    >
      <Stack.Screen options={{ title: existing ? "Edit class" : "Add a class" }} />
      <Card>
        <TextField label="Course" value={course} onChangeText={setCourse} placeholder="MAT 206" autoCapitalize="characters" maxLength={40} />
        <TextField label="Class name (optional)" value={title} onChangeText={setTitle} placeholder="Precalculus" maxLength={80} />
      </Card>

      <Card>
        <Txt size={14} weight="600" color={c.ink2}>
          Days
        </Txt>
        <Row wrap gap={8}>
          {WEEKDAYS.map((d) => (
            <Chip key={d} label={d} selected={days.includes(d)} onPress={() => toggleDay(d)} />
          ))}
        </Row>
        <Row style={{ alignItems: "flex-start" }}>
          <TextField label="Starts" value={start} onChangeText={setStart} placeholder="10:00 AM" autoCapitalize="characters" style={{ flex: 1 }} />
          <TextField label="Ends" value={end} onChangeText={setEnd} placeholder="11:15 AM" autoCapitalize="characters" style={{ flex: 1 }} />
        </Row>
        <Txt size={13} muted>
          Like 10:00 AM or 14:30.
        </Txt>
      </Card>

      <Card>
        <TextField
          label="Room"
          value={roomInput}
          onChangeText={setRoomInput}
          placeholder={app.campus?.buildings[0]?.example_room ?? "F1304"}
          autoCapitalize="characters"
          autoCorrect={false}
          returnKeyType="done"
          onSubmitEditing={() => void checkRoom()}
          hint="The room number with its building letter (F1304, S535). Leave it empty for online classes."
        />
        {roomChanged || !place ? (
          <Button title="Check room" icon="search" variant="secondary" small busy={busy} onPress={() => void checkRoom()} />
        ) : null}
        {roomStatus}
        {placeRoom && !roomChanged && existing ? (
          <Row>
            <Button title="Directions" icon="flag" variant="violet" small flex onPress={directions} />
            <Button title="Show on map" icon="plan" variant="secondary" small flex onPress={show} />
          </Row>
        ) : null}
      </Card>

      {error ? <Banner tone="error">{error}</Banner> : null}
    </Page>
  );
}
