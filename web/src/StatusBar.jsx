import { spaced } from "./api";

/** Always-visible live reader/card indicator (like the NFC status in a phone's status bar). */
export default function StatusBar({ status }) {
  const { readers, card, busy, offline, loaded, progress, error } = status;
  let tone = "bg-muted", text = "Connecting…";
  if (offline) { tone = "bg-danger"; text = "Server not reachable. Is it still running?"; }
  else if (error) { tone = "bg-danger"; text = "Reader service error. See the Read tab"; }
  else if (loaded && !readers.length) { tone = "bg-danger"; text = "No reader found. Plug in the ACR122U (is pcscd running?)"; }
  else if (loaded && busy) { tone = "bg-warning"; text = progress || "Working…"; }
  else if (loaded && card) { tone = "bg-success"; text = `Card detected · UID ${spaced(card.uid)}`; }
  else if (loaded) { tone = "bg-warning"; text = "Reader ready · place a card on it"; }
  return (
    <div role="status" aria-live="polite" className="flex items-center gap-2 rounded-full border border-border px-3 py-1.5 text-sm">
      <span className={`size-2.5 rounded-full ${tone} ${card && !busy ? "animate-pulse" : ""}`} />
      <span className="hex">{text}</span>
    </div>
  );
}
