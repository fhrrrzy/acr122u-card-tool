import { useState } from "react";
import { Button, Card, Description, Input, Label, Switch, TextField } from "@heroui/react";
import { api, isTrailer, spaced } from "./api";
import { useAction } from "./hooks";
import { ConfirmDialog, ErrorBox, Note } from "./ui";

/** Advanced: read or write one 16-byte block with a given key. */
export default function BlockEditor({ status }) {
  const [block, setBlock] = useState("4");
  const [key, setKey] = useState("FFFFFFFFFFFF");
  const [keyType, setKeyType] = useState("A");
  const [data, setData] = useState("");
  const [allowTrailer, setAllowTrailer] = useState(false);
  const [out, setOut] = useState(null);
  const [confirm, setConfirm] = useState(null);   // dry-run result awaiting confirmation
  const b = Number(block);
  const hex = data.replace(/\s/g, "");
  const common = { block: b, key, keyType };
  const uid = status.card?.uid;

  const [read, reading, rErr] = useAction(async () => setOut({ kind: "read", data: (await api("read", common)).data }));
  const [prepare, preparing, pErr] = useAction(async () => setConfirm(await api("write", { ...common, data: hex, allowTrailer })));
  const [write, writing, wErr] = useAction(async () => {
    try { const r = await api("write", { ...common, data: hex, allowTrailer, confirm: true }); setOut({ kind: "written", data: r.verify }); }
    finally { setConfirm(null); }
  });

  return (
    <Card>
      <Card.Header><Card.Title>Block editor (advanced)</Card.Title>
        <Card.Description>Read or write one 16-byte block with a key you know. For copying whole cards, use the Write tab.</Card.Description></Card.Header>
      <Card.Content className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-[7rem_1fr_auto]">
          <TextField value={block} onChange={setBlock} type="number"><Label>Block</Label><Input min="0" max="255" /></TextField>
          <TextField value={key} onChange={(v) => setKey(v.toUpperCase())}><Label>Key (12 hex)</Label><Input className="hex" /></TextField>
          <div className="flex items-end gap-1">{["A", "B"].map((k) => <Button key={k} variant={keyType === k ? "primary" : "outline"} aria-pressed={keyType === k} onPress={() => setKeyType(k)}>Key {k}</Button>)}</div>
        </div>
        <TextField value={data} onChange={(v) => setData(v.toUpperCase())}>
          <Label>New data (32 hex)</Label><Input className="hex" placeholder="00112233445566778899AABBCCDDEEFF" />
          <Description>{hex.length / 2} / 16 bytes</Description>
        </TextField>
        {isTrailer(b) && (
          <>
            <Switch isSelected={allowTrailer} onChange={setAllowTrailer}>
              <Switch.Control><Switch.Thumb /></Switch.Control>
              <Switch.Content>Allow writing this sector trailer (keys + access bits)</Switch.Content>
            </Switch>
            <Note title="Sector trailer" className="">A wrong key or access-bit value can lock this sector for good. Invalid access bits are refused.</Note>
          </>
        )}
        {out && <div className="text-sm"><span className="text-muted">{out.kind === "read" ? "Read" : "Written, read back"}:</span> <span className="hex">{spaced(out.data)}</span></div>}
        <ErrorBox error={rErr || pErr || wErr} />
      </Card.Content>
      <Card.Footer className="flex gap-2">
        <Button variant="secondary" onPress={read} isPending={reading} isDisabled={!uid}>Read block</Button>
        <Button variant="danger" onPress={prepare} isPending={preparing} isDisabled={!uid || hex.length !== 32 || b === 0 || (isTrailer(b) && !allowTrailer)}>Write block…</Button>
        {!uid && <span className="self-center text-sm text-muted">Place a card on the reader.</span>}
      </Card.Footer>

      <ConfirmDialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)} pending={writing} onConfirm={write}
        title={`Overwrite block ${confirm?.block}${isTrailer(b) ? " (sector trailer)" : ""}?`} confirmLabel="Write block">
        <p>Card: <span className="hex font-medium">UID {spaced(uid || "")}</span> · sector {confirm?.sector}</p>
        <p>New data: <span className="hex">{spaced(confirm?.data || "")}</span></p>
        {isTrailer(b)
          ? <p className="text-danger">This changes the sector’s keys and access bits. If the new keys are lost, the sector can never be read or written again.</p>
          : <p className="text-muted">The block’s current contents will be lost. This can’t be undone.</p>}
      </ConfirmDialog>
    </Card>
  );
}
