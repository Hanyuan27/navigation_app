import { useMemo, useState, type FormEvent } from "react";
import { api } from "../api/client";
import type { Building, EdgePair, Room } from "../types";
import type { StartLocation } from "../appTypes";
import Icon from "./Icon";

// Step 3: where to? Accepts a room number or a description ("restroom",
// "tutoring"). Several equally good matches are ranked by walking time.

interface Props {
  building: Building;
  goal: string | null;
  goalLabel: string | null;
  start: StartLocation | null;
  accessible: boolean;
  closures: EdgePair[];
  onGoal: (ref: string | null) => void;
  onAccessible: (on: boolean) => void;
  onReopenAll: () => void;
}

interface Option {
  room: Room;
  reason: string;
  distance: number | null;
  seconds: number | null;
}

export default function DestinationPanel(props: Props) {
  const { building, goal, goalLabel, start, accessible, closures, onGoal, onAccessible, onReopenAll } = props;
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<Option[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rooms = useMemo(() => building.floors.flatMap((f) => f.rooms), [building]);
  // Quick picks: the distinct non-classroom places in the data (restrooms, labs, offices...).
  const quickPicks = useMemo(
    () => [...new Set(rooms.filter((r) => r.type !== "classroom").map((r) => r.name))].slice(0, 8),
    [rooms],
  );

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
    const exact = rooms.find((r) => r.id.toLowerCase() === text.toLowerCase());
    if (exact) {
      choose(exact.id);
      return;
    }
    setBusy(true);
    try {
      const found = await api.searchRooms(text);
      if (!found.length) {
        setError(`No room on the map matches "${text}". Try a room number like F1201, or a word like "restroom".`);
        return;
      }
      const best = found.filter((m) => m.score >= found[0].score - 1e-9);
      if (best.length === 1) {
        choose(best[0].room.id);
        return;
      }
      let ranked: Option[] = found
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
                placeholder={goal ? "Change destination…" : "e.g. F1201 or computer lab"}
                autoComplete="off"
                maxLength={200}
              />
            </span>
          </label>
          <datalist id="room-options">
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} · floor {r.floor}
              </option>
            ))}
          </datalist>
          <button type="submit" className="btn btn-primary" disabled={!query.trim() || busy}>
            Go
          </button>
        </form>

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
                  {o.room.id} {o.room.name}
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
            <span>Elevators only, never stairs</span>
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
