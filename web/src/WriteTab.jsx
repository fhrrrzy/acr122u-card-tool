import { useEffect, useState } from "react";
import { Button, Card, Chip, Switch } from "@heroui/react";
import { api, spaced } from "./api";
import { useAction } from "./hooks";
import { ConfirmDialog, Empty, ErrorBox, Note, Step, when } from "./ui";
import LiveCard from "./LiveCard";
import BlockPicker, { writableOf } from "./BlockPicker";

export default function WriteTab({ status, cards, lastRead, source, setSource, go, verifyFrom }) {
  const [selected, setSelected] = useState(new Set());
  const [check, setCheck] = useState(null);       // result of checking the target card
  const [results, setResults] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const uid = status.card?.uid;
  const [copyUid, setCopyUid] = useState(true);
  // Block 0 can be copied only if the saved card has a readable block 0 with a valid 4-byte UID.
  const b0 = source?.dump.sectors[0]?.blocks[0];
  const uidProblem = !source ? null : !b0 ? "Block 0 wasn’t readable when this card was saved."
    : (() => { const x = b0.match(/../g).map((h) => parseInt(h, 16)); return (x[0] ^ x[1] ^ x[2] ^ x[3]) === x[4] ? null : "Block 0 has no valid 4-byte UID."; })();
  const uidOn = copyUid && !uidProblem;
  const blockList = () => [...selected, ...(uidOn ? [0] : [])];

  // New source => select all writable blocks; any change invalidates the target check
  useEffect(() => { setSelected(source ? new Set(writableOf(source.dump)) : new Set()); setResults(null); }, [source]);
  useEffect(() => { setCheck(null); }, [source, selected, uidOn]);
  useEffect(() => { if (check && uid !== check.uid) setCheck(null); }, [uid]);

  const [pick, picking, pickErr] = useAction(async (c) => { const r = await api("cards/get", { id: c.id }); setSource({ id: c.id, name: r.name, dump: r.dump }); });
  const [runCheck, checking, checkErr] = useAction(async () => {
    setResults(null);
    setCheck(await api("write-check", { dump: source.dump, blocks: blockList(), block0: uidOn }));
  });
  const changes = check?.blocks.filter((b) => b.status === "change") ?? [];
  const same = check?.blocks.filter((b) => b.status === "same") ?? [];
  const noAccess = check?.blocks.filter((b) => b.status === "no-access") ?? [];
  const [write, writing, writeErr] = useAction(async () => {
    try {
      const r = await api("write-dump", { dump: source.dump, blocks: changes.map((b) => b.block), block0: uidOn, expectUid: check.uid, confirm: true });
      setResults(r.results); setCheck(null);
    } finally { setConfirmOpen(false); }
  });

  const unsavedRead = lastRead && !lastRead.saved ? lastRead : null;
  const options = [
    ...(unsavedRead ? [{ key: "last", name: "Last read (not saved)", sub: `UID ${spaced(unsavedRead.dump.uid || "")}`, onPick: () => setSource({ name: "Last read (not saved)", dump: unsavedRead.dump }) }] : []),
    ...cards.map((c) => ({ key: c.id, name: c.name, sub: `${c.type || "Card"} · UID ${spaced(c.uid || "")} · saved ${when(c.savedAt)}`, onPick: () => pick(c) })),
  ];
  const selectedKey = source ? (source.id ?? "last") : null;
  const failed = results?.filter((r) => !r.ok) ?? [];

  return (
    <div className="mt-4 flex flex-col gap-4">
      <Card>
        <Card.Header><Step n={1} title="Choose what to write" done={!!source} /></Card.Header>
        <Card.Content className="flex flex-col gap-2">
          {options.length === 0 ? (
            <Empty title="No saved cards yet" action={<div className="flex gap-2"><Button size="sm" onPress={() => go("read")}>Read a card</Button><Button size="sm" variant="secondary" onPress={() => go("cards")}>Import a .mct file</Button></div>}>
              Read and save a card first, or import a dump file in Saved cards.</Empty>
          ) : options.map((o) => (
            <button key={o.key} aria-pressed={selectedKey === o.key} onClick={o.onPick} disabled={picking}
              className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left ${selectedKey === o.key ? "border-accent bg-accent/10" : "border-border hover:bg-default"}`}>
              <span className="font-medium">{o.name}</span><span className="hex text-xs text-muted">{o.sub}</span>
            </button>))}
          <ErrorBox error={pickErr} />
        </Card.Content>
      </Card>

      {source && (
        <Card>
          <Card.Header><Step n={2} title="Choose blocks" done={selected.size > 0} /></Card.Header>
          <Card.Content className="flex flex-col gap-4">
            <div className="flex flex-col gap-1 rounded-lg border border-border p-3">
              <Switch isSelected={uidOn} isDisabled={!!uidProblem} onChange={setCopyUid}>
                <Switch.Control><Switch.Thumb /></Switch.Control>
                <Switch.Content>Also copy the UID (block 0) <span className="hex text-muted">{source.dump.uid ? `→ ${spaced(source.dump.uid)}` : ""}</span></Switch.Content>
              </Switch>
              <p className="text-xs text-muted">{uidProblem ? `${uidProblem} The UID can’t be copied.`
                : "Makes the target card’s UID match the source. Only works on UID-changeable (“magic”) cards: a normal card refuses and keeps its own UID. Written last, after the data."}</p>
            </div>
            <BlockPicker dump={source.dump} selected={selected} onChange={setSelected} />
          </Card.Content>
        </Card>
      )}

      {source && (
        <Card>
          <Card.Header><Step n={3} title="Put the card to overwrite on the reader" done={!!uid} /></Card.Header>
          <Card.Content className="flex flex-col gap-2">
            <LiveCard status={status} compact label="Target card" />
            {uid && source.dump.uid === uid && <p className="text-sm text-muted">This is the same card “{source.name}” was read from.</p>}
            <p className="text-xs text-muted">Sector trailers (keys and access bits) are never written. The target keeps its own keys.{!uidOn && " It also keeps its own UID."}</p>
          </Card.Content>
        </Card>
      )}

      {source && (
        <Card>
          <Card.Header><Step n={4} title="Check and write" done={!!results && failed.length === 0} /></Card.Header>
          <Card.Content className="flex flex-col gap-3">
            {!check && !results && (
              <div className="flex flex-wrap items-center gap-3">
                <Button onPress={runCheck} isPending={checking} isDisabled={!uid || (selected.size === 0 && !uidOn) || status.busy}>{checking ? "Checking the card…" : "Check target card"}</Button>
                <span className="text-sm text-muted">{!uid ? "Place the target card on the reader first." : selected.size === 0 && !uidOn ? "Select at least one block." : "Reads the target and shows what would change. Nothing is written yet."}</span>
              </div>
            )}
            {check && (
              <>
                <div className="flex flex-wrap gap-2">
                  <Chip color={changes.length ? "warning" : "success"}>{changes.length} will change</Chip>
                  <Chip color="default">{same.length} already identical</Chip>
                  {noAccess.length > 0 && <Chip color="danger">{noAccess.length} can’t be accessed</Chip>}
                </div>
                {changes.length > 0 && (
                  <details className="text-sm"><summary className="cursor-pointer">Show changes</summary>
                    <div className="mt-2 flex flex-col gap-2">{changes.map((b) => (
                      <div key={b.block} className="hex text-xs"><b>{b.block === 0 ? "Block 0 (UID + manufacturer data)" : `Block ${b.block}`}</b>
                        <div className="text-danger">− {spaced(b.current)}</div><div className="text-success">+ {spaced(b.new)}</div></div>))}</div>
                  </details>)}
                {noAccess.length > 0 && <Note title="Some blocks will be skipped" className="">Blocks {noAccess.map((b) => b.block).join(", ")}: no key in the saved card or your key files opens them on this target. Add the target’s keys under Key files to include them.</Note>}
                <div className="flex flex-wrap gap-2">
                  {changes.length > 0
                    ? <Button variant="danger" onPress={() => setConfirmOpen(true)}>Write {changes.length} block{changes.length === 1 ? "" : "s"}…</Button>
                    : <Note status="success" className="" title="Nothing to write">The target card already matches the selected blocks.</Note>}
                  <Button variant="ghost" onPress={() => setCheck(null)}>Start over</Button>
                </div>
              </>
            )}
            {results && (failed.length === 0
              ? <Note status="success" className="" title={`Done: ${results.length} block${results.length === 1 ? "" : "s"} written and verified`}>
                  <div className="mt-2 flex gap-2">
                    <Button size="sm" onPress={() => verifyFrom(source)}>Verify this card against “{source.name}”</Button>
                    <Button size="sm" variant="ghost" onPress={() => { setResults(null); }}>Write another card</Button>
                  </div></Note>
              : <Note className="" title={`${results.length - failed.length} of ${results.length} blocks written`}>
                  Not written: {failed.map((r) => `block ${r.block} (${r.error})`).join("; ")}.</Note>)}
            <ErrorBox error={checkErr || writeErr} />
          </Card.Content>
        </Card>
      )}

      <ConfirmDialog open={confirmOpen} onOpenChange={setConfirmOpen} pending={writing} onConfirm={write}
        title={`Overwrite ${changes.length} block${changes.length === 1 ? "" : "s"} on this card?`}
        confirmLabel={`Write ${changes.length} block${changes.length === 1 ? "" : "s"}`}>
        <p>Card on the reader: <span className="hex font-medium">UID {spaced(check?.uid || "")}</span></p>
        <p>Data from: <b>{source?.name}</b></p>
        <p>Blocks: <span className="hex">{changes.map((b) => b.block).join(", ")}</span></p>
        {changes.some((b) => b.block === 0) && <p className="text-danger">This also changes the card’s UID: <span className="hex">{spaced(check?.uid || "")}</span> → <span className="hex">{spaced(source?.dump.uid || "")}</span>. If the card isn’t UID-changeable, that block is refused and the card keeps its UID.</p>}
        <p className="text-muted">Their current contents will be lost. This can’t be undone. If a different card is on the reader when you confirm, nothing is written.</p>
      </ConfirmDialog>
    </div>
  );
}
