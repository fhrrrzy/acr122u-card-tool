import { useEffect, useRef, useState } from "react";
import { Tabs } from "@heroui/react";
import { api } from "./api";
import { useStatus } from "./hooks";
import StatusBar from "./StatusBar";
import ReadTab from "./ReadTab";
import WriteTab from "./WriteTab";
import VerifyTab from "./VerifyTab";
import CardsTab from "./CardsTab";
import ToolsTab from "./ToolsTab";
import KeysTab from "./KeysTab";
import CommandPalette from "./CommandPalette";
import { ToastProvider } from "./ui";

export default function App() {
  return <ToastProvider><AppInner /></ToastProvider>;
}

function AppInner() {
  const status = useStatus();
  const [tab, setTab] = useState("read");
  const [lastRead, setLastRead] = useState(null);   // {dump, saved: summary|null}
  const [source, setSource] = useState(null);       // what Write will write: {id?, name, dump}
  const [cardsView, setCardsView] = useState(null); // ask Saved cards to open a card
  const [cards, setCards] = useState([]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [pendingRead, setPendingRead] = useState(false);
  const [verify, setVerify] = useState({ source: null, scanning: true, results: [] }); // survives tab switches
  const reloadCards = () => api("cards/list").then((r) => setCards(r.cards)).catch(() => {});
  useEffect(() => { reloadCards(); }, []);

  // live card placed/removed log
  const [events, setEvents] = useState([]);
  const prevUid = useRef(null);
  useEffect(() => {
    if (!status.loaded || status.offline || status.busy) return;
    const uid = status.card?.uid ?? null;
    if (uid === prevUid.current) return;
    const evt = { t: Date.now(), kind: uid ? "placed" : "removed", uid: uid ?? prevUid.current };
    if (!(prevUid.current === null && uid === null)) setEvents((e) => [evt, ...e].slice(0, 30));
    prevUid.current = uid;
  }, [status.card?.uid, status.loaded, status.busy, status.offline]);

  const writeFrom = (src) => { setSource(src); setTab("write"); };
  const verifyFrom = (src) => { setVerify((v) => ({ ...v, source: src, scanning: true })); setTab("verify"); };
  const openCard = (id) => { setCardsView({ id }); setTab("cards"); };
  const SECTIONS = [["read", "Read"], ["write", "Write"], ["verify", "Verify"], ["cards", "Saved cards"], ["keys", "Key files"], ["tools", "Tools"]];
  const commands = [
    ...SECTIONS.map(([id, label], n) => ({ id: `go-${id}`, group: "Go to", label, keys: String(n + 1), run: () => setTab(id) })),
    { id: "read-now", group: "Action", label: "Read the card on the reader", keys: "R", run: () => { setTab("read"); setPendingRead(true); } },
    ...cards.flatMap((c) => [
      { id: `open-${c.id}`, group: "Saved card", label: `Open “${c.name}”`, run: () => openCard(c.id) },
      { id: `write-${c.id}`, group: "Saved card", label: `Write “${c.name}” to a card…`, run: () => api("cards/get", { id: c.id }).then((r) => writeFrom({ id: c.id, name: r.name, dump: r.dump })) },
      { id: `verify-${c.id}`, group: "Saved card", label: `Verify cards against “${c.name}”`, run: () => api("cards/get", { id: c.id }).then((r) => verifyFrom({ id: c.id, name: r.name, dump: r.dump })) },
    ]),
  ];
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPaletteOpen((o) => !o); return; }
      const t = e.target;
      if (e.ctrlKey || e.metaKey || e.altKey || paletteOpen || t.closest?.("input, textarea, select, [contenteditable], [role=dialog], [role=alertdialog]")) return;
      const n = Number(e.key);
      if (n >= 1 && n <= SECTIONS.length) setTab(SECTIONS[n - 1][0]);
      else if (e.key.toLowerCase() === "r") { setTab("read"); setPendingRead(true); }
      else if (e.key === "/" || e.key === "?") { e.preventDefault(); setPaletteOpen(true); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [paletteOpen]);
  const common = { pendingRead, clearPendingRead: () => setPendingRead(false), status, cards, reloadCards, lastRead, setLastRead, writeFrom, openCard, verifyFrom, go: setTab };

  const TABS = [
    ["read", "Read", <ReadTab {...common} events={events} />],
    ["write", "Write", <WriteTab {...common} source={source} setSource={setSource} />],
    ["verify", `Verify${verify.results.length ? ` · ${verify.results.length}` : ""}`, <VerifyTab {...common} session={verify} setSession={setVerify} />],
    ["cards", `Saved cards${cards.length ? ` · ${cards.length}` : ""}`, <CardsTab {...common} view={cardsView} setView={setCardsView} />],
    ["keys", "Key files", <KeysTab />],
    ["tools", "Tools", <ToolsTab status={status} cards={cards} />],
  ];

  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-6">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">ACR122U Card Tool</h1>
          <p className="text-sm text-muted">MIFARE Classic · read, save, write · runs only on this computer</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setPaletteOpen(true)} className="hex rounded-full border border-border px-3 py-1 text-xs text-muted hover:bg-default" aria-label="Open command palette">Commands · Ctrl K</button>
          <StatusBar status={status} />
        </div>
      </header>
      <Tabs selectedKey={tab} onSelectionChange={(k) => setTab(String(k))}>
        <Tabs.ListContainer>
          <Tabs.List aria-label="Sections">
            {TABS.map(([id, label]) => <Tabs.Tab key={id} id={id}>{label}<Tabs.Indicator /></Tabs.Tab>)}
          </Tabs.List>
        </Tabs.ListContainer>
        {TABS.map(([id, , el]) => <Tabs.Panel key={id} id={id}>{el}</Tabs.Panel>)}
      </Tabs>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} commands={commands} />
    </div>
  );
}
