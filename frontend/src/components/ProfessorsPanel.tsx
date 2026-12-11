import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api/client";
import type { Campus, Health, Room, RoomCheck, SyllabusImport, Weekday } from "../types";
import { fileToBase64, photoToJpegBase64 } from "../lib/media";
import {
  badSlot,
  MAX_SLOTS,
  professorName,
  sameProfessor,
  slotText,
  upcomingOfficeHours,
  type ProfessorEntry,
  type UpcomingHours,
} from "../lib/professors";
import {
  DAY_NAMES,
  newId,
  placeFrom,
  placeText,
  roomText,
  whenText,
  whereText,
  WEEKDAYS,
  type ClassPlace,
  type TimeSlot,
} from "../lib/schedule";
import Icon from "./Icon";
import { RoomIssue } from "./SchedulePanel";

// Professors & office hours: each professor's office bound to its room (marked on
// both maps, one tap from a route) and their office hours. Professors are typed in
// or read from a syllabus (a photo, screenshot or PDF; OpenAI reads it, then the
// user reviews every professor), and the list is saved in this browser only.

interface Props {
  campus: Campus;
  rooms: Map<string, Room>;
  health: Health | null;
  professors: ProfessorEntry[];
  onChange: (professors: ProfessorEntry[]) => void;
  onGo: (roomId: string) => void; // route to the office
  onShow: (roomId: string) => string | null; // show it on the map; a note when that is not possible
}

interface ReviewItem {
  key: string;
  entry: ProfessorEntry;
  issue: RoomCheck | null;
  include: boolean;
}

type Mode =
  | { kind: "list" }
  | { kind: "form"; entry: ProfessorEntry | null }
  | { kind: "review"; preview: string | null; fileName: string; result: SyllabusImport; items: ReviewItem[] };

const PDF_LIMIT = 8_000_000; // bytes; the server takes about 9 MB once encoded
const EMPTY_SLOT: TimeSlot = { days: [], start: "", end: "" };
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
const isPdf = (file: File) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);

/** "F1205", "N751", or "No office" for office hours that are only online. */
function officeText(p: ProfessorEntry, rooms: Map<string, Room>): string {
  return p.status === "empty" && !p.roomText ? "No office" : roomText(p, rooms);
}

interface FormProps {
  initial: ProfessorEntry | null;
  rooms: Map<string, Room>;
  example: string;
  onSave: (entry: ProfessorEntry) => void;
  issue?: RoomCheck | null;
  onRemove?: (entry: ProfessorEntry) => void;
  onCancel: () => void;
}

function ProfessorForm({ initial, issue, rooms, example, onSave, onRemove, onCancel }: FormProps) {
  const initialOffice = initial ? (initial.number ?? initial.roomText) : "";
  const [name, setName] = useState(initial?.name ?? "");
  const [course, setCourse] = useState(initial?.course ?? "");
  const [office, setOffice] = useState(initialOffice);
  const [hours, setHours] = useState<TimeSlot[]>(initial?.hours.length ? initial.hours : [EMPTY_SLOT]);
  const [email, setEmail] = useState(initial?.email ?? "");
  const [note, setNote] = useState(initial?.note ?? "");
  const [check, setCheck] = useState<RoomCheck | null>(issue ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setSlot = (index: number, change: Partial<TimeSlot>) =>
    setHours((list) => list.map((slot, i) => (i === index ? { ...slot, ...change } : slot)));
  const toggleDay = (index: number, day: Weekday) =>
    setHours((list) =>
      list.map((slot, i) =>
        i === index ? { ...slot, days: WEEKDAYS.filter((d) => (d === day ? !slot.days.includes(d) : slot.days.includes(d))) } : slot,
      ),
    );

  // Office hours worth keeping: ones with a day or a start time.
  const kept = hours.filter((slot) => slot.days.length > 0 || slot.start);
  const problem = !name.trim() && !course.trim()
    ? "Give the professor's name or the course."
    : kept.some(badSlot)
      ? "Office hours have to end after they start."
      : email.trim() && !EMAIL.test(email.trim())
        ? "Check the email address, or leave it empty."
        : null;

  const save = (place: ClassPlace) =>
    onSave({
      ...place,
      id: initial?.id ?? newId(),
      name: name.trim(),
      course: course.trim(),
      email: email.trim(),
      hours: kept,
      note: note.trim(),
    });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (problem) return setError(problem);
    if (initial && !issue && office.trim() === initialOffice) return save(initial); // same office: keep it as matched
    setBusy(true);
    try {
      const [result] = await api.checkRooms([office.trim()]);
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
    <form
      className="class-form"
      noValidate
      onSubmit={(e) => void submit(e)}
      aria-label={initial ? `Edit ${professorName(initial)}` : "Add a professor"}
    >
      <div className="field-grid">
        <label className="field">
          <span className="field-label">Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Dr. Ana Ruiz" maxLength={80} autoComplete="off" autoFocus />
        </label>
        <label className="field">
          <span className="field-label">
            Course <span className="muted">(optional)</span>
          </span>
          <input value={course} onChange={(e) => setCourse(e.target.value)} placeholder="e.g. MAT 206" maxLength={40} autoComplete="off" />
        </label>
      </div>

      <label className="field">
        <span className="field-label">Office</span>
        <span className="input-wrap">
          <Icon name="door" />
          <input
            className="room-field"
            value={office}
            onChange={(e) => {
              setOffice(e.target.value);
              setCheck(null);
            }}
            placeholder={`e.g. ${example} · leave empty if only online`}
            maxLength={60}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
          />
        </span>
      </label>

      <fieldset className="field day-field">
        <legend className="field-label">Office hours</legend>
        <div className="slots">
          {hours.map((slot, i) => (
            <div key={i} className="slot" role="group" aria-label={`Office hours, time ${i + 1}`}>
              <div className="day-toggles">
                {WEEKDAYS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    className="day-toggle"
                    aria-pressed={slot.days.includes(d)}
                    aria-label={DAY_NAMES[d]}
                    onClick={() => toggleDay(i, d)}
                  >
                    {d}
                  </button>
                ))}
              </div>
              <div className="slot-times">
                <label className="field">
                  <span className="field-label">From</span>
                  <input type="time" value={slot.start} onChange={(e) => setSlot(i, { start: e.target.value })} />
                </label>
                <label className="field">
                  <span className="field-label">To</span>
                  <input type="time" value={slot.end} onChange={(e) => setSlot(i, { end: e.target.value })} />
                </label>
                {hours.length > 1 && (
                  <button
                    type="button"
                    className="btn-close"
                    aria-label={`Remove time ${i + 1}`}
                    onClick={() => setHours((list) => list.filter((_, j) => j !== i))}
                  >
                    <Icon name="close" size={15} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
        {hours.length < MAX_SLOTS && (
          <button type="button" className="link add-slot" onClick={() => setHours((list) => [...list, EMPTY_SLOT])}>
            <Icon name="plus" size={14} /> Add another time
          </button>
        )}
      </fieldset>

      <div className="field-grid">
        <label className="field">
          <span className="field-label">
            Email <span className="muted">(optional)</span>
          </span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@bmcc.cuny.edu" maxLength={120} autoComplete="off" />
        </label>
        <label className="field">
          <span className="field-label">
            Note <span className="muted">(optional)</span>
          </span>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. also by appointment" maxLength={160} autoComplete="off" />
        </label>
      </div>

      {check && !problem && <RoomIssue check={check} rooms={rooms} onPick={(r) => save(placeFrom(check, r)!)} />}
      {error && (
        <p className="status-line error" role="alert">
          <Icon name="alert" size={16} />
          <span>{error}</span>
        </p>
      )}

      <div className="schedule-actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Checking the office…" : initial ? (onRemove ? "Save changes" : "Apply corrections") : "Add professor"}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        {initial && onRemove && (
          <button type="button" className="link danger push-right" onClick={() => onRemove(initial)}>
            Remove professor
          </button>
        )}
      </div>
    </form>
  );
}

interface ReviewProps {
  result: SyllabusImport;
  items: ReviewItem[];
  rooms: Map<string, Room>;
  campus: Campus;
  example: string;
  onItems: (items: ReviewItem[]) => void;
  onAdd: (entries: ProfessorEntry[]) => void;
  onCancel: () => void;
}

function SyllabusReview({ result, items, rooms, campus, example, onItems, onAdd, onCancel }: ReviewProps) {
  const [editing, setEditing] = useState<string | null>(null);
  const update = (key: string, change: Partial<ReviewItem>) =>
    onItems(items.map((i) => (i.key === key ? { ...i, ...change } : i)));
  const ready = items.filter((i) => i.include && !i.issue);
  const invalid = ready.some(({ entry }) => entry.hours.some(badSlot));

  return (
    <div className="review">
      <p className={`status-line${result.confidence === "low" ? " warn" : ""}`} role="status">
        <Icon name={result.instructors.length ? "check" : "alert"} size={16} />
        <span>{result.message}</span>
      </p>
      {(result.course || result.title) && (
        <p className="review-course">
          <Icon name="calendar" size={14} />
          {[result.course, result.title].filter(Boolean).join(" · ")}
        </p>
      )}
      {items.length > 0 && (
        <ul className="review-list" aria-label="Professors read from the syllabus">
          {items.map((item) => {
            const { entry, issue } = item;
            const badTime = entry.hours.some(badSlot);
            return (
              <li key={item.key} className={`review-item${issue || badTime ? " needs-room" : ""}`}>
                {editing === item.key ? (
                  <ProfessorForm
                    initial={entry}
                    issue={issue}
                    rooms={rooms}
                    example={example}
                    onSave={(corrected) => {
                      update(item.key, { entry: corrected, issue: null, include: true });
                      setEditing(null);
                    }}
                    onCancel={() => setEditing(null)}
                  />
                ) : (
                  <>
                    <label className="review-check">
                      <input
                        type="checkbox"
                        checked={item.include}
                        disabled={!!issue || editing !== null}
                        onChange={(e) => update(item.key, { include: e.target.checked })}
                      />
                      <span className="class-name">
                        <strong>{professorName(entry)}</strong>
                        {entry.email && <span>{entry.email}</span>}
                      </span>
                    </label>
                    <span className="review-meta">
                      {entry.hours.length ? entry.hours.map(slotText).join("; ") : "No office hours read"}
                      {entry.note && ` · ${entry.note}`}
                    </span>
                    {badTime && <span role="alert">Correct the office hours or uncheck this professor.</span>}
                    {issue ? (
                      <span role="status">{issue.message} This professor will be skipped until the office is corrected.</span>
                    ) : (
                      <span className={`room-line office ${entry.status}`}>
                        {entry.status === "empty" && !entry.roomText ? "No office given" : placeText(entry, rooms, campus)}
                      </span>
                    )}
                    <button type="button" className="btn btn-secondary" disabled={editing !== null} onClick={() => setEditing(item.key)}>
                      Edit professor and office
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div className="schedule-actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={!ready.length || invalid || editing !== null}
          onClick={() => onAdd(ready.map((i) => i.entry))}
        >
          <Icon name="plus" />
          Add {ready.length} professor{ready.length === 1 ? "" : "s"}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

interface NextProps {
  up: UpcomingHours;
  now: Date;
  place: string;
  onGo: (roomId: string) => void;
  onShow: (roomId: string) => void;
}

function NextOfficeHours({ up, now, place, onGo, onShow }: NextProps) {
  const p = up.entry;
  return (
    <div className="next-class next-office" role="group" aria-label={up.inProgress ? "Office hours now" : "Next office hours"}>
      <span className="next-when">
        <Icon name="clock" size={14} />
        {up.inProgress ? "Office hours now" : "Next office hours"} · {whenText(up, now)}
      </span>
      <span className="next-course">
        <strong>{professorName(p)}</strong>
        {p.course && p.name && <span> {p.course}</span>}
      </span>
      <span className="next-room">
        <Icon name="door" size={14} />
        {place}
      </span>
      {p.note && (
        <span className="next-room">
          <Icon name="info" size={14} />
          {p.note}
        </span>
      )}
      {p.room && (
        <div className="next-actions">
          <button type="button" className="btn btn-primary" onClick={() => onGo(p.room!)}>
            <Icon name="flag" /> Directions
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => onShow(p.room!)}>
            <Icon name="pin" /> Show on map
          </button>
        </div>
      )}
    </div>
  );
}

export default function ProfessorsPanel({ campus, rooms, health, professors, onChange, onGo, onShow }: Props) {
  const [mode, setMode] = useState<Mode>({ kind: "list" });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [removed, setRemoved] = useState<ProfessorEntry | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const readStatus = health?.syllabus_photo ?? health?.agent;
  const readReady = readStatus?.available ?? false;
  const example = campus.buildings.find((b) => b.example_room)?.example_room ?? "F1301";
  const up = upcomingOfficeHours(professors, now);
  const placeOf = (p: ProfessorEntry) =>
    p.status === "empty" && !p.roomText ? "No office given" : placeText(p, rooms, campus);

  const clearNotes = () => {
    setError(null);
    setNote(null);
    setRemoved(null);
  };

  const save = (entry: ProfessorEntry) => {
    onChange(professors.some((p) => p.id === entry.id) ? professors.map((p) => (p.id === entry.id ? entry : p)) : [...professors, entry]);
    setMode({ kind: "list" });
  };

  const remove = (entry: ProfessorEntry) => {
    onChange(professors.filter((p) => p.id !== entry.id));
    setRemoved(entry);
    setMode({ kind: "list" });
  };

  const show = (roomId: string) => setNote(onShow(roomId));

  const readSyllabus = async (file?: File) => {
    if (!file || busy || !readReady) return;
    clearNotes();
    const pdf = isPdf(file);
    setBusy(pdf ? "Reading the syllabus PDF with OpenAI…" : "Reading the syllabus with OpenAI…");
    try {
      const data = pdf ? await fileToBase64(file, PDF_LIMIT) : await photoToJpegBase64(file, 2048);
      const result = await api.readSyllabus(data, pdf ? "application/pdf" : "image/jpeg");
      const items = result.instructors.map(({ office, hours, hours_note, name, email }): ReviewItem => {
        const place = placeFrom(office);
        const id = newId();
        return {
          key: id,
          entry: {
            id,
            name,
            course: result.course,
            email,
            hours,
            note: hours_note,
            ...(place ?? { roomText: office.text, room: null, number: null, building: null, floor: null, status: "empty" }),
          },
          issue: place ? null : office,
          include: !!place,
        };
      });
      setMode({ kind: "review", preview: pdf ? null : `data:image/jpeg;base64,${data}`, fileName: file.name, result, items });
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(null);
    }
  };

  // The same professor for the same course again (a newer syllabus) replaces the old entry.
  const addImported = (entries: ProfessorEntry[]) => {
    let list = professors;
    let added = 0;
    let updated = 0;
    for (const entry of entries) {
      const old = list.find((p) => sameProfessor(p, entry));
      if (old) {
        list = list.map((p) => (p.id === old.id ? { ...entry, id: old.id } : p));
        updated++;
      } else {
        list = [...list, entry];
        added++;
      }
    }
    onChange(list);
    setMode({ kind: "list" });
    const done = [
      added ? `Added ${added} professor${added === 1 ? "" : "s"}` : "",
      updated ? `${added ? "updated" : "Updated"} ${updated} already on your list` : "",
    ].filter(Boolean);
    const marked = entries.filter((e) => e.room).length;
    setNote(`${done.join(", ")}.${marked ? ` ${marked === 1 ? "The office is" : "Their offices are"} marked on the map.` : ""}`);
  };

  const markedCount = professors.filter((p) => p.room).length;

  return (
    <section className="step-card professors" aria-labelledby="professors-title">
      <header className="step-head">
        <span className="step-badge" aria-hidden>
          <Icon name="user" size={15} />
        </span>
        <div className="step-titles">
          <h2 id="professors-title">Professors &amp; office hours</h2>
          <p className="step-sub">
            {professors.length
              ? `${professors.length} professor${professors.length === 1 ? "" : "s"} · ${markedCount} office${markedCount === 1 ? "" : "s"} marked on the map`
              : "Scan a syllabus to find your professors' offices"}
          </p>
        </div>
        {mode.kind === "list" && professors.length > 0 && (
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
          <ProfessorForm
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
            {mode.preview ? (
              <details>
                <summary>View syllabus photo</summary>
                <div style={{ overflow: "auto", maxHeight: "50vh" }}>
                  <img src={mode.preview} alt="Uploaded syllabus for comparison" style={{ maxWidth: "none" }} />
                </div>
              </details>
            ) : (
              <p className="hint">
                <Icon name="file" size={14} />
                Read from {mode.fileName}. Keep it open to compare.
              </p>
            )}
            <SyllabusReview
              result={mode.result}
              items={mode.items}
              rooms={rooms}
              campus={campus}
              example={example}
              onItems={(items) => setMode({ ...mode, items })}
              onAdd={addImported}
              onCancel={() => setMode({ kind: "list" })}
            />
          </>
        )}

        {mode.kind === "list" && (
          <>
            {up && <NextOfficeHours up={up} now={now} place={placeOf(up.entry)} onGo={onGo} onShow={show} />}

            {professors.length > 0 && (
              <ul className="class-list prof-list">
                {professors.map((p) => {
                  const body = (
                    <>
                      <span className="prof-head">
                        <span className="class-name">
                          <strong>{professorName(p)}</strong>
                          {p.course && p.name && <span>{p.course}</span>}
                        </span>
                        <span className={`room-chip office ${p.status}`}>{officeText(p, rooms)}</span>
                      </span>
                      <span className="prof-hours">
                        {p.hours.length ? (
                          p.hours.map((slot, i) => (
                            <span key={i} className={badSlot(slot) ? "bad" : undefined}>
                              <Icon name="clock" size={12} />
                              {slotText(slot)}
                            </span>
                          ))
                        ) : (
                          <span>
                            <Icon name="clock" size={12} />
                            No office hours set
                          </span>
                        )}
                      </span>
                    </>
                  );
                  return (
                    <li key={p.id} className="prof-row">
                      <div className="class-row">
                        {p.room ? (
                          <button
                            type="button"
                            className="prof-main"
                            title={`${placeOf(p)}. Show on the map`}
                            onClick={() => {
                              clearNotes();
                              show(p.room!);
                            }}
                          >
                            {body}
                            <span className="visually-hidden">, office {whereText(p, campus)}. Show on the map</span>
                          </button>
                        ) : (
                          <div className="prof-main" title={placeOf(p)}>
                            {body}
                            <span className="visually-hidden">, {p.status === "empty" ? "no office on the map" : `office ${whereText(p, campus)}`}</span>
                          </div>
                        )}
                        {p.room && (
                          <button
                            type="button"
                            className="btn-close"
                            aria-label={`Directions to the office of ${professorName(p)}`}
                            title="Directions"
                            onClick={() => onGo(p.room!)}
                          >
                            <Icon name="flag" size={15} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn-close"
                          disabled={!!busy}
                          aria-label={`Edit ${professorName(p)}`}
                          onClick={() => {
                            clearNotes();
                            setMode({ kind: "form", entry: p });
                          }}
                        >
                          <Icon name="edit" size={15} />
                        </button>
                      </div>
                      {(p.note || p.email) && (
                        <p className="prof-extra">
                          {p.note && <span>{p.note}</span>}
                          {p.email && (
                            <a href={`mailto:${p.email}`}>
                              <Icon name="mail" size={13} />
                              {p.email}
                            </a>
                          )}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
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
                <Icon name="plus" /> Add a professor
              </button>
              <label className={`btn btn-secondary${readReady && !busy ? "" : " disabled"}`}>
                <Icon name="camera" /> Scan syllabus
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="visually-hidden"
                  disabled={!readReady || busy !== null}
                  onChange={(e) => {
                    void readSyllabus(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>
              <label className={`btn btn-secondary${readReady && !busy ? "" : " disabled"}`}>
                <Icon name="file" /> Photo or PDF
                <input
                  type="file"
                  accept="image/*,application/pdf,.pdf"
                  className="visually-hidden"
                  disabled={!readReady || busy !== null}
                  onChange={(e) => {
                    void readSyllabus(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
            {readReady && (
              <div
                className="schedule-paste"
                tabIndex={0}
                role="group"
                aria-label="Paste syllabus screenshot"
                onPaste={(e) => {
                  const file = Array.from(e.clipboardData.files).find((f) => f.type.startsWith("image/") || isPdf(f));
                  if (file) {
                    e.preventDefault();
                    void readSyllabus(file);
                  }
                }}
              >
                Click here and paste a screenshot of the syllabus (Ctrl+V or ⌘V).
              </div>
            )}
            <p className="hint">
              <Icon name="info" size={14} />
              {readReady
                ? "A photo, screenshot or PDF of a syllabus is sent to OpenAI to read your professors' offices and office hours; you check them before they are added. Your professors are saved in this browser only."
                : "Reading a syllabus needs OpenAI on the server; adding a professor by hand always works. Your professors are saved in this browser only."}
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
              {professorName(removed)} removed.{" "}
              <button
                type="button"
                className="link"
                onClick={() => {
                  onChange([...professors, removed]);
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
