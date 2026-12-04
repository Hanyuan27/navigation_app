import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Health } from "../types";
import type { ChatMessage } from "../appTypes";
import { listenOnce, listeningSupported } from "../lib/speech";

// Natural-language entry point (design doc section 6). The assistant only
// chooses which map tools to call; routes always come from the A* planner.

interface Props {
  health: Health | null;
  messages: ChatMessage[];
  busy: boolean;
  onSend: (text: string) => void;
}

const EXAMPLES = [
  "I'm at F1205, take me to F1201",
  "From F1112 to the computer lab without stairs",
  "Where is the nearest restroom?",
];

export default function AgentChat({ health, messages, busy, onSend }: Props) {
  const [draft, setDraft] = useState("");
  const [listening, setListening] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const stopListening = useRef<(() => void) | null>(null);

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages.length, busy]);

  useEffect(() => () => stopListening.current?.(), []);

  const send = (text: string) => {
    const value = text.trim();
    if (!value || busy) return;
    onSend(value);
    setDraft("");
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    send(draft);
  };

  const toggleMic = () => {
    if (listening) {
      stopListening.current?.();
      return;
    }
    setListening(true);
    stopListening.current = listenOnce(
      (text) => setDraft(text),
      () => {
        setListening(false);
        stopListening.current = null;
      },
    );
  };

  const mode = health?.agent.mode;
  let lastNotice: string | null = null;

  return (
    <section className="card chat" aria-labelledby="chat-title">
      <div className="card-head">
        <h2 id="chat-title">Ask the assistant</h2>
        <span
          className={`badge${mode === "claude" ? " ai" : ""}`}
          title={mode === "claude" ? "Claude chooses the tools; A* computes the route" : (health?.agent.reason ?? "")}
        >
          {mode === "claude" ? `Claude · ${health?.agent.model}` : mode === "offline" ? "Offline rules" : "…"}
        </span>
      </div>

      <div className="chat-log" ref={logRef} aria-live="polite">
        {messages.length === 0 && (
          <p className="muted small">
            Say where you are and where you want to go, in any words. The assistant calls the map tools (find room,
            locate you, plan and check the route), so routes never come from guesses.
          </p>
        )}
        {messages.map((m, i) => {
          const notice = m.notice && m.notice !== lastNotice ? m.notice : null;
          if (m.notice) lastNotice = m.notice;
          return (
            <div key={i} className={`msg ${m.role}${m.error ? " error" : ""}`}>
              <p>{m.text}</p>
              {m.trace && m.trace.length > 0 && (
                <details className="trace">
                  <summary>
                    {m.trace.length} tool call{m.trace.length > 1 ? "s" : ""} ·{" "}
                    {m.mode === "claude" ? "Claude" : "offline rules"}
                  </summary>
                  <ol>
                    {m.trace.map((t, j) => (
                      <li key={j} className={t.ok ? "" : "fail"}>
                        <code>{t.tool}</code> {t.summary}
                      </li>
                    ))}
                  </ol>
                </details>
              )}
              {notice && <p className="msg-notice">{notice}</p>}
            </div>
          );
        })}
        {busy && (
          <div className="msg assistant typing" role="status" aria-label="The assistant is working">
            <span />
            <span />
            <span />
          </div>
        )}
      </div>

      {messages.length === 0 && (
        <div className="chips" aria-label="Example questions">
          {EXAMPLES.map((example) => (
            <button key={example} type="button" className="chip" onClick={() => send(example)} disabled={busy}>
              {example}
            </button>
          ))}
        </div>
      )}

      <form className="row" onSubmit={submit}>
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="e.g. Take me to F1201 without stairs"
          aria-label="Message the assistant"
          maxLength={1000}
          autoComplete="off"
        />
        {listeningSupported && (
          <button
            type="button"
            className={`icon${listening ? " live" : ""}`}
            onClick={toggleMic}
            aria-pressed={listening}
            aria-label={listening ? "Stop listening" : "Speak your question"}
            title={listening ? "Stop listening" : "Speak your question"}
          >
            🎤
          </button>
        )}
        <button type="submit" disabled={busy || !draft.trim()}>
          Send
        </button>
      </form>
    </section>
  );
}
