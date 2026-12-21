import { useEffect, useState } from "react";
import { Button, Card, Chip, Switch } from "@heroui/react";
import { api, ascii, isTrailer, sectorBlocks, spaced } from "./api";
import { ErrorBox, Note } from "./ui";

function Editor({ block, hex, onApply }) {
  const [text, setText] = useState(hex || "");
  const [err, setErr] = useState(null);
  useEffect(() => { setText(hex || ""); setErr(null); }, [block, hex]);
  const clean = text.replace(/\s/g, "").toUpperCase();
  const apply = async () => {
    setErr(null);
    if (!/^[0-9A-F]{32}$/.test(clean)) return setErr("Needs exactly 32 hex characters (16 bytes).");
    if (isTrailer(block)) {
      const r = await api("decode-access", { hex: clean.slice(12, 20) }).catch((e) => ({ valid: false, warning: e.message }));
      if (!r.valid) return setErr(`Refused: ${r.warning} Editing this would make the sector unusable.`);
    }
    if (block === 0) { const x = clean.match(/../g).map((h) => parseInt(h, 16)); if ((x[0] ^ x[1] ^ x[2] ^ x[3]) !== x[4]) return setErr("Refused: byte 5 (BCC) must be the XOR of the 4 UID bytes."); }
    onApply(block, clean);
  };
  return (
    <div className="flex flex-col gap-2 border-t border-border pt-3">
      <label className="text-xs text-muted" htmlFor="blk-edit">Edit this block (hex)</label>
      <textarea id="blk-edit" rows={2} value={text} onChange={(e) => setText(e.target.value)} className="hex rounded-lg border border-border bg-transparent p-2 text-xs" />
      <div className="text-xs text-muted">{clean.length / 2} / 16 bytes · edits stay in this view until you save the card.</div>
      <ErrorBox error={err} />
      <div><Button size="sm" onPress={apply}>Apply edit</Button></div>
    </div>);
}

function Detail({ block, hex, onApply }) {
  const [info, setInfo] = useState(null);
  useEffect(() => {
    setInfo(null);
    if (!hex) return;
    let live = true;
    (isTrailer(block) ? api("decode-access", { hex: hex.slice(12, 20) }).then((r) => ({ kind: "trailer", ...r }))
      : api("decode-value", { hex }).then((r) => ({ kind: "data", ...r })))
      .then((r) => live && setInfo(r)).catch(() => {});
    return () => { live = false; };
  }, [block, hex]);
  if (!hex) return <p className="text-sm text-muted">Block {block} could not be read: no key in your key files opened this sector.{onApply && " You can still type its data below."}{onApply && <Editor block={block} hex="" onApply={onApply} />}</p>;
  return (
    <div className="flex flex-col gap-2 text-sm">
      <div className="font-medium">Block {block}{block === 0 ? " · manufacturer block" : isTrailer(block) ? " · sector trailer" : ""}</div>
      <div className="hex break-all">{spaced(hex)}</div>
      <div>Text: <span className="hex">{ascii(hex)}</span></div>
      {info?.kind === "data" && block !== 0 && (info.valid ? <Chip color="accent">Value block: {info.value} (address {info.addr})</Chip> : null)}
      {onApply && block !== undefined && <Editor block={block} hex={hex} onApply={onApply} />}
      {info?.kind === "trailer" && (info.valid ? (
        <div className="flex flex-col gap-1">
          <div>Key A <span className="hex">{hex.slice(0, 12)}</span> · Key B <span className="hex">{hex.slice(20)}</span></div>
          <table className="hex w-full text-xs"><thead><tr className="text-left text-muted"><th>Block</th><th>Bits</th><th>Read</th><th>Write</th><th>+/−</th></tr></thead><tbody>
            {info.groups.map((g) => g.kind === "trailer"
              ? <tr key={g.group}><td>Trailer</td><td>{g.code}</td><td>AC {g.access_read}</td><td>A {g.keyA_write}, B {g.keyB_write}, AC {g.access_write}</td><td>B rd {g.keyB_read}</td></tr>
              : <tr key={g.group}><td>{g.group}{g.kind === "value" ? " (val)" : ""}</td><td>{g.code}</td><td>{g.read}</td><td>{g.write}</td><td>{g.kind === "value" ? `${g.increment}/${g.decrement}` : "–"}</td></tr>)}
          </tbody></table>
        </div>) : <Note title="Invalid access bits">{info.warning}</Note>)}
    </div>
  );
}

/** Read-only view of a dump: sectors on the left, details of the selected block on the right. */
export default function DumpView({ dump, highlight, onEdit, editedLabel = "edited" }) {
  const [showText, setShowText] = useState(false);
  const [sel, setSel] = useState(null);
  useEffect(() => setSel(null), [dump.uid, dump.sectors.length]);
  const hexOf = (b) => { for (const s of dump.sectors) { const i = sectorBlocks(s.sector).indexOf(b); if (i >= 0) return s.blocks[i]; } return null; };
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
      <div className="flex flex-col gap-3">
      <Switch isSelected={showText} onChange={setShowText}><Switch.Control><Switch.Thumb /></Switch.Control><Switch.Content>Show text (ASCII) next to the hex</Switch.Content></Switch>
      <div className="grid gap-3 xl:grid-cols-2">
        {dump.sectors.map((s) => {
          const bl = sectorBlocks(s.sector);
          const locked = !s.blocks.some(Boolean);
          return (
            <Card key={s.sector}>
              <Card.Header className="flex-row items-center justify-between">
                <Card.Title>Sector {s.sector}</Card.Title>
                {locked ? <Chip size="sm" color="warning">Locked: key unknown</Chip>
                  : <span className="hex text-xs text-muted">A {s.keyA ?? "?"} · B {s.keyB ?? "?"}</span>}
              </Card.Header>
              <Card.Content className="flex flex-col gap-0.5">
                {s.blocks.map((h, i) => {
                  const b = bl[i];
                  return (
                    <button key={b} onClick={() => setSel(b)} aria-pressed={sel === b}
                      className={`hex flex gap-3 rounded px-2 py-1 text-left text-xs ${sel === b ? "bg-accent/15" : "hover:bg-default"} ${highlight?.has(b) ? "outline outline-1 outline-danger" : ""}`}>
                      <span className="w-7 shrink-0 text-muted">{b}</span>
                      <span className={`whitespace-nowrap ${isTrailer(b) || b === 0 ? "text-warning" : ""} ${h ? "" : "text-muted"}`}>{h ? spaced(h) : "?? (not read)"}</span>
                      {showText && h && <span className="text-muted">{ascii(h)}</span>}
                      {highlight?.has(b) && onEdit && <span className="ml-auto text-danger">{editedLabel}</span>}
                    </button>);
                })}
              </Card.Content>
            </Card>);
        })}
      </div>
      </div>
      <Card className="lg:sticky lg:top-4 lg:self-start">
        <Card.Header><Card.Title>Block details</Card.Title></Card.Header>
        <Card.Content>{sel == null ? <p className="text-sm text-muted">Select a block to decode it. Orange rows are the manufacturer block and sector trailers (keys + access bits).</p> : <Detail block={sel} hex={hexOf(sel)} onApply={onEdit} />}</Card.Content>
      </Card>
    </div>
  );
}
