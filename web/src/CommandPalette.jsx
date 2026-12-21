import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Modal } from "@heroui/react";

/** Ctrl/Cmd+K: type to find a section or a saved card and jump there. It never writes anything by itself. */
export default function CommandPalette({ open, onOpenChange, commands }) {
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const list = useRef(null);
  useEffect(() => { if (open) { setQ(""); setI(0); } }, [open]);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return commands.filter((c) => !t || `${c.group} ${c.label}`.toLowerCase().includes(t));
  }, [q, commands]);
  useEffect(() => setI(0), [q]);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }); }, [i]);
  const run = (c) => { if (!c) return; onOpenChange(false); c.run(); };
  const onKey = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(x + 1, shown.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(x - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); run(shown[i]); }
  };
  return (
    <Modal.Backdrop isOpen={open} onOpenChange={onOpenChange}>
      <Modal.Container><Modal.Dialog className="sm:max-w-[520px]" aria-label="Command palette">
        <Modal.Body className="flex flex-col gap-2 p-3">
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder="Go to…  (type: write, verify, a card name)"
            aria-label="Search commands" className="rounded-lg border border-border bg-transparent px-3 py-2 outline-none focus:border-accent" />
          <ul ref={list} role="listbox" className="max-h-72 overflow-auto">
            {shown.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted">Nothing matches “{q}”.</li>}
            {shown.map((c, n) => (
              <Fragment key={c.id}>
              {(n === 0 || shown[n - 1].group !== c.group) && <li role="presentation" className="px-3 pb-1 pt-2 text-xs font-medium text-muted">{c.group}</li>}
              <li role="option" aria-selected={n === i} onMouseEnter={() => setI(n)} onClick={() => run(c)}
                className={`flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm ${n === i ? "bg-accent/15" : ""}`}>
                <span className="mr-auto">{c.label}</span>
                {c.keys && <kbd className="hex rounded border border-border px-1.5 text-xs text-muted">{c.keys}</kbd>}
              </li>
              </Fragment>))}
          </ul>
          <div className="flex flex-wrap items-center gap-3 border-t border-border px-1 pt-2 text-xs text-muted">
            <span><kbd className="hex rounded border border-border px-1">↑↓</kbd> Navigate</span>
            <span><kbd className="hex rounded border border-border px-1">↵</kbd> Select</span>
            <span><kbd className="hex rounded border border-border px-1">Esc</kbd> Close</span>
            <span className="ml-auto">Shortcuts: 1–6 sections · R read card</span>
          </div>
        </Modal.Body>
      </Modal.Dialog></Modal.Container>
    </Modal.Backdrop>
  );
}
