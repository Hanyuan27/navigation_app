import { useEffect, useRef, useState } from "react";
import type { RoutePlan, Step } from "../types";
import { capitalize } from "../appTypes";
import { formatDuration } from "../lib/geometry";
import { speak, speechSupported, stopSpeaking } from "../lib/speech";
import Icon, { type IconName } from "./Icon";

// The A* route as turn-by-turn steps with checkpoints, plus voice guidance.

interface Props {
  route: RoutePlan | null;
  error: string | null;
  loading: boolean;
  onLost: () => void;
  variant: "side" | "card"; // beside the map, or a card in the side panel
}

function stepIcon(step: Step): IconName {
  if (step.kind === "start") return "dot";
  if (step.kind === "arrive") return "flag";
  if (step.kind === "floor_change") return "floors";
  if (step.text.startsWith("Turn left")) return "left";
  if (step.text.startsWith("Turn right")) return "right";
  return "up";
}

export default function RoutePanel({ route, error, loading, onLost, variant }: Props) {
  const [speaking, setSpeaking] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const hadRoute = useRef(false);

  // In the side panel, bring a newly found route into view.
  useEffect(() => {
    if (route && !hadRoute.current && variant === "card") {
      panel.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    hadRoute.current = route !== null;
  }, [route, variant]);

  // A new route (or closing the panel) stops any guidance that is still playing.
  useEffect(() => {
    return () => {
      stopSpeaking();
      setSpeaking(false);
    };
  }, [route]);

  if (!route && !error && !loading) return null;

  const toggleVoice = () => {
    if (!route) return;
    if (speaking) {
      stopSpeaking();
      setSpeaking(false);
      return;
    }
    const lines = route.steps.flatMap((s) => (s.checkpoint ? [s.text, s.checkpoint] : [s.text]));
    setSpeaking(true);
    speak(lines, () => setSpeaking(false));
  };

  return (
    <section ref={panel} className={`route-panel ${variant}`} aria-labelledby="route-title" aria-busy={loading}>
      <header className="route-head">
        <h2 id="route-title">
          <Icon name="layers" size={18} /> Your route
        </h2>
        {loading && <span className="spinner" role="status" aria-label="Updating route" />}
      </header>

      {error && (
        <p className="status-line error" role="alert">
          <Icon name="alert" size={16} />
          <span>{error}</span>
        </p>
      )}

      {route && !error && (
        <>
          <div className="route-endpoints">
            <span className="endpoint">
              <span className="dot start" aria-hidden />
              <span>
                <small>From</small>
                {capitalize(route.start_label)}
              </span>
            </span>
            <span className="endpoint">
              <span className="dot goal" aria-hidden />
              <span>
                <small>To</small>
                {capitalize(route.goal_label)}
              </span>
            </span>
          </div>

          <div className="route-stats">
            <div>
              <strong>{formatDuration(route.walking_seconds)}</strong>
              <span>{route.validation.uses_elevator ? "incl. elevator wait" : "walking"}</span>
            </div>
            <div>
              <strong>{Math.round(route.distance)} m</strong>
              <span>distance</span>
            </div>
            <div>
              <strong>{route.floors.join(" → ")}</strong>
              <span>{route.floors.length > 1 ? "floors" : "floor"}</span>
            </div>
          </div>

          <div className="tags">
            {route.accessible && (
              <span className="tag ok">
                <Icon name="accessible" size={13} /> Step-free
              </span>
            )}
            {route.validation.uses_elevator && <span className="tag">Elevator</span>}
            {route.segments.some((s) => s.kind === "escalator") && <span className="tag warn">Escalator</span>}
            {route.segments.some((s) => s.kind === "stairs") && <span className="tag warn">Stairs</span>}
          </div>

          <ol className="timeline">
            {route.steps.map((step, i) => (
              <li key={i} className={`timeline-step kind-${step.kind}`}>
                <span className="timeline-icon" aria-hidden>
                  <Icon name={stepIcon(step)} size={15} />
                </span>
                <div className="timeline-text">
                  <p>{step.text}</p>
                  {step.checkpoint && (
                    <p className="checkpoint">
                      <Icon name="check" size={13} /> {step.checkpoint}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ol>

          <div className="route-actions">
            {speechSupported && (
              <button type="button" className="btn btn-secondary" onClick={toggleVoice} aria-pressed={speaking}>
                <Icon name={speaking ? "stop" : "volume"} />
                {speaking ? "Stop voice" : "Read aloud"}
              </button>
            )}
            <button type="button" className="btn btn-ghost" onClick={onLost}>
              <Icon name="refresh" />
              I'm lost
            </button>
          </div>

          <p className="hint">
            <Icon name={route.validation.valid ? "check" : "alert"} size={14} />
            {route.validation.valid
              ? `Checked by the route validator: connected, no closed passages${route.accessible ? ", no stairs" : ""}.`
              : `Validation problem: ${route.validation.issues.join("; ")}`}
          </p>
        </>
      )}

      {!route && !error && loading && <p className="muted">Finding the best route…</p>}
    </section>
  );
}
