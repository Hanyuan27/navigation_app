// Add or edit a professor: name, course, office and office hours. The server
// checks the office against the map like a class room (it stores nothing);
// several matches or an unknown number need a pick or a fix before saving.

import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState, type ReactNode } from "react";
import OfficeHoursFields, { fromDrafts, toDrafts, type SlotDraft } from "../components/OfficeHoursFields";
import { Banner, Button, Card, Chip, Page, Row, TextField, Txt } from "../components/ui";
import { errorText } from "../lib/api";
import { confirmAction, notify } from "../lib/device";
import { roomTitle } from "../lib/geometry";
import { professorName, type ProfessorEntry } from "../lib/professors";
import { newId, placeFrom, type ClassPlace } from "../lib/schedule";
import type { RoomCheck } from "../lib/types";
import { useApp } from "../state/AppState";

const EMPTY_PLACE: ClassPlace = { roomText: "", room: null, number: null, building: null, floor: null, status: "empty" };
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export default function ProfessorEdit() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const app = useApp();
  const router = useRouter();
  const { c } = app.theme;
  const existing = id ? app.professors.find((p) => p.id === id) : undefined;

  const [name, setName] = useState(existing?.name ?? "");
  const [course, setCourse] = useState(existing?.course ?? "");
  const [drafts, setDrafts] = useState<SlotDraft[]>(() => toDrafts(existing?.hours ?? []));
  const [email, setEmail] = useState(existing?.email ?? "");
  const [note, setNote] = useState(existing?.note ?? "");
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

  // The office text that was last resolved: the saved place, else the last check.
  const resolvedText = place ? place.roomText : (check?.text ?? "");
  const roomChanged = roomInput.trim() !== resolvedText.trim();
  const placeRoom = place?.room ? app.rooms.get(place.room) : undefined;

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
    if (!name.trim() && !course.trim()) return setError("Add the professor's name or the course.");
    const { hours, error: hoursError } = fromDrafts(drafts);
    if (hoursError) return setError(hoursError);
    if (email.trim() && !EMAIL.test(email.trim())) return setError("Check the email address, or leave it empty.");

    let where = place;
    if (roomChanged || (!where && !check)) where = await checkRoom();
    else if (!where) return setError("Pick one of the rooms above, or fix the office number.");
    if (!where) return; // the office check shows what to fix

    const entry: ProfessorEntry = {
      id: existing?.id ?? newId(),
      name: name.trim().slice(0, 80),
      course: course.trim().slice(0, 40),
      email: email.trim().slice(0, 120),
      hours,
      note: note.trim().slice(0, 160),
      ...where,
    };
    app.setProfessors((list) => (existing ? list.map((x) => (x.id === existing.id ? entry : x)) : [...list, entry]));
    router.back();
  }

  const remove = () => {
    if (!existing) return;
    confirmAction("Remove this professor?", `${professorName(existing)} is removed from your list.`, "Remove", () => {
      app.setProfessors((list) => list.filter((x) => x.id !== existing.id));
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

  // What the office field means right now.
  let roomStatus: ReactNode = null;
  if (place && !roomChanged) {
    if (place.status === "mapped" && placeRoom) {
      roomStatus = (
        <Banner tone="teal" icon="pin" title={roomTitle(placeRoom)}>
          {`Floor ${placeRoom.floor}, ${app.buildingName(placeRoom.building)}. Marked in teal on the map.`}
        </Banner>
      );
    } else if (place.status === "unmapped") {
      roomStatus = (
        <Banner tone="warn" title={place.number ?? place.roomText}>
          {check?.message ??
            `Floor ${place.floor ?? "?"} of ${app.buildingName(place.building)} is not on the indoor map yet. The professor is saved without a map mark.`}
        </Banner>
      );
    } else if (place.status === "empty") {
      roomStatus = <Banner tone="info">No office: online office hours only, or not known yet.</Banner>;
    }
  } else if (check && !roomChanged && !place) {
    roomStatus = (
      <Banner tone={check.status === "ambiguous" ? "warn" : "error"} title="Check the office">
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
                  tone="teal"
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
          <Button title={existing ? "Save" : "Add professor"} icon="check" variant="teal" flex busy={busy} onPress={save} />
        </Row>
      }
    >
      <Stack.Screen options={{ title: existing ? "Edit professor" : "Add a professor" }} />
      <Card>
        <TextField label="Name" value={name} onChangeText={setName} placeholder="Dr. Ana Ruiz" autoCapitalize="words" maxLength={80} />
        <TextField label="Course (optional)" value={course} onChangeText={setCourse} placeholder="MAT 206" autoCapitalize="characters" maxLength={40} />
      </Card>

      <Card>
        <TextField
          label="Office"
          value={roomInput}
          onChangeText={setRoomInput}
          placeholder={app.campus?.buildings[0]?.example_room ?? "F1304"}
          autoCapitalize="characters"
          autoCorrect={false}
          returnKeyType="done"
          onSubmitEditing={() => void checkRoom()}
          hint="The office number with its building letter (F1205, S710). Leave it empty when office hours are online."
        />
        {roomChanged || !place ? (
          <Button title="Check office" icon="search" variant="secondary" small busy={busy} onPress={() => void checkRoom()} />
        ) : null}
        {roomStatus}
        {placeRoom && !roomChanged && existing ? (
          <Row>
            <Button title="Directions" icon="flag" variant="teal" small flex onPress={directions} />
            <Button title="Show on map" icon="plan" variant="secondary" small flex onPress={show} />
          </Row>
        ) : null}
      </Card>

      <Card>
        <OfficeHoursFields drafts={drafts} onChange={setDrafts} />
        <Txt size={13} muted>
          Like 2:00 PM or 14:00. Pick the days for each time.
        </Txt>
      </Card>

      <Card>
        <TextField
          label="Email (optional)"
          value={email}
          onChangeText={setEmail}
          placeholder="name@bmcc.cuny.edu"
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={120}
        />
        <TextField label="Note (optional)" value={note} onChangeText={setNote} placeholder="Also by appointment" maxLength={160} />
      </Card>

      {error ? <Banner tone="error">{error}</Banner> : null}
    </Page>
  );
}
