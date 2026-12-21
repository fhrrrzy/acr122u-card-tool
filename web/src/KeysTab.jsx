import { useEffect, useState } from "react";
import { Button, Card, Chip, Input, Label, TextArea, TextField } from "@heroui/react";
import { api } from "./api";
import { useAction } from "./hooks";
import { ConfirmDialog, ErrorBox } from "./ui";

export default function KeysTab() {
  const [files, setFiles] = useState([]);
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [saved, setSaved] = useState(false);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const reload = async () => setFiles((await api("keyfiles")).files);
  useEffect(() => { reload().catch(() => {}); }, []);

  const [open, , oErr] = useAction(async (n) => { setText((await api("keyfile/get", { name: n })).text); setName(n); setSaved(false); });
  const [save, pending, sErr] = useAction(async (overwrite = false) => {
    try { await api("keyfile/save", { name, text, overwrite }); await reload(); setSaved(true); setConfirmOverwrite(false); }
    catch (e) { if (!overwrite && /already exists/.test(e.message)) setConfirmOverwrite(true); else { setConfirmOverwrite(false); throw e; } }
  });
  const isBuiltin = files.some((f) => f.name === name && f.kind === "builtin");

  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-[18rem_1fr]">
      <Card><Card.Header><Card.Title>Key files</Card.Title><Card.Description>One 12-hex key per line; # for comments. Same format as MCT/Proxmark.</Card.Description></Card.Header>
        <Card.Content className="flex flex-col gap-2">
          {files.map((f) => (
            <Button key={f.name} variant={f.name === name ? "primary" : "outline"} onPress={() => open(f.name)} className="justify-between">
              {f.name}<Chip size="sm">{f.kind} · {f.count}</Chip></Button>))}
          <Button variant="ghost" onPress={() => { setName("my-keys.keys"); setText("# my keys\n"); setSaved(false); }}>+ New key file</Button>
        </Card.Content></Card>
      <Card><Card.Header><Card.Title>Editor</Card.Title></Card.Header>
        <Card.Content className="flex flex-col gap-3">
          <TextField value={name} onChange={setName}><Label>File name (must end in .keys)</Label><Input /></TextField>
          <TextField value={text} onChange={(v) => { setText(v); setSaved(false); }}><Label>Keys</Label><TextArea rows={14} className="hex" /></TextField>
          {saved && <Chip color="success">Saved</Chip>}
          <ErrorBox error={oErr || sErr} /></Card.Content>
        <Card.Footer className="flex items-center gap-3">
          <Button onPress={() => save(false)} isPending={pending && !confirmOverwrite} isDisabled={!name || isBuiltin}>Save</Button>
          {isBuiltin && <span className="text-sm text-muted">Built-in files are read-only. Change the name to save your own copy.</span>}
        </Card.Footer></Card>
      <ConfirmDialog open={confirmOverwrite} onOpenChange={setConfirmOverwrite} pending={pending} onConfirm={() => save(true)}
        title={`Replace key file “${name}”?`} confirmLabel="Replace file">
        <p>A key file with this name already exists. Its keys will be replaced by what is in the editor.</p>
        <p className="text-muted">This can’t be undone.</p>
      </ConfirmDialog>
    </div>
  );
}
