import { useEffect, useState } from "react";
import { Button, Description, FieldError, Input, Label, Modal, TextField } from "@heroui/react";
import { api, spaced } from "./api";
import { Note } from "./ui";

/**
 * Asked right after a read (or an import): name the card and save it.
 * If a card with the same UID is already saved, offers "Save as new" or "Replace <name>"
 * (replacing is destructive, so the dialog says so and the button turns red).
 */
export default function SaveDialog({ open, onOpenChange, dump, cards, onSaved, title = "Save this card?" }) {
  // Frozen when the dialog opens: the card list refreshes after saving and must not
  // change what the closing dialog shows.
  const [existing, setExisting] = useState(null);
  const [mode, setMode] = useState("new");
  const [name, setName] = useState("");
  const [err, setErr] = useState(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!open || !dump) return;
    const existing = dump.uid ? cards.find((c) => c.uid === dump.uid) : null;
    setExisting(existing); setErr(null); setMode("new");
    setName(existing ? `${existing.name} (2)` : `${dump.type || "Card"} ${dump.uid || ""}`.trim());
  }, [open]);

  if (!dump) return null;
  const sectors = dump.sectors.length;
  const read = dump.sectors.filter((s) => s.blocks.some(Boolean)).length;
  const keys = new Set(dump.sectors.flatMap((s) => [s.keyA, s.keyB]).filter(Boolean));

  const save = async () => {
    setPending(true); setErr(null);
    try {
      const r = mode === "replace"
        ? await api("cards/save", { name: existing.name, dump, overwrite: true })
        : await api("cards/save", { name, dump });
      onSaved(r); onOpenChange(false);
    } catch (e) { setErr(e.message); } finally { setPending(false); }
  };

  return (
    <Modal.Backdrop isOpen={open} onOpenChange={onOpenChange} isDismissable={!pending}>
      <Modal.Container>
        <Modal.Dialog className="sm:max-w-[500px]">
          <Modal.CloseTrigger />
          <Modal.Header><Modal.Heading>{title}</Modal.Heading></Modal.Header>
          <Modal.Body className="flex flex-col gap-3">
            <div className="rounded-lg border border-border p-3 text-sm">
              <div className="font-medium">{dump.type || "MIFARE Classic"} {dump.uid ? <span className="hex">· UID {spaced(dump.uid)}</span> : <span className="text-muted">· UID unknown</span>}</div>
              <div className="text-muted">{read} of {sectors} sectors read · {keys.size} key{keys.size === 1 ? "" : "s"} found</div>
            </div>
            {read < sectors && <Note className="" title={`${sectors - read} sector(s) are locked`}>Their keys are not in your key files, so their data is saved as unknown and cannot be written later. Add the keys under Key files and read again to get them.</Note>}
            {existing && (
              <div className="flex flex-col gap-2">
                <p className="text-sm">You already saved this card as <b>{existing.name}</b>.</p>
                <div className="flex gap-2">
                  <Button size="sm" variant={mode === "replace" ? "primary" : "outline"} onPress={() => setMode("replace")}>Replace “{existing.name}”</Button>
                  <Button size="sm" variant={mode === "new" ? "primary" : "outline"} onPress={() => setMode("new")}>Save as a new card</Button>
                </div>
              </div>
            )}
            {mode === "replace"
              ? <Note status="danger" className="" title={`The saved data of “${existing?.name}” will be replaced`}>The previous version is not kept. This can’t be undone.</Note>
              : <TextField value={name} onChange={(v) => { setName(v); setErr(null); }} isInvalid={!!err} autoFocus>
                  <Label>Card name</Label><Input placeholder="e.g. Office door" />
                  {err ? <FieldError>{err}</FieldError> : <Description>Use something you will recognise, like where the card is used.</Description>}
                </TextField>}
            {mode === "replace" && err && <Note status="danger" className="" title="Could not save">{err}</Note>}
          </Modal.Body>
          <Modal.Footer>
            <Button slot="close" variant="tertiary" isDisabled={pending}>Not now</Button>
            <Button variant={mode === "replace" ? "danger" : "primary"} isPending={pending} isDisabled={mode === "new" && !name.trim()} onPress={save}>
              {mode === "replace" ? `Replace “${existing?.name}”` : "Save card"}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
