// Import professors from a syllabus photo: the server asks OpenAI to read each
// instructor's name, office and office hours, and checks every office against
// the map; the user reviews every professor (and fixes offices or times that
// need it) before anything is saved on the phone.

import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Image, Pressable, View } from "react-native";
import Icon from "../components/Icon";
import Isometric from "../components/Isometric";
import NextOfficeHours from "../components/NextOfficeHours";
import OfficeHoursFields, { fromDrafts, toDrafts, type SlotDraft } from "../components/OfficeHoursFields";
import { Banner, Button, Card, Chip, IconBubble, Page, Row, TextField, Txt } from "../components/ui";
import { useNow } from "../components/useNow";
import { errorText } from "../lib/api";
import { roomTitle } from "../lib/geometry";
import { pickPhoto, type PhotoSource } from "../lib/photo";
import { professorName, sameProfessor, slotText, upcomingOfficeHours, type ProfessorEntry } from "../lib/professors";
import { newId, placeFrom, roomText, type ClassPlace } from "../lib/schedule";
import type { RoomCheck } from "../lib/types";
import { useApp, useHealthOnFocus } from "../state/AppState";

interface ReviewItem {
  key: string;
  name: string;
  email: string;
  note: string;
  drafts: SlotDraft[];
  check: RoomCheck;
  place: ClassPlace | null;
  include: boolean;
  fix: string;
  busy: boolean;
  error: string | null;
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const badEmail = (email: string) => !!email.trim() && !EMAIL.test(email.trim());

export default function SyllabusImport() {
  const app = useApp();
  const router = useRouter();
  const { c } = app.theme;
  const now = useNow();
  const [phase, setPhase] = useState<"pick" | "review" | "done">("pick");
  const [preview, setPreview] = useState<string | null>(null);
  const [photoProgress, setPhotoProgress] = useState<"picking" | "reading" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<{ message: string; confidence: string; course: string; title: string } | null>(null);
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [saved, setSaved] = useState<ProfessorEntry[]>([]);
  const [counts, setCounts] = useState({ added: 0, updated: 0 });
  useHealthOnFocus();

  const course = summary?.course.trim() ?? "";
  const reading = app.syllabusPhoto;

  async function read(source: PhotoSource) {
    if (photoProgress || !reading?.available) return;
    setError(null);
    setPhotoProgress("picking");
    try {
      const photo = await pickPhoto(source, 2048);
      if (!photo) return;
      setPhotoProgress("reading");
      const result = await app.api.readSyllabus(photo.base64, photo.mediaType);
      setPreview(photo.uri);
      setSummary({ message: result.message, confidence: result.confidence, course: result.course, title: result.title });
      setItems(
        result.instructors.map((instructor, i) => ({
          key: String(i),
          name: instructor.name,
          email: instructor.email,
          note: instructor.hours_note,
          drafts: toDrafts(instructor.hours),
          check: instructor.office,
          place: placeFrom(instructor.office),
          include: true,
          fix: instructor.office.number ?? instructor.office.text,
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
    if (item.busy) return;
    update(item.key, { busy: true, error: null });
    try {
      const [result] = await app.api.checkRooms([item.fix.trim()], app.campusId);
      update(item.key, { check: result, place: placeFrom(result), busy: false });
    } catch (err) {
      update(item.key, { busy: false, error: errorText(err) });
    }
  }

  const chosen = items.filter((it) => it.include);
  const waiting = chosen.filter((it) => !it.place);
  const badTimes = chosen.some((it) => fromDrafts(it.drafts).error !== null);
  const badEmails = chosen.some((it) => badEmail(it.email));
  const missingName = chosen.some((it) => !it.name.trim() && !course);
  const ready = chosen.filter(
    (it) => it.place && fromDrafts(it.drafts).error === null && !badEmail(it.email) && (it.name.trim() || course),
  );

  // The same professor for the same course again (a newer syllabus) replaces the old entry.
  function addAll() {
    let list = app.professors;
    const done: ProfessorEntry[] = [];
    let added = 0;
    let updated = 0;
    for (const item of ready) {
      if (!item.place) continue;
      const entry: ProfessorEntry = {
        id: newId(),
        name: item.name.trim().slice(0, 80),
        course: course.slice(0, 40),
        email: item.email.trim().slice(0, 120),
        hours: fromDrafts(item.drafts).hours,
        note: item.note.trim().slice(0, 160),
        ...item.place,
      };
      const old = list.find((p) => sameProfessor(p, entry));
      if (old) {
        const next = { ...entry, id: old.id };
        list = list.map((p) => (p.id === old.id ? next : p));
        done.push(next);
        updated++;
      } else {
        list = [...list, entry];
        done.push(entry);
        added++;
      }
    }
    app.setProfessors(list);
    setSaved(done);
    setCounts({ added, updated });
    setPhase("done");
  }

  if (phase === "pick") {
    return (
      <Page>
        <Card>
          <Row style={{ alignItems: "flex-start" }}>
            <IconBubble name="user" tone="teal" />
            <View style={{ flex: 1, gap: 4 }}>
              <Txt size={18} weight="700">
                Photo of a syllabus
              </Txt>
              <Txt size={14} color={c.ink2}>
                Take a photo of the page with your professor&apos;s name, office and office hours (usually the first page).
                IndoorNav reads them, checks each office against the map, and you review everything before it is saved.
              </Txt>
            </View>
          </Row>
          {photoProgress === "reading" ? (
            <Row style={{ paddingVertical: 12 }} gap={12}>
              <ActivityIndicator color={c.teal} />
              <Txt color={c.ink2}>Reading the syllabus… this can take up to a minute.</Txt>
            </Row>
          ) : (
            <Row>
              <Button title="Take photo" icon="camera" variant="teal" small flex onPress={() => void read("camera")} disabled={!reading?.available || photoProgress !== null} />
              <Button title="Choose photo" icon="image" variant="secondary" small flex onPress={() => void read("library")} disabled={!reading?.available || photoProgress !== null} />
            </Row>
          )}
        </Card>
        {reading && !reading.available ? (
          <Banner tone="warn" title="Syllabus reading is off">
            {`${reading.reason ?? "Syllabus photos are unavailable on this server."} You can add professors by hand.`}
          </Banner>
        ) : null}
        {!reading ? <Txt size={13} muted>Checking whether the server can read syllabus photos…</Txt> : null}
        {error ? <Banner tone="error">{error}</Banner> : null}
        <Txt size={13} muted>
          The photo goes to the IndoorNav server, which asks OpenAI to read it. Nothing is stored there; your professors
          are saved on this phone only. A PDF syllabus can be scanned in the web app.
        </Txt>
        <Button title="Add a professor by hand" icon="edit" variant="ghost" onPress={() => router.replace("/professor-edit")} />
      </Page>
    );
  }

  if (phase === "done") {
    const next = upcomingOfficeHours(saved, now);
    const offices = saved.flatMap((e) => {
      const room = e.room ? app.rooms.get(e.room) : undefined;
      return room ? [room] : [];
    });
    const byBuilding = new Map<string, number>();
    for (const room of offices) byBuilding.set(room.building, (byBuilding.get(room.building) ?? 0) + 1);
    const showId = [...byBuilding.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const floors = showId ? (app.building?.floors ?? []).filter((f) => f.building === showId) : [];
    const { added, updated } = counts;
    const title = added
      ? `Added ${added} professor${added === 1 ? "" : "s"}`
      : updated
        ? `Updated ${updated} professor${updated === 1 ? "" : "s"}`
        : "Nothing to add";
    const text = [
      added && updated ? `Updated ${updated} already on your list.` : "",
      offices.length
        ? `${offices.length === 1 ? "The office is" : `${offices.length} offices are`} marked in teal on the map.`
        : saved.length
          ? "No office is on the indoor map yet."
          : "",
    ]
      .filter(Boolean)
      .join(" ");
    return (
      <Page footer={<Button title="Done" icon="check" variant="teal" onPress={() => router.back()} />}>
        <Banner tone="success" title={title}>
          {text || "No professor was selected."}
        </Banner>
        {next ? <NextOfficeHours up={next} now={now} /> : null}
        {showId && floors.length ? (
          <Card style={{ padding: 0, overflow: "hidden" }}>
            <View style={{ padding: 14, paddingBottom: 6 }}>
              <Txt weight="700">{`Your professors' offices in ${app.buildingName(showId)}`}</Txt>
            </View>
            <Isometric
              floors={floors}
              nodes={app.nodes}
              rotation={0}
              classRooms={app.classRooms}
              officeRooms={app.officeRooms}
              style={{ height: 340 }}
            />
          </Card>
        ) : null}
        {saved.map((e) => (
          <Row key={e.id} style={{ alignItems: "flex-start" }}>
            <Icon name={e.room ? "pin" : "info"} size={18} color={e.room ? c.teal : c.muted} />
            <Txt style={{ flex: 1 }}>
              {[
                professorName(e),
                e.status === "empty" && !e.roomText ? "No office" : roomText(e, app.rooms),
                e.hours.length ? e.hours.map(slotText).join("; ") : "No office hours",
              ].join(" · ")}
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
              {`${waiting.length} professor${waiting.length === 1 ? " needs" : "s need"} an office check. Fix ${waiting.length === 1 ? "it" : "them"} or untick ${waiting.length === 1 ? "it" : "them"}.`}
            </Txt>
          ) : null}
          {missingName ? <Txt size={13} color={c.amber}>Enter a name for each selected professor.</Txt> : null}
          {badTimes ? <Txt size={13} color={c.amber}>Correct the office hours marked in red, or untick those professors.</Txt> : null}
          {badEmails ? <Txt size={13} color={c.amber}>Correct the email addresses marked in red, or clear them.</Txt> : null}
          <Row>
            <Button title="Retake" icon="camera" variant="secondary" onPress={() => setPhase("pick")} />
            <Button
              title={`Add ${ready.length} professor${ready.length === 1 ? "" : "s"}`}
              icon="check"
              variant="teal"
              flex
              disabled={!ready.length || waiting.length > 0 || badTimes || badEmails || missingName}
              onPress={addAll}
            />
          </Row>
        </>
      }
    >
      {preview && <Image source={{ uri: preview }} accessibilityLabel="Syllabus photo" resizeMode="contain" style={{ width: "100%", height: 240 }} />}
      {summary ? (
        <Banner tone={summary.confidence === "low" ? "warn" : "info"} title="Check what was read">
          {summary.message}
        </Banner>
      ) : null}
      {summary && (summary.course || summary.title) ? (
        <Row gap={6}>
          <Icon name="calendar" size={16} color={c.ink2} />
          <Txt size={14} weight="600" color={c.ink2} style={{ flex: 1 }}>
            {[summary.course, summary.title].filter(Boolean).join(" · ")}
          </Txt>
        </Row>
      ) : null}
      {items.length === 0 ? (
        <Txt muted>No professor was found in the photo. Try a sharper photo of the page with the office hours, or add them by hand.</Txt>
      ) : null}
      {items.map((it) => (
        <ReviewCard key={it.key} item={it} course={course} onUpdate={(patch) => update(it.key, patch)} onRecheck={() => void recheck(it)} />
      ))}
    </Page>
  );
}

function ReviewCard({
  item,
  course,
  onUpdate,
  onRecheck,
}: {
  item: ReviewItem;
  course: string;
  onUpdate: (patch: Partial<ReviewItem>) => void;
  onRecheck: () => void;
}) {
  const app = useApp();
  const { c } = app.theme;
  const [editing, setEditing] = useState(false);
  const room = item.place?.room ? app.rooms.get(item.place.room) : undefined;
  const { hours, error: timeError } = fromDrafts(item.drafts);
  const label = professorName({ name: item.name.trim(), course });
  const when = timeError ? "Check the office hours" : hours.length ? hours.map(slotText).join("; ") : "No office hours read";
  const emailWrong = badEmail(item.email);

  return (
    <Card style={{ opacity: item.include ? 1 : 0.6 }}>
      <Pressable
        onPress={() => onUpdate({ include: !item.include })}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: item.include }}
        accessibilityLabel={`${label}, ${when}`}
        style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
      >
        <View
          style={{
            width: 26,
            height: 26,
            borderRadius: 7,
            borderWidth: 2,
            borderColor: item.include ? c.teal : c.lineStrong,
            backgroundColor: item.include ? c.teal : c.surface,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {item.include ? <Icon name="check" size={16} color="#ffffff" strokeWidth={3} /> : null}
        </View>
        <View style={{ flex: 1 }}>
          <Txt weight="700">{label}</Txt>
          {item.email ? <Txt size={13}>{item.email}</Txt> : null}
          <Txt size={13} muted>
            {when}
          </Txt>
          {item.note ? (
            <Txt size={13} muted>
              {item.note}
            </Txt>
          ) : null}
        </View>
      </Pressable>

      {item.include ? (
        <View style={{ paddingLeft: 38, gap: 8 }}>
          <Pressable
            onPress={() => setEditing((value) => !value)}
            accessibilityRole="button"
            accessibilityLabel={editing ? `Done editing ${label}` : `Edit ${label}: name, email and office hours`}
            accessibilityState={{ expanded: editing }}
          >
            <Txt size={13} weight="700" color={c.tealInk}>
              {editing ? "Done editing" : "Edit name, email and office hours"}
            </Txt>
          </Pressable>
          {editing ? (
            <>
              <TextField label="Name" value={item.name} maxLength={80} autoCapitalize="words" onChangeText={(name) => onUpdate({ name })} />
              <TextField
                label="Email"
                value={item.email}
                maxLength={120}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                onChangeText={(email) => onUpdate({ email })}
              />
              <OfficeHoursFields drafts={item.drafts} onChange={(drafts) => onUpdate({ drafts })} />
              <TextField label="Note" value={item.note} maxLength={160} placeholder="Also by appointment" onChangeText={(note) => onUpdate({ note })} />
            </>
          ) : null}
          {timeError ? <Txt size={13} color={c.redInk}>{timeError}</Txt> : null}
          {emailWrong ? <Txt size={13} color={c.redInk}>Check the email address, or clear it.</Txt> : null}
        </View>
      ) : null}

      {item.place ? (
        <Row style={{ paddingLeft: 38 }} gap={6}>
          <Icon name={room ? "pin" : "info"} size={16} color={room ? c.teal : item.place.status === "unmapped" ? c.amber : c.muted} />
          <Txt size={14} color={room ? c.tealInk : c.ink2} style={{ flex: 1 }}>
            {room
              ? `${roomTitle(room)} · floor ${room.floor}, ${app.buildingName(room.building)}`
              : item.place.status === "empty"
                ? "No office given"
                : item.check.message}
          </Txt>
          {item.include && (
            <Button
              title="Change"
              small
              variant="secondary"
              onPress={() => onUpdate({ place: null, fix: item.place?.number ?? item.place?.roomText ?? "", error: null })}
            />
          )}
        </Row>
      ) : item.include ? (
        <View style={{ paddingLeft: 38, gap: 8 }}>
          <Txt size={14} color={c.ink2}>
            {placeFrom(item.check) ? "Enter the office, or leave it blank when there is none, then tap Check." : item.check.message}
          </Txt>
          {!item.busy && item.check.options.length ? (
            <Row wrap gap={8}>
              {item.check.options.map((option) => {
                const opt = app.rooms.get(option);
                return (
                  <Chip
                    key={option}
                    tone="teal"
                    label={opt ? `${roomTitle(opt)} · floor ${opt.floor}` : option}
                    onPress={() => opt && onUpdate({ place: placeFrom(item.check, opt) })}
                  />
                );
              })}
            </Row>
          ) : null}
          <Row style={{ alignItems: "flex-end" }}>
            <TextField
              label="Office"
              editable={!item.busy}
              value={item.fix}
              onChangeText={(fix) => onUpdate({ fix })}
              placeholder="F1205"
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
