import { Button, Checkbox } from "@heroui/react";
import { isTrailer, sectorBlocks } from "./api";

/** Why a block can't be chosen, or null if it can. */
export const lockReason = (b, hex) =>
  b === 0 ? "Block 0 holds the UID; it is read-only on normal cards"
    : isTrailer(b) ? "Sector trailer (keys + access bits) is never written by this flow"
    : !hex ? "Not in the saved data (sector was locked when read)" : null;

export function writableOf(dump) {
  return dump.sectors.flatMap((s) => sectorBlocks(s.sector).filter((b, i) => !lockReason(b, s.blocks[i])));
}

/** Choose which data blocks to write. `selected` is a Set of block numbers. */
export default function BlockPicker({ dump, selected, onChange }) {
  const all = writableOf(dump);
  const set = (blocks, on) => { const n = new Set(selected); blocks.forEach((b) => (on ? n.add(b) : n.delete(b))); onChange(n); };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span>{selected.size} of {all.length} data blocks selected</span>
        <Button size="sm" variant="ghost" onPress={() => onChange(new Set(all))}>Select all</Button>
        <Button size="sm" variant="ghost" onPress={() => onChange(new Set())}>Clear</Button>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {dump.sectors.map((s) => {
          const bl = sectorBlocks(s.sector);
          const can = bl.filter((b, i) => !lockReason(b, s.blocks[i]));
          const n = can.filter((b) => selected.has(b)).length;
          return (
            <div key={s.sector} className="rounded-lg border border-border p-2">
              <Checkbox isDisabled={!can.length} isSelected={can.length > 0 && n === can.length} isIndeterminate={n > 0 && n < can.length}
                onChange={(on) => set(can, on)} aria-label={`Sector ${s.sector}`}>
                <Checkbox.Content><Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
                  <span className="text-sm">Sector {s.sector}{!can.length && <span className="text-muted"> · nothing to write</span>}</span></Checkbox.Content>
              </Checkbox>
              <div className="mt-2 flex flex-wrap gap-1">
                {bl.map((b, i) => {
                  const why = lockReason(b, s.blocks[i]);
                  const on = selected.has(b);
                  return (
                    <button key={b} disabled={!!why} title={why || (on ? "Will be written" : "Will not be written")} aria-pressed={on}
                      aria-label={`Block ${b}${why ? `: ${why}` : ""}`} onClick={() => set([b], !on)}
                      className={`hex min-w-9 rounded px-1.5 py-0.5 text-xs ${why ? "cursor-not-allowed bg-default/40 text-muted line-through" : on ? "bg-accent text-accent-foreground" : "bg-default hover:bg-default/70"}`}>
                      {b}
                    </button>);
                })}
              </div>
            </div>);
        })}
      </div>
      <p className="text-xs text-muted">Crossed-out blocks can’t be written: block 0 (UID), sector trailers (keys and access bits), and blocks that weren’t readable when the card was saved. Hover a block for the reason.</p>
    </div>
  );
}
