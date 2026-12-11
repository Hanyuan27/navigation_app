import { useMemo, useState, type FormEvent } from "react";
import { api } from "../api/client";
import type { Building, EdgePair, Room } from "../types";
import type { StartLocation } from "../appTypes";
import { roomTitle } from "../lib/geometry";
import Icon from "./Icon";

// Step 3: where to? Accepts a room number or a description ("restroom",
// "tutoring"). Several equally good matches are ranked by walking time. The
// rooms of the user's classes and their professors' offices in this building
// are one tap away.

interface Props {
  building: Building;
  buildingId: string | null; // the building on the map: routes stay inside one building
  goal: string | null;
  goalLabel: string | null;
  start: StartLocation | null;
  accessible: boolean;
  closures: EdgePair[];
  classPicks: ClassPick[]; // the user's classes in this building
  officePicks: ClassPick[]; // the offices of the user's professors in this building
  onGoal: (ref: string | null) => void;
  onAccessible: (on: boolean) => void;
  onReopenAll: () => void;
}

export interface ClassPick {
  room: string; // room id
  label: string; // "MAT 206 · F1304", or "Dr. Ana Ruiz · F1205" for an office
}

interface Option {
  room: Room;
  reason: string;
  distance: number | null;
  seconds: number | null;
}

export default function DestinationPanel(props: Props) {
  const {
    building, buildingId, goal, goalLabel, start, accessible, closures, classPicks, officePicks, onGoal, onAccessible, onReopenAll,
  } = props;
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<Option[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rooms = useMemo(
    () => building.floors.filter((f) => buildingId === null || f.building === buildingId).flatMap((f) => f.rooms),
    [building, buildingId],
  );
  // Quick picks: the named places in this building (restrooms, labs, offices...), each once.
  const quickPicks = useMemo(
    () =>
      [
        ...new Set(
          rooms
            .filter((r) => r.type !== "classroom" && r.type !== "room" && r.name && r.name !== r.id)
            .map((r) => r.label ?? r.name),
        ),
      ].slice(0, 8),
    [rooms],
  );
  const example = rooms.find((r) => r.numbered)?.id ?? "F1301";

  const choose = (id: string) => {
    onGoal(id);
    setQuery("");
    setOptions(null);
    setError(null);
  };

  async function search(raw: string) {
    const text = raw.trim();
    if (!text) return;
    setError(null);
    setOptions(null);
    const lowered = text.toLowerCase();
    // A name can repeat on every floor ("Men's Restroom"): then rank them below instead.
    const exact = rooms.filter((r) => r.id.toLowerCase() === lowered || (!r.numbered && r.name.toLowerCase() === lowered));
    if (exact.length === 1) {
      choose(exact[0].id);
      return;
    }
    setBusy(true);
    try {
      const floor = start && start.building === buildingId ? start.floor : null;
      const found = await api.searchRooms(text, buildingId, floor);
      if (!found.length) {
        setError(`No room on the map matches "${text}". Try a room number like ${example}, or a word like "restroom".`);
        return;
      }
      const best = found.filter((m) => m.score >= found[0].score - 1e-9);
      if (best.length === 1) {
        choose(best[0].room.id);
        return;
      }
      // Offer only the equally good matches: "Writing Center" on three floors should not
      // bring in a nearer "Media Center" as the top choice.
      let ranked: Option[] = best
        .slice(0, 6)
        .map((m) => ({ room: m.room, reason: m.reason, distance: null, seconds: null }));
      if (start) {
        const plans = await Promise.all(
          ranked.map((o) =>
            api.route({ start: start.node, goal: o.room.id, accessible, blocked_edges: closures }).catch(() => null),
          ),
        );
        ranked = ranked
          .map((o, i) => ({ ...o, distance: plans[i]?.distance ?? null, seconds: plans[i]?.walking_seconds ?? null }))
          .sort((a, b) => (a.seconds ?? Infinity) - (b.seconds ?? Infinity));
      }
      setOptions(ranked);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void search(query);
  };

  return (
    <section className={`step-card${goal ? " done" : ""}`} aria-labelledby="to-title">
      <header className="step-head">
        <span className="step-badge" aria-hidden>
          {goal ? <Icon name="check" size={14} /> : 3}
        </span>
        <div className="step-titles">
          <h2 id="to-title">Where to?</h2>
          <p className="step-sub">
            {goal ? <strong>{goalLabel ?? goal}</strong> : "A room number, or what you need: restroom, lab…"}
          </p>
        </div>
        {goal && (
          <button type="button" className="link" onClick={() => onGoal(null)}>
            Clear
          </button>
        )}
      </header>

      <div className="step-body">
        <form className="field-row" onSubmit={submit}>
          <label className="field" htmlFor="goal-input">
            <span className="visually-hidden">Destination room number or place</span>
            <span className="input-wrap">
              <Icon name="search" />
              <input
                id="goal-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                list="room-options"
                placeholder={goal ? "Change destination…" : `e.g. ${example} or restroom`}
                autoComplete="off"
                maxLength={200}
              />
            </span>
          </label>
          <datalist id="room-options">
            {rooms.map((r) => (
              <option key={r.id} value={r.numbered ? r.id : r.name}>
                {r.numbered && r.name ? `${r.name} · ` : ""}floor {r.floor}
              </option>
            ))}
          </datalist>
          <button type="submit" className="btn btn-primary" disabled={!query.trim() || busy}>
            Go
          </button>
        </form>

        {!options && classPicks.length > 0 && (
          <div className="chips class-picks" role="group" aria-label="Your classes">
            {classPicks.map((pick) => (
              <button
                key={`${pick.room}-${pick.label}`}
                type="button"
                className="chip class-chip"
                aria-pressed={goal === pick.room}
                onClick={() => choose(pick.room)}
              >
                <Icon name="calendar" size={13} />
                {pick.label}
              </button>
            ))}
          </div>
        )}

        {!options && officePicks.length > 0 && (
          <div className="chips class-picks" role="group" aria-label="Your professors' offices">
            {officePicks.map((pick) => (
              <button
                key={`${pick.room}-${pick.label}`}
                type="button"
                className="chip office-chip"
                aria-pressed={goal === pick.room}
                onClick={() => choose(pick.room)}
              >
                <Icon name="user" size={13} />
                {pick.label}
              </button>
            ))}
          </div>
        )}

        {!options && (
          <div className="chips" aria-label="Quick destinations">
            {quickPicks.map((name) => (
              <button key={name} type="button" className="chip" onClick={() => void search(name)} disabled={busy}>
                {name}
              </button>
            ))}
          </div>
        )}

        {options && (
          <div className="candidate-list" role="list" aria-label="Matching rooms">
            <p className="list-title">{start ? "Matches, nearest first" : "Several rooms match. Pick one:"}</p>
            {options.map((o, i) => (
              <button
                key={o.room.id}
                type="button"
                className="candidate"
                role="listitem"
                onClick={() => choose(o.room.id)}
              >
                <span className="candidate-label">
                  {roomTitle(o.room)}
                  {start && i === 0 && o.seconds !== null && <span className="tag ok">nearest</span>}
                </span>
                <span className="candidate-meta">
                  Floor {o.room.floor}
                  {o.distance !== null ? ` · ${Math.round(o.distance)} m` : ""} · {o.reason}
                </span>
              </button>
            ))}
            <button type="button" className="link self-start" onClick={() => setOptions(null)}>
              Cancel
            </button>
          </div>
        )}

        {error && (
          <p className="status-line error" role="alert">
            <Icon name="alert" size={16} />
            <span>{error}</span>
          </p>
        )}

        <label className="switch">
          <input type="checkbox" checked={accessible} onChange={(e) => onAccessible(e.target.checked)} />
          <span className="switch-track" aria-hidden />
          <span className="switch-text">
            <strong>
              <Icon name="accessible" size={16} /> Step-free route
            </strong>
            <span>Elevators only, never stairs or escalators</span>
          </span>
        </label>

        <p className="hint">
          <Icon name="info" size={14} />
          {closures.length ? (
            <span>
              {closures.length} passage{closures.length > 1 ? "s" : ""} marked closed.{" "}
              <button type="button" className="link" onClick={onReopenAll}>
                Reopen all
              </button>
            </span>
          ) : (
            "Corridor closed? Tap it on the 2D plan and the route goes around it."
          )}
        </p>
      </div>
    </section>
  );
}
