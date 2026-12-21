import { useEffect, useRef, useState } from "react";
import { Button, Card, Checkbox, Chip, FieldError, Input, Label, Modal, TextField } from "@heroui/react";
import { api, download, downloadHex, fileHex, spaced } from "./api";
import { sectorBlocks, isTrailer } from "./api";
import { useAction } from "./hooks";
import { ConfirmDialog, Empty, ErrorBox, Note, useToast, when } from "./ui";
import DumpView from "./DumpView";
import SaveDialog from "./SaveDialog";

function RenameDialog({ card, onClose, onDone }) {
  const [name, setName] = useState("");
  const [err, setErr] = useState(null);
  const [pending, setPending] = useState(false);
  useEffect(() => { if (card) { setName(card.name); setErr(null); } }, [card]);
  const go = async () => {
    setPending(true);
    try { onDone(await api("cards/rename", { id: card.id, name })); onClose(); } catch (e) { setErr(e.message); } finally { setPending(false); }
  };
  return (
    <Modal.Backdrop isOpen={!!card} onOpenChange={(o) => !o && onClose()}>
      <Modal.Container><Modal.Dialog className="sm:max-w-[420px]">
        <Modal.CloseTrigger />
        <Modal.Header><Modal.Heading>Rename card</Modal.Heading></Modal.Header>
        <Modal.Body>
          <TextField value={name} onChange={(v) => { setName(v); setErr(null); }} isInvalid={!!err} autoFocus>
            <Label>Name</Label><Input />{err && <FieldError>{err}</FieldError>}
          </TextField>
        </Modal.Body>
        <Modal.Footer>
          <Button slot="close" variant="tertiary">Cancel</Button>
          <Button onPress={go} isPending={pending} isDisabled={!name.trim() || name.trim() === card?.name}>Rename</Button>
        </Modal.Footer>
      </Modal.Dialog></Modal.Container>
    </Modal.Backdrop>
  );
}

export default function CardsTab({ cards, reloadCards, writeFrom, view, setView, go }) {
  const notify = useToast();
  const [dragging, setDragging] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [binNote, setBinNote] = useState(null);
  const [detail, setDetail] = useState(null);       // {card, dump}
  const [compare, setCompare] = useState([]);       // ids ticked for comparison
  const [diff, setDiff] = useState(null);           // {a, b, aDump, bDump, blocks}
  const [renaming, setRenaming] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [imported, setImported] = useState(null);   // dump waiting to be named
  const [draft, setDraft] = useState(null);         // edited copy of the open card's dump
  const [edited, setEdited] = useState(new Set());
  const [saveEdits, setSaveEdits] = useState(false);
  const fileRef = useRef();

  const [open, , openErr] = useAction(async (id) => {
    const r = await api("cards/get", { id });
    setDetail({ card: r, dump: r.dump });
  });
  useEffect(() => { if (view?.id) { open(view.id); setView(null); } }, [view]);

  const [exportIt, , expErr] = useAction(async (c) => {
    const d = detail?.card.id === c.id ? (draft || detail.dump) : (await api("cards/get", { id: c.id })).dump;
    download(`${c.name}.mct`, (await api("export-dump", { dump: d })).text);
  });
  const [writeIt, , wErr] = useAction(async (c) => {
    const d = detail?.card.id === c.id ? detail.dump : (await api("cards/get", { id: c.id })).dump;
    writeFrom({ id: c.id, name: c.name, dump: d });
  });
  const [del, deletingNow, delErr] = useAction(async () => {
    try {
      await api("cards/delete", { id: deleting.id });
      if (detail?.card.id === deleting.id) setDetail(null);
      setCompare((x) => x.filter((i) => i !== deleting.id));
      reloadCards();
    } finally { setDeleting(null); }
  });
  const [importFile, , impErr] = useAction(async (f) =>
    setImported(/\.(bin|dump|dmp)$/i.test(f.name) ? await api("parse-bin", { hex: await fileHex(f) }) : await api("parse-dump", { text: await f.text() })));
  const [exportBin, , binErr] = useAction(async (c) => {
    const d = detail?.card.id === c.id ? (draft || detail.dump) : (await api("cards/get", { id: c.id })).dump;
    const r = await api("export-bin", { dump: d });
    setBinNote(r.missing ? `${r.missing} block(s) were not readable and are filled with zeros in the .bin file.` : null);
    downloadHex(`${c.name}.bin`, r.hex);
  });
  const applyEdit = (block, hex) => {
    const base = draft || detail.dump;
    const next = { ...base, sectors: base.sectors.map((s) => {
      const i = sectorBlocks(s.sector).indexOf(block);
      if (i < 0) return s;
      const blocks = s.blocks.map((x, j) => (j === i ? hex : x));
      return isTrailer(block) ? { ...s, blocks, keyA: hex.slice(0, 12), keyB: hex.slice(20) } : { ...s, blocks };
    }) };
    setDraft(next); setEdited(new Set([...edited, block]));
  };
  const discard = () => { setDraft(null); setEdited(new Set()); };
  const [persist, persisting, persistErr] = useAction(async () => {
    try {
      await api("cards/save", { name: detail.card.name, dump: draft, overwrite: true });
      setDetail({ ...detail, dump: draft }); discard(); reloadCards();
    } finally { setSaveEdits(false); }
  });
  const [runCompare, , cmpErr] = useAction(async () => {
    const [a, b] = await Promise.all(compare.map((id) => api("cards/get", { id })));
    const r = await api("diff", { a: a.dump, b: b.dump });
    setDiff({ a, b, blocks: r.diff });
  });

  const err = openErr || expErr || wErr || delErr || impErr || cmpErr || binErr || persistErr;
  const actions = (c) => (
    <>
      <Button size="sm" onPress={() => writeIt(c)}>Write to a card…</Button>
      <Button size="sm" variant="secondary" onPress={() => exportIt(c)}>Export .mct</Button>
      <Button size="sm" variant="secondary" onPress={() => exportBin(c)}>Export .bin</Button>
      <Button size="sm" variant="ghost" onPress={() => setRenaming(c)}>Rename</Button>
      <Button size="sm" variant="ghost" className="text-danger" onPress={() => setDeleting(c)}>Delete…</Button>
    </>);

  const dialogs = (
    <>
      <RenameDialog card={renaming} onClose={() => setRenaming(null)}
        onDone={(r) => { reloadCards(); if (detail?.card.id === renaming.id) setDetail({ ...detail, card: { ...detail.card, ...r } }); }} />
      <ConfirmDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)} pending={deletingNow} onConfirm={del}
        title={`Delete “${deleting?.name}”?`} confirmLabel="Delete card">
        <p>The saved data of this card (UID <span className="hex">{spaced(deleting?.uid || "")}</span>) is removed from this computer.</p>
        <p className="text-muted">The physical card is not affected. This can’t be undone.</p>
        <div><Button size="sm" variant="secondary" onPress={() => deleting && exportIt(deleting)}>Export .mct first</Button></div>
      </ConfirmDialog>
      <SaveDialog open={!!imported} onOpenChange={(o) => !o && setImported(null)} dump={imported} cards={cards}
        title="Import this dump as a card?" onSaved={(r) => { reloadCards(); setImported(null); notify(`Imported “${r.name}”`); }} />
    </>);

  if (detail) {
    const c = detail.card;
    return (
      <div className="mt-4 flex flex-col gap-4">
        <div><Button size="sm" variant="ghost" onPress={() => { if (draft) setLeaveOpen(true); else setDetail(null); }}>← All saved cards</Button></div>
        <Card><Card.Content className="flex flex-row flex-wrap items-center gap-3">
          <div className="mr-auto"><div className="text-lg font-semibold">{c.name}</div>
            <div className="hex text-xs text-muted">{c.type || "Card"} · UID {spaced(c.uid || "")} · saved {when(c.savedAt)} · {c.sectorsRead}/{c.sectors} sectors</div></div>
          {actions(c)}
        </Card.Content></Card>
        <ErrorBox error={err} />
        {draft && (
          <Card><Card.Content className="flex flex-row flex-wrap items-center gap-3">
            <span className="mr-auto text-sm"><b>{edited.size}</b> unsaved edit{edited.size === 1 ? "" : "s"} (blocks {[...edited].sort((a, b) => a - b).join(", ")}). Writing them to a card later uses the edited data.</span>
            <Button variant="ghost" onPress={discard}>Discard edits</Button>
            <Button onPress={() => setSaveEdits(true)}>Save changes…</Button>
          </Card.Content></Card>)}
        <p className="text-xs text-muted">Select a block to see its details. You can edit any block there; edits are saved only when you press “Save changes”.</p>
        <DumpView dump={draft || detail.dump} highlight={edited} onEdit={applyEdit} />
        <ConfirmDialog open={leaveOpen} onOpenChange={setLeaveOpen} onConfirm={() => { discard(); setDetail(null); setLeaveOpen(false); }}
          title="Discard your unsaved edits?" confirmLabel="Discard edits">
          <p>{edited.size} edited block{edited.size === 1 ? "" : "s"} will be lost. The saved card stays as it was.</p>
        </ConfirmDialog>
        <ConfirmDialog open={saveEdits} onOpenChange={setSaveEdits} pending={persisting} onConfirm={persist}
          title={`Overwrite “${c.name}” with your edits?`} confirmLabel="Save changes">
          <p>The saved card is replaced by the edited version ({edited.size} block{edited.size === 1 ? "" : "s"} changed).</p>
          <p className="text-muted">The original is not kept. Export it as .mct first if you may need it. This can’t be undone.</p>
        </ConfirmDialog>
        {dialogs}
      </div>);
  }

  if (diff) {
    return (
      <div className="mt-4 flex flex-col gap-4">
        <div><Button size="sm" variant="ghost" onPress={() => setDiff(null)}>← All saved cards</Button></div>
        <Card><Card.Header><Card.Title>“{diff.a.name}” vs “{diff.b.name}”</Card.Title>
          <Card.Description>{diff.blocks.length ? `${diff.blocks.length} block(s) differ. They are outlined in red below (showing “${diff.a.name}”).` : "Identical: every block matches."}</Card.Description></Card.Header>
          {diff.blocks.length > 0 && <Card.Content className="flex flex-col gap-2">{diff.blocks.map((d) => (
            <div key={d.block} className="hex text-xs"><b>Block {d.block}</b>
              <div>A {d.a ? spaced(d.a) : "?? (not read)"}</div><div>B {d.b ? spaced(d.b) : "?? (not read)"}</div></div>))}</Card.Content>}
        </Card>
        <DumpView dump={diff.a.dump} highlight={new Set(diff.blocks.map((d) => d.block))} />
      </div>);
  }

  return (
    <div className={`relative mt-4 flex flex-col gap-3 rounded-xl ${dragging ? "outline-2 outline-dashed outline-accent" : ""}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false); }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files[0]; if (f) importFile(f); }}>
      {dragging && <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-accent/10 text-lg font-medium">Drop to import</div>}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" onPress={() => fileRef.current.click()}>Import .mct / .bin file…</Button>
        <input ref={fileRef} type="file" hidden accept=".mct,.txt,.dump,.bin,.dmp" onChange={(e) => { e.target.files[0] && importFile(e.target.files[0]); e.target.value = ""; }} />
        {cards.length > 1 && (compare.length === 2
          ? <Button onPress={runCompare}>Compare the 2 selected</Button>
          : <span className="text-sm text-muted">Tick two cards to compare them.</span>)}
      </div>
      <ErrorBox error={err} />
      {binNote && <Note status="warning" className="" title="Exported with gaps">{binNote}</Note>}
      {!cards.length && <Card><Card.Content><Empty title="No saved cards yet" action={<div className="flex gap-2"><Button size="sm" onPress={() => go("read")}>+ Read a card</Button><Button size="sm" variant="secondary" onPress={() => fileRef.current.click()}>Import a file…</Button></div>}>Read a card and save it when asked, or import a .mct / .bin dump file (drop it anywhere on this page).</Empty></Card.Content></Card>}
      {cards.map((c) => (
        <Card key={c.id}>
          <Card.Content className="flex flex-row flex-wrap items-center gap-3">
            {cards.length > 1 && (
              <Checkbox aria-label={`Compare ${c.name}`} isSelected={compare.includes(c.id)} isDisabled={!compare.includes(c.id) && compare.length >= 2}
                onChange={(on) => setCompare(on ? [...compare, c.id] : compare.filter((x) => x !== c.id))}>
                <Checkbox.Content><Checkbox.Control><Checkbox.Indicator /></Checkbox.Control></Checkbox.Content>
              </Checkbox>)}
            <button className="mr-auto min-w-48 text-left" onClick={() => open(c.id)}>
              <div className="font-medium hover:underline">{c.name}</div>
              <div className="hex text-xs text-muted">{c.type || "Card"} · UID {spaced(c.uid || "")} · saved {when(c.savedAt)}</div>
            </button>
            <Chip size="sm" color={c.sectorsRead === c.sectors ? "success" : "warning"}>{c.sectorsRead}/{c.sectors} sectors</Chip>
            <Button size="sm" variant="secondary" onPress={() => open(c.id)}>Open</Button>
            {actions(c)}
          </Card.Content>
        </Card>))}
      {dialogs}
    </div>
  );
}
