import { useEffect, useState } from "react";
import { Button, Card, Chip, Input, Label, TextField } from "@heroui/react";
import { api, spaced } from "./api";
import { useAction } from "./hooks";
import { ConfirmDialog, ErrorBox, Note } from "./ui";

/** Reset a card to factory state: keys FFFFFFFFFFFF, access bits FF078069, data blocks zero. Block 0 is untouched. */
export default function FormatCard({ status, cards }) {
  const [check, setCheck] = useState(null);
  const [results, setResults] = useState(null);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const uid = status.card?.uid;
  useEffect(() => { setCheck(null); setResults(null); }, [uid]);

  const [runCheck, checking, cErr] = useAction(async () => { setResults(null); setCheck(await api("format-check", {})); });
  const [format, formatting, fErr] = useAction(async () => {
    try { const r = await api("format", { expectUid: check.uid, confirm: true }); setResults(r.results); setCheck(null); }
    finally { setOpen(false); setTyped(""); }
  });
  const ready = check?.sectors.filter((s) => s.ready).length ?? 0;
  const saved = uid && cards.some((c) => c.uid === uid);
  const failed = results?.filter((r) => !r.ok) ?? [];

  return (
    <Card>
      <Card.Header><Card.Title>Format card to factory state</Card.Title>
        <Card.Description>Resets keys to FFFFFFFFFFFF, access bits to the default and clears all data blocks, like MIFARE Classic Tool’s “Format”. The UID (block 0) is not touched.</Card.Description></Card.Header>
      <Card.Content className="flex flex-col gap-3">
        {uid && !saved && <Note title="This card isn’t saved">Its current data and keys will be gone for good. Read it and save it first if you may need them.</Note>}
        {check && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Chip color={ready ? "warning" : "danger"}>{ready} of {check.sectors.length} sectors can be formatted</Chip>
            {ready < check.sectors.length && <span className="text-muted">The others have keys that are not in your key files and will be left as they are.</span>}
          </div>)}
        {results && (failed.length === 0
          ? <Note status="success" className="" title={`Done: ${results.length} sectors reset to factory state`} />
          : <Note className="" title={`${results.length - failed.length} of ${results.length} sectors reset`}>Not reset: {failed.map((r) => `sector ${r.sector} (${r.error})`).join("; ")}.</Note>)}
        <ErrorBox error={cErr || fErr} />
      </Card.Content>
      <Card.Footer className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" onPress={runCheck} isPending={checking} isDisabled={!uid || status.busy}>Check card</Button>
        <Button variant="danger" isDisabled={!check || !ready} onPress={() => setOpen(true)}>Format card…</Button>
        {!uid && <span className="text-sm text-muted">Place a card on the reader.</span>}
      </Card.Footer>
      <ConfirmDialog open={open} onOpenChange={setOpen} pending={formatting} onConfirm={format} confirmDisabled={typed.trim().toUpperCase() !== "FORMAT"}
        title={`Erase card ${spaced(check?.uid || "")}?`} confirmLabel={`Format ${ready} sectors`}>
        <p>All data blocks of {ready} sectors are cleared and their keys and access bits are reset to factory values. This can’t be undone.</p>
        <TextField value={typed} onChange={setTyped}><Label>Type FORMAT to confirm</Label><Input autoFocus /></TextField>
      </ConfirmDialog>
    </Card>
  );
}
