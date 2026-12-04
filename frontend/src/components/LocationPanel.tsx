import { useState, type ChangeEvent, type FormEvent } from "react";
import { api } from "../api/client";
import type { Building, Candidate, Health, LocateResult } from "../types";
import { capitalize, type LocationSource, type PendingLocation, type StartLocation } from "../appTypes";
import { photoToJpegBase64 } from "../lib/media";

// Device coordinates are geographic. Indoor routes start at a confirmed map landmark.

type Tab = "device" | "scene" | "sign" | "pick";

interface Props {
  building: Building;
  health: Health | null;
  start: StartLocation | null;
  pending: PendingLocation | null;
  onPending: (pending: PendingLocation | null) => void;
  onConfirm: (candidate: Candidate, source: LocationSource) => void;
}

const SOURCE_TEXT: Record<LocationSource, string> = {
  sign: "door sign",
  photo: "sign photo",
  scene: "scene photo",
  pick: "your pick",
  map: "the map",
  agent: "the assistant",
};

export default function LocationPanel({ building, health, start, pending, onPending, onConfirm }: Props) {
  const [tab, setTab] = useState<Tab>("device");
  const [text, setText] = useState("");
  const [floorHint, setFloorHint] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [devicePosition, setDevicePosition] = useState<GeolocationCoordinates | null>(null);
  const [locating, setLocating] = useState(false);
  const [deviceError, setDeviceError] = useState<string | null>(null);

  const openAIAvailable = health?.agent.mode === "openai";
  const sceneResult = pending && "observations" in pending.result ? pending.result : null;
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
    void run("Reading the sign with OpenAI…", "photo", async () =>
      api.locateImage(await photoToJpegBase64(file), "image/jpeg", hint),
    );
  };

  const readScenePhoto = (e: ChangeEvent<HTMLInputElement>) => {
    const file = takeFile(e);
    if (file) {
      void run("Looking for visible location clues…", "scene", async () =>
        api.locateScene(await photoToJpegBase64(file, 2048)),
      );
    }
  };

  const locateDevice = () => {
    setDeviceError(null);
    setDevicePosition(null);
    if (!window.isSecureContext || !navigator.geolocation) {
      setDeviceError("Device location needs a supported browser on HTTPS or localhost. Use a door sign or pick a landmark.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setDevicePosition(coords);
        setLocating(false);
      },
      ({ code }) => {
        setDeviceError(
          code === 1 ? "Location permission is blocked. Allow it in browser settings or pick a landmark."
            : code === 3 ? "Location took too long. Try again or pick a landmark."
              : "Your device could not determine its location. Try again or pick a landmark.",
        );
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 0 },
    );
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
          {sceneResult && sceneResult.observations.length > 0 && (
            <p className="small muted">Visible clues · {sceneResult.observations.join(" · ")}</p>
          )}
          {sceneResult?.address && (
            <div className="notice">
              {sceneResult.address.place && <strong>{sceneResult.address.place}</strong>}
              <p>
                {sceneResult.address.address}
                {sceneResult.address.sources.map((source, i) => (
                  <span key={source.url}>
                    {" "}
                    <a href={source.url} target="_blank" rel="noreferrer" aria-label={source.title}>
                      [{i + 1}]
                    </a>
                  </span>
                ))}
              </p>
            </div>
          )}
          {pending.result.reading && (
            <p className="small muted">
              OpenAI read “{pending.result.reading.room_number || "?"}”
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
                {pending.result.candidates.map((c) => {
                  const point = sceneResult?.candidates.find((match) => match.node === c.node);
                  return (
                    <button key={c.node} type="button" className="candidate" onClick={() => confirm(c, pending.source)}>
                      <span className="candidate-label">
                        {pending.result.status === "exact" ? `Yes, I'm at ${c.label}` : capitalize(c.label)}
                      </span>
                      <span className="candidate-meta">
                        {point && `Building ${point.building} · `}floor {c.floor} · {c.reason}
                        {point && ` · Map x ${point.x.toFixed(1)} m, y ${point.y.toFixed(1)} m`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
          <button type="button" className="link" onClick={() => onPending(null)}>
            {pending.result.candidates.length ? "None of these, try again" : sceneResult?.address ? "Done" : "Try again"}
          </button>
        </div>
      )}

      {showForm && !pending && (
        <>
          <div className="tabs" role="tablist" aria-label="How to find your location">
            {(
              [
                ["device", "Device location"],
                ["scene", "Scene photo"],
                ["sign", "Door sign"],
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

          {tab === "device" && (
            <div role="tabpanel" className="tab-body">
              <p className="small muted">
                Check your approximate geographic position. The demo floor plans have no geographic coordinates, so use
                a door sign or pick a landmark to start an indoor route.
              </p>
              <button id="device-location-button" type="button" onClick={locateDevice} disabled={locating}>
                {locating ? "Getting your location…" : "Use my location"}
              </button>
              {devicePosition && (
                <div className="notice" role="status">
                  <strong>Approximate device location</strong>
                  <p className="small">
                    {devicePosition.latitude.toFixed(5)}°, {devicePosition.longitude.toFixed(5)}°
                    {" · Accuracy ±"}{Math.max(1, Math.ceil(devicePosition.accuracy))} m
                  </p>
                </div>
              )}
              {deviceError && <p className="notice error" role="alert">{deviceError}</p>}
            </div>
          )}

          {tab === "scene" && (
            <div role="tabpanel" className="tab-body">
              <p className="small muted">
                Include a room number, street address, or named landmark. OpenAI looks for a map match or a possible
                address. The selected photo is sent to OpenAI.
              </p>
              <label className={`button${openAIAvailable ? "" : " disabled"}`} aria-disabled={!openAIAvailable}>
                Take or upload a scene photo
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="visually-hidden"
                  disabled={!openAIAvailable || busy !== null}
                  onChange={readScenePhoto}
                />
              </label>
              {!openAIAvailable && (
                <p className="small muted">Scene photos need OpenAI. You can still type a door number or pick a landmark.</p>
              )}
            </div>
          )}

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
                <label className={`button secondary${openAIAvailable ? "" : " disabled"}`} aria-disabled={!openAIAvailable}>
                  Take a photo of the sign
                  <input type="file" accept="image/*" capture="environment" className="visually-hidden" disabled={!openAIAvailable || busy !== null} onChange={readSignPhoto} />
                </label>
              </div>
              <p className="small muted">
                {openAIAvailable
                  ? "The photo is sent to OpenAI to read the room number. You confirm the result."
                  : "Photo reading needs OpenAI. You can still type the room number."}
              </p>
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
