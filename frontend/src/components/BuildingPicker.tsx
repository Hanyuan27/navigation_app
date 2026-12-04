import { useState } from "react";
import type { Campus, CampusBuilding } from "../types";
import { formatFloors, type CampusSource } from "../appTypes";
import { formatDistance, getPosition, guessBuilding, type BuildingGuess } from "../lib/campus";
import Icon from "./Icon";

// Step 1: which building? The device location suggests Fiterman Hall or the
// Main Building (the coordinates stay in the browser), or the user taps one.
// The room number in step 2 has the final say: its letter names the building.

interface Props {
  campus: Campus;
  selected: string | null;
  source: CampusSource | null;
  onSelect: (id: string, source: CampusSource) => void;
}

const SOURCE_TEXT: Record<CampusSource, string> = {
  location: "from your location",
  manual: "chosen by you",
  room: "from the room number",
};

function streetOf(building: CampusBuilding): string {
  return building.address.split(",")[0];
}

function GuessLine({ guess }: { guess: BuildingGuess }) {
  const accuracy = guess.accuracy > 0 ? ` (±${formatDistance(guess.accuracy)})` : "";
  if (guess.kind === "inside" || guess.kind === "near") {
    return (
      <p className="status-line ok" role="status">
        <Icon name="check" size={16} />
        <span>
          {guess.kind === "inside" ? (
            <>
              You're at <strong>{guess.building.name}</strong>
            </>
          ) : (
            <>
              Closest building: <strong>{guess.building.name}</strong>, about {formatDistance(guess.distance)} away
            </>
          )}
          <span className="muted">{accuracy}</span>
        </span>
      </p>
    );
  }
  if (guess.kind === "unsure") {
    return (
      <p className="status-line warn" role="status">
        <Icon name="info" size={16} />
        <span>
          You seem to be between <strong>{guess.building.name}</strong> and <strong>{guess.other?.name}</strong>
          {accuracy}. Tap the one you're in.
        </span>
      </p>
    );
  }
  return (
    <p className="status-line warn" role="status">
      <Icon name="info" size={16} />
      <span>
        You're about {formatDistance(guess.distance)} from {guess.building.name}, so you may not be on campus. Choose
        the building you're heading into.
      </span>
    </p>
  );
}

export default function BuildingPicker({ campus, selected, source, onSelect }: Props) {
  const [open, setOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [guess, setGuess] = useState<BuildingGuess | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A building set from elsewhere (the room number) closes the picker.
  const [shownFor, setShownFor] = useState(selected);
  if (shownFor !== selected) {
    setShownFor(selected);
    setOpen(false);
  }

  const current = campus.buildings.find((b) => b.id === selected) ?? null;
  const expanded = open || current === null;

  const choose = (id: string, how: CampusSource) => {
    onSelect(id, how);
    setOpen(false);
  };

  const detect = async () => {
    setLocating(true);
    setError(null);
    setGuess(null);
    try {
      const found = guessBuilding(campus.buildings, await getPosition());
      setGuess(found);
      if (found && (found.kind === "inside" || found.kind === "near")) choose(found.building.id, "location");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLocating(false);
    }
  };

  const suggested = new Set(
    guess?.kind === "unsure" ? [guess.building.id, guess.other?.id] : guess?.kind === "far" ? [guess.building.id] : [],
  );

  return (
    <section className={`step-card${current ? " done" : ""}`} aria-labelledby="building-title">
      <header className="step-head">
        <span className="step-badge" aria-hidden>
          {current ? <Icon name="check" size={14} /> : 1}
        </span>
        <div className="step-titles">
          <h2 id="building-title">Which building?</h2>
          <p className="step-sub">
            {current ? (
              <>
                <strong>{current.name}</strong> · {source ? SOURCE_TEXT[source] : "selected"}
              </>
            ) : (
              "Use your location, or tap your building"
            )}
          </p>
        </div>
        {current && !open && (
          <button type="button" className="link" onClick={() => setOpen(true)}>
            Change
          </button>
        )}
      </header>

      {expanded && (
        <div className="step-body">
          <button type="button" className="btn btn-primary btn-block" onClick={() => void detect()} disabled={locating}>
            {locating ? <span className="spinner light" aria-hidden /> : <Icon name="locate" />}
            {locating ? "Finding your building…" : "Use my location"}
          </button>

          {guess && <GuessLine guess={guess} />}
          {error && (
            <p className="status-line error" role="alert">
              <Icon name="alert" size={16} />
              <span>{error} Tap your building below.</span>
            </p>
          )}

          <div className="building-tiles" role="group" aria-label="Campus buildings">
            {campus.buildings.map((b) => (
              <button
                key={b.id}
                type="button"
                className={`building-tile${b.id === selected ? " selected" : ""}${suggested.has(b.id) ? " suggested" : ""}`}
                aria-pressed={b.id === selected}
                onClick={() => choose(b.id, "manual")}
              >
                <span className="tile-top">
                  <span className="tile-icon">
                    <Icon name="building" size={20} />
                  </span>
                  {b.id === selected && <Icon name="check" size={16} className="tile-check" />}
                </span>
                <span className="tile-name">{b.name}</span>
                <span className="tile-meta">{streetOf(b)}</span>
                <span className="tile-tags">
                  <span className="tag">Rooms {b.room_prefixes.join(" / ")}</span>
                  {b.mapped_floors.length > 0 ? (
                    <span className="tag ok">
                      Map: floor{b.mapped_floors.length > 1 ? "s" : ""} {formatFloors(b.mapped_floors)}
                    </span>
                  ) : (
                    <span className="tag">No indoor map yet</span>
                  )}
                </span>
              </button>
            ))}
          </div>

          <p className="hint">
            <Icon name="info" size={14} />
            Your location stays on this device and only picks the building. The room number in step 2 sets your floor.
          </p>
          {current && open && (
            <button type="button" className="link self-start" onClick={() => setOpen(false)}>
              Keep {current.name}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
