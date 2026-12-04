import { useState, type ChangeEvent, type FormEvent } from "react";
import { api } from "../api/client";
import type { Building, Candidate, Health, LocateResult } from "../types";
import { capitalize, type LocationSource, type PendingLocation, type StartLocation } from "../appTypes";
import { decodeQr, photoToJpegBase64 } from "../lib/media";

// Step 1: find out where the user is (design doc section 5). Every method ends
// with the user confirming a spot; nothing is assumed from GPS.

type Tab = "sign" | "qr" | "pick";

interface Props {
  building: Building;
  health: Health | null;
  start: StartLocation | null;
  pending: PendingLocation | null;
  onPending: (pending: PendingLocation | null) => void;
  onConfirm: (candidate: Candidate, source: LocationSource) => void;
  onShowQr: () => void;
}

const SOURCE_TEXT: Record<LocationSource, string> = {
  sign: "door sign",
  photo: "sign photo",
  qr: "QR code",
  pick: "your pick",
  map: "the map",
  agent: "the assistant",
};

export default function LocationPanel({ building, health, start, pending, onPending, onConfirm, onShowQr }: Props) {
  const [tab, setTab] = useState<Tab>("sign");
  const [text, setText] = useState("");
  const [floorHint, setFloorHint] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  const claude = health?.agent.mode === "claude";
  const hint = floorHint ? Number(floorHint) : null;
  const floors = building.floors.map((f) => f.floor);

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

  const confirm = (candidate: Candidate, source: LocationSource) => {
    setEditing(false);
    setError(null);
    onConfirm(candidate, source);
  };

  const checkSign = (e: FormEvent) => {
    e.preventDefault();
    const value = text.trim();
    if (value) void run("Checking the sign…", "sign", () => api.locate(value, hint));
  };

  const takeFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow picking the same photo again
    return file;
  };

  const readSignPhoto = (e: ChangeEvent<HTMLInputElement>) => {
    const file = takeFile(e);
    if (!file) return;
    void run("Reading the sign with Claude…", "photo", async () =>
      api.locateImage(await photoToJpegBase64(file), "image/jpeg", hint),
    );
  };

  const scanQr = (e: ChangeEvent<HTMLInputElement>) => {
    const file = takeFile(e);
    if (!file) return;
    void run("Looking for a QR code…", "qr", async () => {
      const payload = await decodeQr(file);
      if (!payload) throw new Error("No QR code found in that photo. Move closer and try again, or type the door number.");
      return api.locate(payload);
    });
  };

  const pick = (value: string) => {
    if (!value) return;
    for (const floor of building.floors) {
      const room = floor.rooms.find((r) => r.id === value);
      if (room) {
        confirm({ node: room.entrance, room: room.id, floor: room.floor, label: room.id, score: 1, reason: "picked" }, "pick");
        return;
      }
      const node = floor.nodes.find((n) => n.id === value);
      if (node) {
        confirm({ node: node.id, room: null, floor: node.floor, label: node.label ?? node.type, score: 1, reason: "picked" }, "pick");
        return;
      }
    }
  };

  const showForm = !start || editing || pending !== null;

  return (
    <div className="location">
      {start && !pending && (
        <div className="confirmed">
          <span className="dot start" aria-hidden />
          <span>
            You are at <strong>{capitalize(start.label)}</strong> · floor {start.floor}
            <span className="muted small"> (from {SOURCE_TEXT[start.source]})</span>
          </span>
          <button type="button" className="link" onClick={() => setEditing((v) => !v)}>
            {editing ? "Cancel" : "Change"}
          </button>
        </div>
      )}

      {pending && (
        <div className={`locate-result status-${pending.result.status}`} role="status">
          <p>{pending.result.message}</p>
          {pending.result.reading && (
            <p className="small muted">
              Claude read “{pending.result.reading.room_number || "?"}”
              {pending.result.reading.other_text && ` (${pending.result.reading.other_text})`} ·{" "}
              {pending.result.reading.confidence} confidence
            </p>
          )}
          {pending.result.candidates.length > 0 && (
            <>
              <p className="small strong">
                {pending.result.status === "exact" ? "Is this where you are?" : "Tap the spot where you are:"}
              </p>
              <div className="candidate-list">
                {pending.result.candidates.map((c) => (
                  <button key={c.node} type="button" className="candidate" onClick={() => confirm(c, pending.source)}>
                    <span className="candidate-label">
                      {pending.result.status === "exact" ? `Yes, I'm at ${c.label}` : capitalize(c.label)}
                    </span>
                    <span className="candidate-meta">
                      floor {c.floor} · {c.reason}
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
          <button type="button" className="link" onClick={() => onPending(null)}>
            {pending.result.candidates.length ? "None of these, try again" : "Try again"}
          </button>
        </div>
      )}

      {showForm && !pending && (
        <>
          <div className="tabs" role="tablist" aria-label="How to find your location">
            {(
              [
                ["sign", "Door sign"],
                ["qr", "QR code"],
                ["pick", "Pick on list"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                className={tab === id ? "active" : ""}
                onClick={() => setTab(id)}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === "sign" && (
            <div role="tabpanel" className="tab-body">
              <form className="row" onSubmit={checkSign}>
                <input
                  id="sign-input"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Number on the nearest door, e.g. F1205"
                  aria-label="Number on the nearest door sign"
                  autoComplete="off"
                  maxLength={200}
                />
                <select value={floorHint} onChange={(e) => setFloorHint(e.target.value)} aria-label="Floor you think you are on">
                  <option value="">Floor?</option>
                  {floors.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
                <button type="submit" disabled={!text.trim() || busy !== null}>
                  Find me
                </button>
              </form>
              <div className="row">
                <label className={`button secondary${claude ? "" : " disabled"}`} aria-disabled={!claude}>
                  Take a photo of the sign
                  <input type="file" accept="image/*" capture="environment" className="visually-hidden" disabled={!claude || busy !== null} onChange={readSignPhoto} />
                </label>
              </div>
              <p className="small muted">
                {claude
                  ? "Claude reads the room number from the photo; you confirm the result."
                  : "Photo reading needs Claude (set ANTHROPIC_API_KEY on the server). Typing the number works offline."}
              </p>
            </div>
          )}

          {tab === "qr" && (
            <div role="tabpanel" className="tab-body">
              <p className="small muted">
                Scan the QR sticker beside a door. Your phone's camera app can open its link directly, or take a photo of
                it here.
              </p>
              <div className="row">
                <label className="button">
                  Scan a QR photo
                  <input type="file" accept="image/*" capture="environment" className="visually-hidden" disabled={busy !== null} onChange={scanQr} />
                </label>
                <button type="button" className="link" onClick={onShowQr}>
                  Print QR stickers
                </button>
              </div>
            </div>
          )}

          {tab === "pick" && (
            <div role="tabpanel" className="tab-body">
              <select value="" onChange={(e) => pick(e.target.value)} aria-label="Pick where you are" className="full">
                <option value="">Choose a room or landmark…</option>
                {building.floors.map((floor) => (
                  <optgroup key={floor.floor} label={`Floor ${floor.floor}`}>
                    {floor.rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.id} · {r.name}
                      </option>
                    ))}
                    {floor.nodes
                      .filter((n) => n.type === "stairs" || n.type === "elevator")
                      .map((n) => (
                        <option key={n.id} value={n.id}>
                          {capitalize(n.label ?? n.type)} (floor {n.floor})
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
              <p className="small muted">Or tap a room on the map and choose "I'm here".</p>
            </div>
          )}
        </>
      )}

      {busy && (
        <p className="small muted" role="status">
          {busy}
        </p>
      )}
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
