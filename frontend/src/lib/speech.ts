// Voice guidance (text-to-speech) and voice input, both built into the browser.

export const speechSupported = typeof window !== "undefined" && "speechSynthesis" in window;

export function speak(lines: string[], onEnd?: () => void): void {
  if (!speechSupported) return;
  window.speechSynthesis.cancel();
  lines.forEach((line, i) => {
    const utterance = new SpeechSynthesisUtterance(line);
    utterance.rate = 0.95;
    if (i === lines.length - 1 && onEnd) {
      utterance.onend = onEnd;
      utterance.onerror = onEnd;
    }
    window.speechSynthesis.speak(utterance);
  });
}

export function stopSpeaking(): void {
  if (speechSupported) window.speechSynthesis.cancel();
}

// Minimal typing for the Web Speech recognition API (not in lib.dom).
interface RecognitionResultEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}
interface Recognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: RecognitionResultEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
type RecognitionCtor = new () => Recognition;

const RecognitionImpl: RecognitionCtor | undefined =
  typeof window === "undefined"
    ? undefined
    : ((window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor })
        .SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: RecognitionCtor }).webkitSpeechRecognition);

export const listeningSupported = Boolean(RecognitionImpl);

/** Listen for one spoken phrase. Returns a function that stops listening early. */
export function listenOnce(onText: (text: string) => void, onEnd: () => void): () => void {
  if (!RecognitionImpl) {
    onEnd();
    return () => {};
  }
  const recognition = new RecognitionImpl();
  recognition.lang = navigator.language || "en-US";
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;
  recognition.onresult = (event) => {
    const text = event.results[0]?.[0]?.transcript?.trim();
    if (text) onText(text);
  };
  recognition.onerror = onEnd;
  recognition.onend = onEnd;
  recognition.start();
  return () => recognition.stop();
}
