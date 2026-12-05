import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api/client";
import type { Campus, Health, Room, RoomCheck, ScheduleImport, Weekday } from "../types";
import { roomTitle } from "../lib/geometry";
import { photoToJpegBase64 } from "../lib/media";
import {
  byDay,
  courseName,
  DAY_NAMES,
  daysText,
  formatClock,
  newId,
  placeFrom,
  roomText,
  timeRange,
  upcomingClass,
  whenText,
  WEEKDAYS,
  type ClassEntry,
  type ClassPlace,
  type Upcoming,
} from "../lib/schedule";
import Icon from "./Icon";

// My classes: the user's schedule, each class bound to its room. Class rooms are
// highlighted on both maps and are one tap from a route. Classes are typed in or
// read from a photo of the schedule (OpenAI, then the user reviews them), and the
// schedule is saved in this browser only.

interface Props {
  campus: Campus;
  rooms: Map<string, Room>;
  health: Health | null;
  startBuilding: string | null;
  classes: ClassEntry[];
  onChange: (classes: ClassEntry[]) => void;
  onGo: (roomId: string) => void; // route to the class room
  onShow: (roomId: string) => string | null; // show it on the map; a note when that is not possible
}

interface ReviewItem {
  key: string;
  entry: ClassEntry;
  issue: RoomCheck | null;
  include: boolean;
}

type Mode =
  | { kind: "list" }
  | { kind: "form"; entry: ClassEntry | null }
  | { kind: "review"; preview: string; result: ScheduleImport; items: ReviewItem[] };

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Where the class is, without its room: "floor 13 · Fiterman Hall", "floor 7 · Main Building · not on the map yet". */
function whereText(entry: ClassPlace, campus: Campus): string {
  if (entry.status === "empty") return "no room on the map";
  const building = campus.buildings.find((b) => b.id === entry.building)?.name ?? (entry.building ? `Building ${entry.building}` : "");
  const parts = [entry.floor !== null ? `floor ${entry.floor}` : "", building].filter(Boolean);
  return parts.join(" · ") + (entry.status === "unmapped" ? " · not on the map yet" : "");
}

/** "F1304 · floor 13 · Fiterman Hall", "Online · no room on the map". */
function placeText(entry: ClassPlace, rooms: Map<string, Room>, campus: Campus): string {
  if (entry.status === "empty" && !entry.roomText) return "No room";
  return `${roomText(entry, rooms)} · ${whereText(entry, campus)}`;
}

function sameClass(a: ClassEntry, b: ClassEntry): boolean {
  return (
    courseName(a).trim().toLowerCase() === courseName(b).trim().toLowerCase() &&
    a.end === b.end &&
    a.start === b.start &&
    a.days.join() === b.days.join() &&
    (a.room ?? a.roomText) === (b.room ?? b.roomText)
  );
}

/** What the room check found, with the rooms to pick from when it found several or a near miss. */
function RoomIssue({ check, rooms, onPick }: { check: RoomCheck; rooms: Map<string, Room>; onPick: (room: Room) => void }) {
  const options = check.options.map((id) => rooms.get(id)).filter((r): r is Room => r !== undefined);
  return (
    <div className={`result-card tone-${check.status === "invalid" ? "error" : "warn"}`} role="status" aria-live="polite">
      <p className="result-message">{check.message}</p>
      {options.length > 0 && (
        <div className="chips" aria-label="Pick the room">
          {options.map((r) => (
            <button key={r.id} type="button" className="chip" onClick={() => onPick(r)}>
              {roomTitle(r)} · floor {r.floor}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface FormProps {
  initial: ClassEntry | null;
  rooms: Map<string, Room>;
  example: string;
  onSave: (entry: ClassEntry) => void;
  issue?: RoomCheck | null;
  onRemove?: (entry: ClassEntry) => void;
  onCancel: () => void;
}

function ClassForm({ initial, issue, rooms, example, onSave, onRemove, onCancel }: FormProps) {
  const initialRoom = initial ? (initial.number ?? initial.roomText) : "";
  const [course, setCourse] = useState(initial?.course ?? "");
  const [title, setTitle] = useState(initial?.title ?? "");
  const [days, setDays] = useState<Weekday[]>(initial?.days ?? []);
  const [start, setStart] = useState(initial?.start ?? "");
  const [end, setEnd] = useState(initial?.end ?? "");
  const [room, setRoom] = useState(initialRoom);
  const [check, setCheck] = useState<RoomCheck | null>(issue ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleDay = (day: Weekday) =>
    setDays((list) => WEEKDAYS.filter((d) => (d === day ? !list.includes(d) : list.includes(d))));

  const save = (place: ClassPlace) =>
    onSave({ ...place, id: initial?.id ?? newId(), course: course.trim(), title: title.trim(), days, start, end });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!course.trim() && !title.trim()) return setError("Give the course code or its title.");
    if (start && end && end <= start) return setError("The class has to end after it starts.");
    if (initial && !issue && room.trim() === initialRoom) return save(initial); // same room: keep it as it was matched
    setBusy(true);
    try {
      const [result] = await api.checkRooms([room.trim()]);
      const place = placeFrom(result);
      if (place) save(place);
      else setCheck(result);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="class-form" onSubmit={(e) => void submit(e)} aria-label={initial ? `Edit ${courseName(initial)}` : "Add a class"}>
      <div className="field-grid">
        <label className="field">
          <span className="field-label">Course</span>
          <input value={course} onChange={(e) => setCourse(e.target.value)} placeholder="e.g. MAT 206" maxLength={40} autoComplete="off" autoFocus />
        </label>
        <label className="field">
          <span className="field-label">
            Title <span className="muted">(optional)</span>
          </span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Precalculus" maxLength={80} autoComplete="off" />
        </label>
      </div>

      <fieldset className="field day-field">
        <legend className="field-label">Days</legend>
        <div className="day-toggles">
          {WEEKDAYS.map((d) => (
            <button
              key={d}
              type="button"
              className="day-toggle"
              aria-pressed={days.includes(d)}
              aria-label={DAY_NAMES[d]}
              onClick={() => toggleDay(d)}
            >
              {d}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="field-grid">
        <label className="field">
          <span className="field-label">Starts</span>
          <input type="time" value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Ends</span>
          <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
        </label>
      </div>

      <label className="field">
        <span className="field-label">Room</span>
        <span className="input-wrap">
          <Icon name="door" />
          <input
            className="room-field"
            value={room}
            onChange={(e) => {
              setRoom(e.target.value);
              setCheck(null);
            }}
            placeholder={`e.g. ${example} · leave empty for online`}
            maxLength={60}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
          />
        </span>
      </label>

      {check && (course.trim() || title.trim()) && !(start && end && end <= start) && <RoomIssue check={check} rooms={rooms} onPick={(r) => save(placeFrom(check, r)!)} />}
      {error && (
        <p className="status-line error" role="alert">
          <Icon name="alert" size={16} />
          <span>{error}</span>
        </p>
      )}

      <div className="schedule-actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Checking the room…" : initial ? (onRemove ? "Save changes" : "Apply corrections") : "Add class"}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        {initial && onRemove && (
          <button type="button" className="link danger push-right" onClick={() => onRemove(initial)}>
            Remove class
          </button>
        )}
      </div>
    </form>
  );
}

interface ReviewProps {
  result: ScheduleImport;
  items: ReviewItem[];
  rooms: Map<string, Room>;
  campus: Campus;
  onItems: (items: ReviewItem[]) => void;
  onAdd: (entries: ClassEntry[]) => void;
  onCancel: () => void;
}

function ImportReview({ result, items, rooms, campus, onItems, onAdd, onCancel }: ReviewProps) {
  const [editing, setEditing] = useState<string | null>(null);
  const update = (key: string, change: Partial<ReviewItem>) =>
    onItems(items.map((i) => (i.key === key ? { ...i, ...change } : i)));
  const ready = items.filter((i) => i.include && !i.issue);
  const invalid = ready.some(({ entry }) => entry.start && entry.end && entry.end <= entry.start);

  return (
    <div className="review">
      <p className={`status-line${result.confidence === "low" ? " warn" : ""}`} role="status">
        <Icon name={result.classes.length ? "check" : "alert"} size={16} />
        <span>{result.message}</span>
      </p>
      {items.length > 0 && (
        <ul className="review-list" aria-label="Classes read from the photo">
          {items.map((item) => {
            const { entry, issue } = item;
            const badTime = entry.start && entry.end && entry.end <= entry.start;
            return (
              <li key={item.key} className={`review-item${issue || badTime ? " needs-room" : ""}`}>
                {editing === item.key ? (
                  <ClassForm
                    initial={entry}
                    issue={issue}
                    rooms={rooms}
                    example="F501"
                    onSave={(corrected) => {
                      update(item.key, { entry: corrected, issue: null, include: true });
                      setEditing(null);
                    }}
                    onCancel={() => setEditing(null)}
                  />
                ) : (
                  <>
                    <label className="review-check">
                      <input type="checkbox" checked={item.include} disabled={!!issue || editing !== null}
                        onChange={(e) => update(item.key, { include: e.target.checked })} />
                      <span className="class-name">
                        <strong>{courseName(entry)}</strong>
                        {entry.course && entry.title && <span>{entry.title}</span>}
                      </span>
                    </label>
                    <span className="review-meta">
                      {daysText(entry.days) || "No days read"} · {timeRange(entry) || "no time read"}
                    </span>
                    {badTime && <span role="alert">Correct the end time or uncheck this class.</span>}
                    {issue ? (
                      <span role="status">{issue.message} This class will be skipped until corrected.</span>
                    ) : (
                      <span className={`room-line ${entry.status}`}>{placeText(entry, rooms, campus)}</span>
                    )}
                    <button type="button" className="btn btn-secondary" disabled={editing !== null}
                      onClick={() => setEditing(item.key)}>Edit class and room</button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div className="schedule-actions">
        <button type="button" className="btn btn-primary" disabled={!ready.length || invalid || editing !== null} onClick={() => onAdd(ready.map((i) => i.entry))}>
          <Icon name="plus" />
          Add {ready.length} class{ready.length === 1 ? "" : "es"}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

interface NextProps {
  up: Upcoming;
  now: Date;
  place: string;
  onGo: (roomId: string) => void;
  onShow: (roomId: string) => void;
}

function NextClass({ up, now, place, onGo, onShow }: NextProps) {
  const entry = up.entry;
  return (
    <div className="next-class" role="group" aria-label={up.inProgress ? "Class now" : "Next class"}>
      <span className="next-when">
        <Icon name="calendar" size={14} />
        {up.inProgress ? "Class now" : "Next class"} · {whenText(up, now)}
      </span>
      <span className="next-course">
        <strong>{courseName(entry)}</strong>
        {entry.course && entry.title && <span> {entry.title}</span>}
      </span>
      <span className="next-room">
        <Icon name="door" size={14} />
        {place}
      </span>
      {entry.room && (
        <div className="next-actions">
          <button type="button" className="btn btn-primary" onClick={() => onGo(entry.room!)}>
            <Icon name="flag" /> Directions
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => onShow(entry.room!)}>
            <Icon name="pin" /> Show on map
          </button>
        </div>
      )}
    </div>
  );
}

export default function SchedulePanel({ campus, rooms, health, startBuilding, classes, onChange, onGo, onShow }: Props) {
  const [mode, setMode] = useState<Mode>({ kind: "list" });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [removed, setRemoved] = useState<ClassEntry | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const photoStatus = health?.schedule_photo ?? health?.agent;
  const photoReady = photoStatus?.available ?? false;
  const example = campus.buildings.find((b) => b.example_room)?.example_room ?? "F1301";
  const up = upcomingClass(classes, now);
  const placeOf = (entry: ClassEntry) => placeText(entry, rooms, campus);

  const clearNotes = () => {
    setError(null);
    setNote(null);
    setRemoved(null);
  };

  const save = (entry: ClassEntry) => {
    onChange(classes.some((c) => c.id === entry.id) ? classes.map((c) => (c.id === entry.id ? entry : c)) : [...classes, entry]);
    setMode({ kind: "list" });
  };

  const remove = (entry: ClassEntry) => {
    onChange(classes.filter((c) => c.id !== entry.id));
    setRemoved(entry);
    setMode({ kind: "list" });
  };

  const show = (roomId: string) => setNote(onShow(roomId));

  const readPhoto = async (file?: File) => {
    if (!file || busy || !photoReady) return;
    clearNotes();
    setBusy("Reading your schedule with OpenAI…");
    try {
      const image = await photoToJpegBase64(file, 2048);
      const result = await api.readSchedule(image, "image/jpeg");
      const items = result.classes.map(({ room, ...reading }): ReviewItem => {
        const place = placeFrom(room);
        const id = newId();
        return {
          key: id,
          entry: {
            id, ...reading,
            ...(place ?? { roomText: room.text, room: null, number: null, building: null, floor: null, status: "empty" }),
          },
          issue: place ? null : room,
          include: !!place,
        };
      });
      setMode({ kind: "review", preview: `data:image/jpeg;base64,${image}`, result, items });
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(null);
    }
  };

  const addImported = (entries: ClassEntry[]) => {
    const fresh: ClassEntry[] = [];
    for (const entry of entries) {
      if (![...classes, ...fresh].some((c) => sameClass(c, entry))) fresh.push(entry);
    }
    onChange([...classes, ...fresh]);
    setMode({ kind: "list" });
    const next = upcomingClass(fresh, now)?.entry;
    const classroom = next?.room ? rooms.get(next.room) : undefined;
    if (classroom && classroom.building === startBuilding) onGo(classroom.id);
    const skipped = entries.length - fresh.length;
    setNote(
      `Added ${fresh.length} class${fresh.length === 1 ? "" : "es"}${skipped ? ` (${skipped} already on your schedule)` : ""}. ` +
        "Their rooms are highlighted on the map.",
    );
  };

  const mappedCount = classes.filter((c) => c.room).length;

  return (
    <section className="step-card schedule" aria-labelledby="schedule-title">
      <header className="step-head">
        <span className="step-badge" aria-hidden>
          <Icon name="calendar" size={15} />
        </span>
        <div className="step-titles">
          <h2 id="schedule-title">My classes</h2>
          <p className="step-sub">
            {classes.length
              ? `${classes.length} class${classes.length === 1 ? "" : "es"} · ${mappedCount} room${mappedCount === 1 ? "" : "s"} highlighted on the map`
              : "Add your schedule to see your classrooms on the map"}
          </p>
        </div>
        {mode.kind === "list" && classes.length > 0 && (
          <button
            type="button"
            className="link"
            disabled={!!busy}
            onClick={() => {
              clearNotes();
              setMode({ kind: "form", entry: null });
            }}
          >
            Add
          </button>
        )}
      </header>

      <div className="step-body">
        {mode.kind === "form" && (
          <ClassForm
            key={mode.entry?.id ?? "new"}
            initial={mode.entry}
            rooms={rooms}
            example={example}
            onSave={save}
            onRemove={remove}
            onCancel={() => setMode({ kind: "list" })}
          />
        )}

        {mode.kind === "review" && (
          <>
            <details>
              <summary>View schedule photo</summary>
              <div style={{ overflow: "auto", maxHeight: "50vh" }}>
                <img src={mode.preview} alt="Uploaded schedule for comparison" style={{ maxWidth: "none" }} />
              </div>
            </details>
            <ImportReview
              result={mode.result}
              items={mode.items}
              rooms={rooms}
              campus={campus}
              onItems={(items) => setMode({ ...mode, items })}
              onAdd={addImported}
              onCancel={() => setMode({ kind: "list" })}
            />
          </>
        )}

        {mode.kind === "list" && (
          <>
            {up && <NextClass up={up} now={now} place={placeOf(up.entry)} onGo={onGo} onShow={show} />}

            {classes.length > 0 && (
              <div className="class-days">
                {byDay(classes).map(([day, items]) => (
                  <div key={day ?? "none"} className="class-day">
                    <h3 className="class-day-name">{day ? DAY_NAMES[day] : "No day set"}</h3>
                    <ul className="class-list">
                      {items.map((entry) => {
                        const body = (
                          <>
                            <span className="class-time">{formatClock(entry.start) || "–"}</span>
                            <span className="class-name">
                              <strong>{courseName(entry)}</strong>
                              {entry.course && entry.title && <span>{entry.title}</span>}
                            </span>
                            <span className={`room-chip ${entry.status}`}>{roomText(entry, rooms)}</span>
                          </>
                        );
                        return (
                          <li key={entry.id} className="class-row">
                            {entry.room ? (
                              <button
                                type="button"
                                className="class-main"
                                title={`${placeOf(entry)}. Show on the map`}
                                onClick={() => {
                                  clearNotes();
                                  show(entry.room!);
                                }}
                              >
                                {body}
                                <span className="visually-hidden">, {whereText(entry, campus)}. Show on the map</span>
                              </button>
                            ) : (
                              <div className="class-main" title={placeOf(entry)}>
                                {body}
                                <span className="visually-hidden">, {whereText(entry, campus)}</span>
                              </div>
                            )}
                            {entry.room && (
                              <button
                                type="button"
                                className="btn-close"
                                aria-label={`Directions to ${courseName(entry)}`}
                                title="Directions"
                                onClick={() => onGo(entry.room!)}
                              >
                                <Icon name="flag" size={15} />
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn-close"
                              disabled={!!busy}
                              aria-label={`Edit ${courseName(entry)}`}
                              onClick={() => {
                                clearNotes();
                                setMode({ kind: "form", entry });
                              }}
                            >
                              <Icon name="edit" size={15} />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            )}

            <div className="schedule-actions">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={!!busy}
                onClick={() => {
                  clearNotes();
                  setMode({ kind: "form", entry: null });
                }}
              >
                <Icon name="plus" /> Add a class
              </button>
              <label className={`btn btn-secondary${photoReady && !busy ? "" : " disabled"}`}>
                <Icon name="camera" /> Take photo
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="visually-hidden"
                  disabled={!photoReady || busy !== null}
                  onChange={(e) => { void readPhoto(e.target.files?.[0]); e.target.value = ""; }}
                />
              </label>
              <label className={`btn btn-secondary${photoReady && !busy ? "" : " disabled"}`}>
                <Icon name="image" /> Choose photo
                <input
                  type="file"
                  accept="image/*"
                  className="visually-hidden"
                  disabled={!photoReady || busy !== null}
                  onChange={(e) => { void readPhoto(e.target.files?.[0]); e.target.value = ""; }}
                />
              </label>
            </div>
            {photoReady && (
              <div className="schedule-paste" tabIndex={0} role="group" aria-label="Paste schedule screenshot"
                onPaste={(e) => {
                  const file = Array.from(e.clipboardData.files).find((f) => f.type.startsWith("image/"));
                  if (file) { e.preventDefault(); void readPhoto(file); }
                }}>
                Click here and paste a schedule screenshot (Ctrl+V or ⌘V).
              </div>
            )}
            <p className="hint">
              <Icon name="info" size={14} />
              {photoReady
                ? "A photo or screenshot of your schedule is sent to OpenAI to read the classes; you check them before they are added. Your schedule is saved in this browser only."
                : "Reading schedule photos needs OpenAI on the server; adding classes by hand always works. Your schedule is saved in this browser only."}
            </p>
          </>
        )}

        {busy && (
          <p className="status-line" role="status">
            <span className="spinner" aria-hidden />
            {busy}
          </p>
        )}
        {error && (
          <p className="status-line error" role="alert">
            <Icon name="alert" size={16} />
            <span>{error}</span>
          </p>
        )}
        {note && (
          <p className="status-line" role="status">
            <Icon name="info" size={16} />
            <span>{note}</span>
          </p>
        )}
        {removed && mode.kind === "list" && (
          <p className="status-line" role="status">
            <Icon name="info" size={16} />
            <span>
              {courseName(removed)} removed.{" "}
              <button
                type="button"
                className="link"
                onClick={() => {
                  onChange([...classes, removed]);
                  setRemoved(null);
                }}
              >
                Undo
              </button>
            </span>
          </p>
        )}
      </div>
    </section>
  );
}
