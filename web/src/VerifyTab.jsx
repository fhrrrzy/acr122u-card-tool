import { useEffect, useRef, useState } from "react";
import { Button, Card, Chip } from "@heroui/react";
import { api, download, spaced } from "./api";
import { useAction } from "./hooks";
import { ConfirmDialog, Empty, ErrorBox, Note, Step, when } from "./ui";
import LiveCard from "./LiveCard";

const verdict = (r) =>
  r.error ? { label: "Couldn’t read", color: "danger" }
    : r.sameUid && r.matches ? { label: "Identical to the source (same UID, same data)", color: "success" }
    : r.matches ? { label: "Data matches, but the UID differs", color: "warning" }
    : r.compared === 0 ? { label: "Can’t compare: no key opens this card", color: "danger" }
    : { label: `Differs: ${r.differ.length} block${r.differ.length === 1 ? "" : "s"}`, color: "warning" };

/**
 * Pick a source card, then place cards one after another: each is read and compared with the
 * source automatically, so you can see which cards are already written (duplicates) and which still differ.
 */
export default function VerifyTab({ status, cards, session, setSession, writeFrom, go }) {
  const { source, scanning, results } = session;
  const set = (patch) => setSession((s) => ({ ...s, ...patch }));
  const [clearOpen, setClearOpen] = useState(false);
  const lastUid = useRef(null);
  const uid = status.card?.uid;

  const [pick, picking, pickErr] = useAction(async (c) => {
    const r = await api("cards/get", { id: c.id });
    set({ source: { id: c.id, name: r.name, dump: r.dump }, scanning: true });
    lastUid.current = null;
  });

  const [scan, scanningNow] = useAction(async (cardUid) => {
    let entry;
    try { entry = { ...(await api("verify", { dump: source.dump })), t: Date.now() }; }
    catch (e) { entry = { uid: cardUid, error: e.message, differ: [], noAccess: [], t: Date.now() }; }
    setSession((s) => {
      const prev = s.results.find((x) => x.uid === entry.uid);
      const rest = s.results.filter((x) => x.uid !== entry.uid);
      return { ...s, results: [{ ...entry, scans: (prev?.scans || 0) + 1 }, ...rest] };
    });
  });

  // A new card on the reader while scanning => verify it automatically
  useEffect(() => {
    if (!uid) { lastUid.current = null; return; }
    if (scanning && source && uid !== lastUid.current && !scanningNow && !status.busy) { lastUid.current = uid; scan(uid); }
  }, [uid, scanning, source]);

  const current = uid ? results.find((r) => r.uid === uid) : null;
  const counts = {
    ok: results.filter((r) => r.matches && r.sameUid).length,
    differ: results.filter((r) => !r.error && !(r.matches && r.sameUid) && r.compared > 0).length,
    bad: results.filter((r) => r.error || r.compared === 0).length,
  };
  const exportCsv = () => download(`verify-${source.name}.csv`,
    "uid,result,differing_blocks,unreadable_blocks,times_scanned,last_scan\n" +
    results.map((r) => [r.uid, verdict(r).label, r.differ.join(" "), r.noAccess.join(" "), r.scans, new Date(r.t).toISOString()].join(",")).join("\n"));

  return (
    <div className="mt-4 flex flex-col gap-4">
      <p className="text-sm text-muted">Checks each card you place against a saved source card and shows which are exact copies. Nothing is written here.</p>
      <Card>
        <Card.Header><Step n={1} title="Choose the source card" done={!!source} />
          <Card.Description className="ml-8">Cards you place next are compared with it, block by block (data blocks only).</Card.Description></Card.Header>
        <Card.Content className="flex flex-col gap-2">
          {!cards.length ? <Empty title="No saved cards yet" action={<Button size="sm" onPress={() => go("read")}>Read and save a card</Button>}>The source must be a saved card.</Empty>
            : cards.map((c) => (
              <button key={c.id} aria-pressed={source?.id === c.id} disabled={picking} onClick={() => pick(c)}
                className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left ${source?.id === c.id ? "border-accent bg-accent/10" : "border-border hover:bg-default"}`}>
                <span className="font-medium">{c.name}</span><span className="hex text-xs text-muted">{c.type || "Card"} · UID {spaced(c.uid || "")} · saved {when(c.savedAt)}</span>
              </button>))}
          {source && results.length > 0 && <p className="text-xs text-muted">Choosing a different source keeps the list below; clear it if you start a new batch.</p>}
          <ErrorBox error={pickErr} />
        </Card.Content>
      </Card>

      {source && (
        <Card>
          <Card.Header className="flex-row items-center justify-between gap-3">
            <Step n={2} title="Place cards one by one" done={results.length > 0} />
            <Button size="sm" variant={scanning ? "secondary" : "primary"} onPress={() => set({ scanning: !scanning })}>{scanning ? "Pause" : "Resume scanning"}</Button>
          </Card.Header>
          <Card.Content className="flex flex-col gap-3">
            {!scanning && <Note status="default" className="" title="Paused">Cards placed now are not checked.</Note>}
            <LiveCard status={status} compact label="On the reader" />
            <p className="text-xs text-muted">Each new card is checked when it is placed. To check the same card again, lift it and place it back.</p>
            {scanningNow && <p className="text-sm">Comparing with “{source.name}”…</p>}
            {current && !scanningNow && (() => {
              const v = verdict(current);
              return (
                <div className={`rounded-xl border-2 p-4 ${v.color === "success" ? "border-success" : v.color === "warning" ? "border-warning" : v.color === "danger" ? "border-danger" : "border-accent"}`}>
                  <div className="text-lg font-semibold">{v.label}</div>
                  <div className="hex text-sm text-muted">UID {spaced(current.uid)} · {current.compared ?? 0} blocks compared{current.scans > 1 ? ` · scanned ${current.scans}×` : ""}</div>
                  {current.differ.length > 0 && <div className="hex mt-1 text-sm">Different blocks: {current.differ.join(", ")}</div>}
                  {current.noAccess.length > 0 && <div className="hex text-sm text-muted">Couldn’t read: {current.noAccess.join(", ")} (keys unknown)</div>}
                  {current.error && <div className="text-sm">{current.error}</div>}
                  {!(current.matches && current.sameUid) && !current.error && current.compared > 0 && (
                    <Button size="sm" className="mt-3" onPress={() => writeFrom(source)}>Write “{source.name}” to this card…</Button>)}
                </div>);
            })()}
            {uid && !current && !scanningNow && scanning && <p className="text-sm text-muted">Reading this card…</p>}
          </Card.Content>
        </Card>
      )}

      {results.length > 0 && (
        <Card>
          <Card.Header className="flex-row flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Card.Title>Scanned cards · {results.length}</Card.Title>
              <Chip size="sm" color="success">{counts.ok} written</Chip>
              <Chip size="sm" color="warning">{counts.differ} differ</Chip>
              {counts.bad > 0 && <Chip size="sm" color="danger">{counts.bad} unreadable</Chip>}
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onPress={exportCsv}>Export CSV</Button>
              <Button size="sm" variant="ghost" onPress={() => setClearOpen(true)}>Clear list…</Button>
            </div>
          </Card.Header>
          <Card.Content>
            <ul className="flex flex-col divide-y divide-border">
              {results.map((r) => {
                const v = verdict(r);
                return (
                  <li key={r.uid} className={`flex flex-wrap items-center gap-3 py-2 ${r.uid === uid ? "bg-accent/5" : ""}`}>
                    <span className="hex w-28 text-sm">{spaced(r.uid)}</span>
                    <Chip size="sm" color={v.color}>{v.label}</Chip>
                    {r.differ.length > 0 && <span className="hex text-xs text-muted">blocks {r.differ.join(", ")}</span>}
                    <span className="ml-auto text-xs text-muted">{r.scans > 1 ? `${r.scans}× · ` : ""}{new Date(r.t).toLocaleTimeString()}</span>
                  </li>);
              })}
            </ul>
          </Card.Content>
        </Card>
      )}

      <ConfirmDialog open={clearOpen} onOpenChange={setClearOpen} title={`Clear ${results.length} scanned card${results.length === 1 ? "" : "s"}?`} confirmLabel="Clear list"
        onConfirm={() => { set({ results: [] }); setClearOpen(false); lastUid.current = null; }}>
        <p>The scan results in this list are removed. Cards and saved data are not affected.</p>
        <p className="text-muted">Export the list as CSV first if you need a record.</p>
      </ConfirmDialog>
    </div>
  );
}
