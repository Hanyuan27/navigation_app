import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Health } from "../types";
import type { ChatMessage } from "../appTypes";
import { listenOnce, listeningSupported } from "../lib/speech";
import Icon from "./Icon";

// Natural-language entry point (design doc section 7). The OpenAI agent only
// chooses which map tools to call; routes always come from the A* planner.
// Without OpenAI on the server the assistant is off and says so.

interface Props {
  health: Health | null;
  messages: ChatMessage[];
  busy: boolean;
  onSend: (text: string) => void;
}

const EXAMPLES = [
  "I'm at F1301, take me to the Men's Restroom",
  "From S531A to the Writing Center",
  "I'm at N599, where is the nearest restroom?",
];

export default function AgentChat({ health, messages, busy, onSend }: Props) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [listening, setListening] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const stopListening = useRef<(() => void) | null>(null);

  const available = health?.agent.available ?? false;

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages.length, busy, open]);

  useEffect(() => () => stopListening.current?.(), []);

  const send = (text: string) => {
    const value = text.trim();
    if (!value || busy || !available) return;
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

  let lastNotice: string | null = null;

  return (
    <section className={`assistant${open ? " open" : ""}`} aria-labelledby="chat-title">
      <button
        type="button"
        className="assistant-toggle"
        aria-expanded={open}
        aria-controls="assistant-body"
        onClick={() => setOpen((v) => !v)}
      >
        <span className="assistant-icon" aria-hidden>
          <Icon name="sparkles" size={18} />
        </span>
        <span className="assistant-titles">
          <span id="chat-title" className="assistant-title">
            Ask the assistant
          </span>
          <span className="assistant-sub">
            {health === null
              ? "Checking…"
              : available
                ? `OpenAI · ${health.agent.model} · routes still come from A*`
                : "Off: needs OpenAI on the server"}
          </span>
        </span>
        <Icon name="chevron" size={18} className="assistant-chevron" />
      </button>

      {open && (
        <div className="assistant-body" id="assistant-body">
          {!available && health !== null && (
            <p className="status-line warn">
              <Icon name="info" size={16} />
              <span>
                The assistant needs an OpenAI key on the server ({health.agent.reason ?? "not configured"}). Steps 1–3
                work without it.
              </span>
            </p>
          )}

          <div className="chat-log" ref={logRef} aria-live="polite">
            {messages.length === 0 && available && (
              <p className="hint">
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
                        {m.trace.length} tool call{m.trace.length > 1 ? "s" : ""}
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

          {messages.length === 0 && available && (
            <div className="chips" aria-label="Example questions">
              {EXAMPLES.map((example) => (
                <button key={example} type="button" className="chip" onClick={() => send(example)} disabled={busy}>
                  {example}
                </button>
              ))}
            </div>
          )}

          <form className="chat-form" onSubmit={submit}>
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={available ? "e.g. Take me to F1304 without stairs" : "Assistant unavailable"}
              aria-label="Message the assistant"
              maxLength={1000}
              autoComplete="off"
              disabled={!available}
            />
            {listeningSupported && (
              <button
                type="button"
                className={`btn btn-icon${listening ? " live" : ""}`}
                onClick={toggleMic}
                aria-pressed={listening}
                aria-label={listening ? "Stop listening" : "Speak your question"}
                title={listening ? "Stop listening" : "Speak your question"}
                disabled={!available}
              >
                <Icon name="mic" />
              </button>
            )}
            <button
              type="submit"
              className="btn btn-primary btn-icon"
              disabled={!available || busy || !draft.trim()}
              aria-label="Send"
              title="Send"
            >
              <Icon name="send" />
            </button>
          </form>
        </div>
      )}
    </section>
  );
}
