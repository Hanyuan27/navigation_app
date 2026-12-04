import { useEffect, useRef, useState } from "react";
import type { RoutePlan, Step } from "../types";
import { capitalize } from "../appTypes";
import { formatDuration } from "../lib/geometry";
import { speak, speechSupported, stopSpeaking } from "../lib/speech";

// Step 3: the A* route as turn-by-turn steps with checkpoints, plus voice.

interface Props {
  route: RoutePlan | null;
  error: string | null;
  loading: boolean;
  onLost: () => void;
  variant: "side" | "card"; // beside the map, or a card in the sidebar
}

function icon(step: Step): string {
  if (step.kind === "start") return "●";
  if (step.kind === "arrive") return "⚑";
  if (step.kind === "floor_change") return "⇅";
  if (step.text.startsWith("Turn left")) return "↰";
  if (step.text.startsWith("Turn right")) return "↱";
  return "↑";
}

export default function RoutePanel({ route, error, loading, onLost, variant }: Props) {
  const [speaking, setSpeaking] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const hadRoute = useRef(false);

  // In the sidebar, bring a newly found route into view.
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
    <section ref={panel} className={`card route-panel ${variant}`} aria-labelledby="route-title" aria-busy={loading}>
      <div className="card-head">
        <h2 id="route-title">
          <span className="step-no">3</span> Route
        </h2>
        {loading && <span className="spinner" role="status" aria-label="Updating route" />}
      </div>

      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}

      {route && !error && (
        <>
          <p className="route-endpoints">
            <span className="dot start" aria-hidden /> {capitalize(route.start_label)}
            <span aria-hidden> → </span>
            <span className="dot goal" aria-hidden /> {capitalize(route.goal_label)}
          </p>

          <div className="route-stats">
            <div>
              <strong>{Math.round(route.distance)} m</strong>
              <span>distance</span>
            </div>
            <div>
              <strong>{formatDuration(route.walking_seconds)}</strong>
              <span>{route.validation.uses_elevator ? "incl. elevator wait" : "walking"}</span>
            </div>
            <div>
              <strong>{route.floors.join(" → ")}</strong>
              <span>{route.floors.length > 1 ? "floors" : "floor"}</span>
            </div>
          </div>

          <div className="badges">
            {route.accessible && <span className="badge ok">Step-free</span>}
            {route.validation.uses_elevator && <span className="badge">Elevator</span>}
            {route.validation.uses_stairs && <span className="badge warn">Stairs</span>}
          </div>

          <ol className="steps">
            {route.steps.map((step, i) => (
              <li key={i} className={`step step-${step.kind}`}>
                <span className="step-icon" aria-hidden>
                  {icon(step)}
                </span>
                <div>
                  <p>{step.text}</p>
                  {step.checkpoint && <p className="checkpoint">✓ {step.checkpoint}</p>}
                </div>
              </li>
            ))}
          </ol>

          <div className="row">
            {speechSupported && (
              <button type="button" onClick={toggleVoice} aria-pressed={speaking}>
                {speaking ? "Stop voice" : "Read aloud"}
              </button>
            )}
            <button type="button" className="secondary" onClick={onLost}>
              I'm lost, update location
            </button>
          </div>

          <p className="small muted">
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
