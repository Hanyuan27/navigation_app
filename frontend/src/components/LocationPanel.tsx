import { useState, type ChangeEvent, type FormEvent } from "react";
import { api } from "../api/client";
import type { Campus, Candidate, Health, LocateResult, LocateStatus } from "../types";
import { capitalize, formatFloors, type LocationSource, type PendingLocation, type StartLocation } from "../appTypes";
import { photoToJpegBase64 } from "../lib/media";
import Icon from "./Icon";

// Step 2: where exactly? The room number on the nearest door, typed or read
// from a photo, names the building (its letter) and the floor (its digits):
// F1205 -> Fiterman Hall, floor 12; S410 -> Main Building, floor 4. The result
// is only a candidate until the user confirms it.

interface Props {
  campus: Campus;
  campusId: string | null;
  health: Health | null;
  start: StartLocation | null;
  pending: PendingLocation | null;
  onPending: (pending: PendingLocation | null) => void;
  onConfirm: (candidate: Candidate, source: LocationSource) => void;
}

const SOURCE_TEXT: Record<LocationSource, string> = {
  sign: "the room number",
  photo: "a door-sign photo",
  agent: "the assistant",
};

const TONE: Record<LocateStatus, "ok" | "warn" | "info" | "error"> = {
  exact: "ok",
  floor_mismatch: "warn",
  ambiguous: "warn",
  unmapped: "info",
  not_found: "error",
  unknown_building: "error",
  empty: "error",
};

const focusRoomInput = () => window.setTimeout(() => document.getElementById("room-input")?.focus(), 0);

interface ResultProps {
  pending: PendingLocation;
  campus: Campus;
  onConfirm: (candidate: Candidate, source: LocationSource) => void;
  onRetry: () => void;
}

function ResultCard({ pending, campus, onConfirm, onRetry }: ResultProps) {
  const { result, source } = pending;
  const tone = TONE[result.status];
  const building = campus.buildings.find((b) => b.id === result.building);
  const mapped = campus.buildings.filter((b) => b.mapped_floors.length > 0);
  const first = result.candidates[0];
  const confirmable = (result.status === "exact" || result.status === "floor_mismatch") && first;
  const choices = (result.status === "ambiguous" || result.status === "not_found") && result.candidates.length > 0;

  return (
    <div className={`result-card tone-${tone}`} role="status" aria-live="polite">
      {result.floor !== null && (
        <div className="result-place">
          <span className="floor-chip" aria-label={`Floor ${result.floor}`}>
            <span>Floor</span>
            <strong>{result.floor}</strong>
          </span>
          <span className="result-where">
            <strong>{building?.name ?? `Building ${result.building}`}</strong>
            <span>{result.normalized ? `Room ${result.normalized}` : `“${result.query}”`}</span>
          </span>
          {tone === "ok" && <Icon name="check" size={20} className="result-icon" />}
        </div>
      )}

      <p className="result-message">{result.message}</p>

      {result.reading && <ReadingLine result={result} />}

      {result.status === "unmapped" && mapped.length > 0 && (
        <p className="hint">
          <Icon name="info" size={14} />
          Routes are available in{" "}
          {mapped
            .map((b) => `${b.name} (floor${b.mapped_floors.length > 1 ? "s" : ""} ${formatFloors(b.mapped_floors)})`)
            .join(" and ")}
          .
        </p>
      )}

      {confirmable && (
        <div className="result-actions">
          <button type="button" className="btn btn-primary" onClick={() => onConfirm(first, source)}>
            <Icon name="pin" />
            Yes, I'm at {first.room ?? capitalize(first.label)}
          </button>
          <button type="button" className="btn btn-ghost" onClick={onRetry}>
            Not right
          </button>
        </div>
      )}

      {choices && (
        <div className="candidate-list">
          <p className="list-title">
            {result.status === "ambiguous" ? "Which one are you next to?" : "Are you next to one of these?"}
          </p>
          {result.candidates.map((c) => (
            <button key={c.node} type="button" className="candidate" onClick={() => onConfirm(c, source)}>
              <span className="candidate-label">{capitalize(c.label)}</span>
              <span className="candidate-meta">
                Floor {c.floor} · {c.reason}
              </span>
            </button>
          ))}
        </div>
      )}

      {!confirmable && (
        <button type="button" className="link self-start" onClick={onRetry}>
          {choices ? "None of these, try again" : "Try another room number"}
        </button>
      )}
    </div>
  );
}

function ReadingLine({ result }: { result: LocateResult }) {
  const reading = result.reading;
  if (!reading) return null;
  return (
    <p className="hint">
      <Icon name="camera" size={14} />
      OpenAI read “{reading.room_number || "?"}”{reading.other_text && ` (${reading.other_text})`} · {reading.confidence}{" "}
      confidence
    </p>
  );
}

export default function LocationPanel({ campus, campusId, health, start, pending, onPending, onConfirm }: Props) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  const photoReady = health?.agent.available ?? false;
  const chosen = campus.buildings.find((b) => b.id === campusId);
  const example = chosen?.example_room || campus.buildings[0]?.example_room || "F1301";
  const startBuilding = campus.buildings.find((b) => b.id === start?.building);

  async function run(label: string, source: LocationSource, task: () => Promise<LocateResult>) {
    setBusy(label);
    setError(null);
    try {
      onPending({ result: await task(), source });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  const find = (e: FormEvent) => {
    e.preventDefault();
    const value = text.trim();
    if (value) void run("Looking up the room…", "sign", () => api.locate(value, campusId));
  };

  const readPhoto = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow the same photo again
    if (!file) return;
    void run("Reading the door sign with OpenAI…", "photo", async () =>
      api.locateImage(await photoToJpegBase64(file), "image/jpeg", campusId),
    );
  };

  const confirm = (candidate: Candidate, source: LocationSource) => {
    setEditing(false);
    setError(null);
    setText("");
    onConfirm(candidate, source);
  };

  const retry = () => {
    onPending(null);
    focusRoomInput();
  };

  const showSummary = start !== null && !editing && pending === null;
  const showForm = (start === null || editing) && pending === null;

  return (
    <section className={`step-card${start ? " done" : ""}`} id="where" aria-labelledby="where-title">
      <header className="step-head">
        <span className="step-badge" aria-hidden>
          {start ? <Icon name="check" size={14} /> : 2}
        </span>
        <div className="step-titles">
          <h2 id="where-title">Where are you?</h2>
          <p className="step-sub">
            {start ? (
              <>
                <strong>{capitalize(start.label)}</strong> · floor {start.floor}
              </>
            ) : (
              "The nearest room number tells us your floor"
            )}
          </p>
        </div>
        {showSummary && (
          <button
            type="button"
            className="link"
            onClick={() => {
              setEditing(true);
              focusRoomInput();
            }}
          >
            Change
          </button>
        )}
        {start && editing && !pending && (
          <button type="button" className="link" onClick={() => setEditing(false)}>
            Cancel
          </button>
        )}
      </header>

      <div className="step-body">
        {showSummary && start && (
          <div className="here-card">
            <span className="floor-chip" aria-label={`Floor ${start.floor}`}>
              <span>Floor</span>
              <strong>{start.floor}</strong>
            </span>
            <span className="result-where">
              <strong>You're at {capitalize(start.label)}</strong>
              <span>
                {startBuilding?.name ?? `Building ${start.building}`} · from {SOURCE_TEXT[start.source]}
              </span>
            </span>
          </div>
        )}

        {pending && <ResultCard pending={pending} campus={campus} onConfirm={confirm} onRetry={retry} />}

        {showForm && (
          <>
            <form className="field-row" onSubmit={find}>
              <label className="field" htmlFor="room-input">
                <span className="field-label">Room number on the nearest door</span>
                <span className="input-wrap">
                  <Icon name="door" />
                  <input
                    id="room-input"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder={`e.g. ${example}`}
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    maxLength={40}
                  />
                </span>
              </label>
              <button type="submit" className="btn btn-primary" disabled={!text.trim() || busy !== null}>
                Find
              </button>
            </form>

            <div className="or-divider" aria-hidden>
              <span>or</span>
            </div>

            <label className={`btn btn-secondary btn-block${photoReady && !busy ? "" : " disabled"}`}>
              <Icon name="camera" />
              Take a photo of the door sign
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="visually-hidden"
                disabled={!photoReady || busy !== null}
                onChange={readPhoto}
              />
            </label>
            <p className="hint">
              <Icon name="info" size={14} />
              {photoReady
                ? "The photo is sent to OpenAI to read the room number. You confirm the result."
                : "Photo reading needs OpenAI on the server. Typing the room number always works."}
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
      </div>
    </section>
  );
}
