import { useEffect, useRef, useState } from "react";
import { Button, Card, Chip, Switch } from "@heroui/react";
import { api, download, spaced } from "./api";
import { useAction, usePersisted } from "./hooks";
import { ErrorBox, Note, useToast } from "./ui";
import LiveCard from "./LiveCard";
import DumpView from "./DumpView";
import SaveDialog from "./SaveDialog";

export default function ReadTab({ pendingRead, clearPendingRead, status, events, lastRead, setLastRead, cards, reloadCards, writeFrom, openCard }) {
  const [files, setFiles] = useState([]);
  const [chosen, setChosen] = usePersisted("keyfiles", ["std.keys"]);
  const [showKeys, setShowKeys] = useState(false);
  const [autoRead, setAutoRead] = usePersisted("autoRead", false);
  const [thorough, setThorough] = usePersisted("thorough", false);
  const [saveOpen, setSaveOpen] = useState(false);
  const notify = useToast();
  const lastUid = useRef(null);
  const uid = status.card?.uid;

  useEffect(() => { api("keyfiles").then((r) => setFiles(r.files)).catch(() => {}); }, []);

  const [read, reading, readErr] = useAction(async () => {
    lastUid.current = uid;
    const d = await api("dump", { keyfiles: chosen, thorough });
    setLastRead({ dump: d, saved: null });
    setSaveOpen(true);
  });

  // "Read the card" from the shortcut or command palette
  useEffect(() => {
    if (!pendingRead) return;
    clearPendingRead();
    if (uid && !reading && !status.busy) read();
  }, [pendingRead]);

  // Auto-read when a *new* card is placed
  useEffect(() => {
    if (!uid) { lastUid.current = null; return; }
    if (autoRead && uid !== lastUid.current && !reading && !status.busy && !saveOpen) read();
  }, [uid, autoRead]);

  const [exportIt, , expErr] = useAction(async () => {
    const d = lastRead.dump;
    download(`${lastRead.saved?.name || `card-${d.uid || "dump"}`}.mct`, (await api("export-dump", { dump: d })).text);
  });

  const dump = lastRead?.dump;
  const keyCount = files.filter((f) => chosen.includes(f.name)).reduce((n, f) => n + f.count, 0);

  return (
    <div className="mt-4 flex flex-col gap-4">
      <Card>
        <Card.Header className="flex-row items-start justify-between gap-3">
          <div><Card.Title>Read a card</Card.Title>
            <Card.Description>Reads every sector it has a key for, then asks you to name and save the card.</Card.Description></div>
          <Switch isSelected={autoRead} onChange={setAutoRead}>
            <Switch.Control><Switch.Thumb /></Switch.Control>
            <Switch.Content>Read when a card is placed</Switch.Content>
          </Switch>
        </Card.Header>
        <Card.Content className="flex flex-col gap-4">
          <LiveCard status={status} events={events} />
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">Keys tried: {chosen.join(", ") || "none"} ({keyCount} keys)</span>
            <Button size="sm" variant="ghost" onPress={() => setShowKeys(!showKeys)}>{showKeys ? "Done" : "Change"}</Button>
          </div>
          {showKeys && (
            <div className="flex flex-col gap-3 rounded-lg border border-border p-3">
              <div className="flex flex-wrap gap-2">{files.map((f) => {
                const on = chosen.includes(f.name);
                return <Button key={f.name} size="sm" variant={on ? "primary" : "outline"} aria-pressed={on}
                  onPress={() => setChosen(on ? chosen.filter((x) => x !== f.name) : [...chosen, f.name])}>{f.name} · {f.count}</Button>;
              })}</div>
              <Switch isSelected={thorough} onChange={setThorough}>
                <Switch.Control><Switch.Thumb /></Switch.Control>
                <Switch.Content>Also try every key as Key B on locked sectors <span className="text-muted">(slower: about 0.2 s per failed try)</span></Switch.Content>
              </Switch>
            </div>
          )}
          {reading && <Note status="accent" className="" title={status.progress || "Reading the card…"}>Keep the card still on the reader.</Note>}
          <ErrorBox error={readErr} />
        </Card.Content>
        <Card.Footer>
          <Button onPress={read} isPending={reading} isDisabled={!uid || !chosen.length || status.busy}>{reading ? "Reading…" : "Read card"}</Button>
        </Card.Footer>
      </Card>

      {dump && (
        <>
          <Card>
            <Card.Content className="flex flex-row flex-wrap items-center gap-3">
              <div className="mr-auto flex flex-col">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{lastRead.saved ? lastRead.saved.name : "Last read"}</span>
                  {lastRead.saved ? <Chip size="sm" color="success">Saved</Chip> : <Chip size="sm" color="warning">Not saved</Chip>}
                </div>
                <span className="hex text-xs text-muted">{dump.type} · UID {spaced(dump.uid || "")} · {dump.sectors.filter((s) => s.blocks.some(Boolean)).length}/{dump.sectors.length} sectors read</span>
              </div>
              {!lastRead.saved && <Button onPress={() => setSaveOpen(true)}>Save…</Button>}
              {lastRead.saved && <Button variant="secondary" onPress={() => openCard(lastRead.saved.id)}>Open in Saved cards</Button>}
              <Button variant="secondary" onPress={() => writeFrom(lastRead.saved ? { id: lastRead.saved.id, name: lastRead.saved.name, dump } : { name: "Last read (not saved)", dump })}>Write to another card…</Button>
              <Button variant="ghost" onPress={exportIt}>Export .mct</Button>
            </Card.Content>
            <ErrorBox error={expErr} />
          </Card>
          <DumpView dump={dump} />
        </>
      )}

      <SaveDialog open={saveOpen} onOpenChange={setSaveOpen} dump={dump} cards={cards}
        onSaved={(r) => { setLastRead({ dump, saved: r }); reloadCards(); notify(`Saved “${r.name}”`); }} />
    </div>
  );
}
