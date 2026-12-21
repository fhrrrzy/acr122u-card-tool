import { Chip } from "@heroui/react";
import { spaced } from "./api";
import { Empty } from "./ui";

/** Live view of the reader and the card on it. Updates by itself (polled every ~1.5 s). */
export default function LiveCard({ status, events = [], compact = false, label = "Card on the reader" }) {
  const { readers, card, busy, offline, loaded, progress, error } = status;
  if (!loaded) return <p className="text-sm text-muted">Connecting to the reader…</p>;
  if (offline) return <Empty title="Can’t reach the local server">Start it with <span className="hex">python3 -m acr122u.server</span>. This page reconnects by itself.</Empty>;
  if (error) return <Empty title="The reader service has a problem">{error}</Empty>;
  if (!readers.length) return <Empty title="No reader connected">Plug in the ACR122U. It is detected automatically.</Empty>;
  if (busy) return <div className="flex items-center gap-2 text-sm"><Chip color="warning" size="sm">Busy</Chip>{progress || "Working with the card…"}</div>;
  if (!card) return compact
    ? <div className="flex items-center gap-2 text-sm"><Chip color="warning" size="sm">Waiting</Chip>Place the card on the reader.</div>
    : <Empty title="Place a card on the reader">MIFARE Classic cards are detected automatically. Nothing to click.</Empty>;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Chip color="success" size="sm">{label}</Chip>
        <span className="font-medium">{card.type}</span>
        <span className="hex text-sm">UID {spaced(card.uid)}</span>
      </div>
      {!compact && (
        <dl className="grid grid-cols-[5rem_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-muted">BCC</dt><dd className="hex">{card.bcc ?? "n/a"}</dd>
          <dt className="text-muted">ATR</dt><dd className="hex break-all">{spaced(card.atr)}</dd>
          <dt className="text-muted">Reader</dt><dd>{readers[0]}</dd>
        </dl>
      )}
      {!compact && events.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted">Recent activity ({events.length})</summary>
          <ul className="mt-2 flex flex-col gap-1">{events.slice(0, 8).map((e) => (
            <li key={e.t} className="hex text-xs"><span className={e.kind === "placed" ? "text-success" : "text-muted"}>{e.kind === "placed" ? "● placed " : "○ removed"}</span> {spaced(e.uid || "")} · {new Date(e.t).toLocaleTimeString()}</li>))}</ul>
        </details>
      )}
    </div>
  );
}
