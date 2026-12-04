import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import type { Building } from "../types";
import { capitalize } from "../appTypes";

// Printable QR stickers, one per door and per stairs/elevator. A sticker
// opens the app with that spot proposed as the start (the user confirms it).

interface Props {
  building: Building;
  onClose: () => void;
}

interface Sticker {
  id: string;
  title: string;
  subtitle: string;
  url: string;
}

export default function QrSheet({ building, onClose }: Props) {
  const origin = window.location.origin;
  const isLocal = /^(localhost|127\.|\[::1\])/.test(window.location.hostname);
  const stickers = useMemo<Sticker[]>(
    () =>
      building.floors
        .flatMap((floor) => [
          ...floor.rooms.map((r) => ({ id: r.id, title: r.id, subtitle: `${r.name} · floor ${floor.floor}` })),
          ...floor.nodes
            .filter((n) => n.type === "stairs" || n.type === "elevator")
            .map((n) => ({ id: n.id, title: capitalize(n.label ?? n.type), subtitle: `floor ${floor.floor}` })),
        ])
        .map((s) => ({ ...s, url: `${origin}/?at=${encodeURIComponent(s.id)}` })),
    [building, origin],
  );
  const [images, setImages] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    Promise.all(
      stickers.map(async (s) => [s.id, await QRCode.toDataURL(s.url, { margin: 1, width: 240 })] as const),
    ).then((entries) => {
      if (!cancelled) setImages(Object.fromEntries(entries));
    });
    return () => {
      cancelled = true;
    };
  }, [stickers]);

  useEffect(() => {
    document.body.classList.add("qr-open");
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.classList.remove("qr-open");
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="qr-title">
      <div className="modal qr-sheet">
        <div className="card-head no-print">
          <h2 id="qr-title">QR stickers</h2>
          <div className="row">
            <button type="button" onClick={() => window.print()}>
              Print
            </button>
            <button type="button" className="secondary" onClick={onClose} autoFocus>
              Close
            </button>
          </div>
        </div>
        <p className="small muted no-print">
          Stick each code next to its door. Scanning it opens this app with that spot proposed as the starting point.
        </p>
        {isLocal && (
          <p className="notice warn no-print">
            This page is open on localhost, so the printed links would only work on this computer. Open the app through
            this computer's network address first (start the dev server with <code>npm run dev -- --host</code>).
          </p>
        )}
        <div className="qr-grid">
          {stickers.map((s) => (
            <figure key={s.id} className="qr-card">
              {images[s.id] ? (
                <img src={images[s.id]} alt={`QR code for ${s.title}`} width={140} height={140} />
              ) : (
                <div className="qr-placeholder" aria-hidden />
              )}
              <figcaption>
                <strong>{s.title}</strong>
                <span>{s.subtitle}</span>
                <span className="qr-hint">Scan to navigate from here</span>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </div>
  );
}
