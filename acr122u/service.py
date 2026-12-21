"""Card-level operations built on ACR122U: key mapping, dump, write dump."""
from __future__ import annotations

from . import mifare
from .dumps import validate_dump
from .reader import (ACR122U, CardError, KEY_A, KEY_B, blocks_in_sector,
                     is_trailer, sector_of)


def key_map(r: ACR122U, keys: list[str], sectors: int = 16, thorough: bool = False,
            progress=None) -> dict[int, dict]:
    """Dictionary attack with *known* keys: sector -> {'A': hex|None, 'B': hex|None}.

    Speed-ups: keys that already worked on an earlier sector are tried first (cards usually
    reuse keys), and a key that opened A is tried for B right away. Every failed try costs a
    card reset, so ordering matters more than anything else.

    thorough=False: when no key opened Key A of a sector, Key B is only tried with keys that already
    worked elsewhere on this card (a failed try costs ~0.2 s on the ACR122U, so trying every key as B
    on every locked sector is what makes unknown cards slow). thorough=True tries every key as B too."""
    out: dict[int, dict] = {}
    hits: list[str] = []  # keys that worked so far, most recent first
    for s in range(sectors):
        if progress:
            progress(f"Finding keys · sector {s + 1}/{sectors}")
        first = blocks_in_sector(s)[0]
        found = {"A": None, "B": None}
        order = list(dict.fromkeys(hits + keys))
        for name, kt in (("A", KEY_A), ("B", KEY_B)):
            cands = ([found["A"]] if name == "B" and found["A"] else []) + order
            if name == "B" and not found["A"] and not thorough:
                cands = list(dict.fromkeys(hits))
            for hexkey in dict.fromkeys(cands):
                try:
                    r.authenticate(first, bytes.fromhex(hexkey), kt)
                except CardError:
                    r._reset()
                    continue
                found[name] = hexkey
                if hexkey in hits:
                    hits.remove(hexkey)
                hits.insert(0, hexkey)
                break
        out[s] = found
    return out


def _read_sector(r: ACR122U, sector: int, km: dict) -> list[bytes | None]:
    """Authenticate once per sector, then read all its blocks; fall back to the other key
    per block if the access bits forbid reading with the first one."""
    blocks = list(blocks_in_sector(sector))
    res: list[bytes | None] = [None] * len(blocks)
    for name, kt in (("A", KEY_A), ("B", KEY_B)):
        if not km[name] or all(x is not None for x in res):
            continue
        try:
            r.authenticate(blocks[0], bytes.fromhex(km[name]), kt)
        except CardError:
            r._reset()
            continue
        for i, b in enumerate(blocks):
            if res[i] is not None:
                continue
            try:
                res[i] = r.read_block(b)
            except CardError:
                # a refused read halts the tag: re-select and re-authenticate for the rest
                r._reset()
                try:
                    r.authenticate(blocks[0], bytes.fromhex(km[name]), kt)
                except CardError:
                    r._reset()
                    break
    return res


def dump_card(r: ACR122U, keys: list[str], sectors: int = 16, thorough: bool = False,
              progress=None) -> dict:
    kmap = key_map(r, keys, sectors, thorough, progress)
    out = []
    for s in range(sectors):
        if progress:
            progress(f"Reading · sector {s + 1}/{sectors}")
        km = kmap[s]
        data = _read_sector(r, s, km) if (km["A"] or km["B"]) else [None] * len(blocks_in_sector(s))
        blocks: list[str | None] = []
        for b, d in zip(blocks_in_sector(s), data):
            if d is not None and is_trailer(b):
                raw = bytearray(d)  # insert known keys like MCT does
                if km["A"]:
                    raw[0:6] = bytes.fromhex(km["A"])
                if km["B"]:
                    raw[10:16] = bytes.fromhex(km["B"])
                d = bytes(raw)
            blocks.append(d.hex().upper() if d is not None else None)
        out.append({"sector": s, "keyA": km["A"], "keyB": km["B"], "blocks": blocks})
    return {"uid": r.uid().hex().upper(), "sectors": out}


def writable_blocks(dump: dict) -> list[int]:
    """Blocks a write may touch: data blocks present in the dump (never block 0 or trailers)."""
    validate_dump(dump)
    out = []
    for s in dump["sectors"]:
        for b, data in zip(blocks_in_sector(s["sector"]), s["blocks"]):
            if data and b != 0 and not is_trailer(b):
                out.append(b)
    return out


plan_write_dump = writable_blocks  # backwards-compatible name


def _source_maps(dump: dict):
    validate_dump(dump)
    data, keys = {}, {}
    for s in dump["sectors"]:
        keys[s["sector"]] = [k for k in (s.get("keyA"), s.get("keyB")) if k]
        for b, d in zip(blocks_in_sector(s["sector"]), s["blocks"]):
            data[b] = d
    return data, keys


def _open_sector(r: ACR122U, sector: int, cands: list[str]):
    """Authenticate the sector with the first working (key, type). Returns it or None."""
    first = blocks_in_sector(sector)[0]
    for kt in (KEY_A, KEY_B):
        for hexkey in dict.fromkeys(cands):
            try:
                r.authenticate(first, bytes.fromhex(hexkey), kt)
                return hexkey, kt
            except CardError:
                r._reset()
    return None


def block0_problem(dump: dict) -> str | None:
    """Why block 0 of this dump can't be copied, or None if it can."""
    try:
        b0 = dump["sectors"][0]["blocks"][0]
    except (KeyError, IndexError):
        b0 = None
    if not b0:
        return "block 0 was not readable when this card was saved"
    raw = bytes.fromhex(b0)
    if raw[0] ^ raw[1] ^ raw[2] ^ raw[3] != raw[4]:
        return "block 0 does not hold a valid 4-byte UID (BCC mismatch), so it is not copied"
    return None


def _selected(dump: dict, blocks: list[int] | None, block0: bool = False) -> list[int]:
    allowed = writable_blocks(dump)
    if block0:
        why = block0_problem(dump)
        if why:
            raise ValueError(f"Can't copy the UID: {why}.")
        allowed = [0] + allowed
    if blocks is None:
        return allowed
    bad = [b for b in blocks if b not in allowed]
    if bad:
        raise ValueError(f"these blocks cannot be written from this card: {bad} "
                         "(block 0, sector trailers and blocks missing from the saved card are excluded)")
    return sorted(set(blocks))


def check_target(r: ACR122U, dump: dict, keys: list[str], blocks: list[int] | None = None,
                 block0: bool = False) -> dict:
    """Read the selected blocks from the card on the reader and compare with the source."""
    sel = _selected(dump, blocks, block0)
    data, skeys = _source_maps(dump)
    out = []
    for sector in sorted({sector_of(b) for b in sel}):
        opened = _open_sector(r, sector, skeys.get(sector, []) + keys)
        for b in (x for x in sel if sector_of(x) == sector):
            cur = None
            if opened:
                try:
                    cur = r.read_block(b).hex().upper()
                except CardError:
                    r._reset()
                    opened = _open_sector(r, sector, [opened[0]])
            status = "no-access" if cur is None else ("same" if cur == data[b].upper() else "change")
            out.append({"block": b, "sector": sector, "current": cur, "new": data[b].upper(), "status": status})
    return {"uid": r.uid().hex().upper(), "blocks": out}


def write_dump(r: ACR122U, dump: dict, keys: list[str], blocks: list[int] | None = None,
               block0: bool = False) -> list[dict]:
    """Write the selected blocks of `dump` to the card and verify each one.

    Block 0 (UID + manufacturer data) is written only when block0=True, and last, so that if the
    card is not UID-changeable the data blocks are already done and the failure is clear."""
    sel = _selected(dump, blocks, block0)
    sel = [b for b in sel if b != 0] + ([0] if 0 in sel else [])
    data, skeys = _source_maps(dump)
    results = []
    for b in sel:
        cands = list(dict.fromkeys(skeys.get(sector_of(b), []) + keys))
        want = bytes.fromhex(data[b])
        ok, err = False, ("this card refuses block 0 writes (not a UID-changeable card), or no key allows it"
                          if b == 0 else "no key on this card allows writing this block")
        done = False
        for hexkey in cands:
            for kt in (KEY_B, KEY_A):  # access bits often grant write to key B only
                try:
                    r.authenticate(b, bytes.fromhex(hexkey), kt)
                    r.write_block(b, want)
                    ok = r.read_block(b) == want
                    err = None if ok else "written but read-back differs"
                    done = True
                    break
                except CardError:
                    r._reset()
            if done:
                break
        results.append({"block": b, "ok": ok, "error": err})
    return results


def verify_card(r: ACR122U, dump: dict, keys: list[str]) -> dict:
    """Compare the card on the reader with a source dump (all its writable data blocks).

    Result: matches=True when every comparable block is identical (the card is already written /
    a duplicate of the source). `sameUid` flags the source card itself or a UID clone of it."""
    chk = check_target(r, dump, keys, None)
    differ = [b["block"] for b in chk["blocks"] if b["status"] == "change"]
    no_access = [b["block"] for b in chk["blocks"] if b["status"] == "no-access"]
    compared = len(chk["blocks"]) - len(no_access)
    return {
        "uid": chk["uid"],
        "sameUid": bool(dump.get("uid")) and dump["uid"].upper() == chk["uid"],
        "compared": compared,
        "differ": differ,
        "noAccess": no_access,
        "matches": compared > 0 and not differ and not no_access,
        "blocks": chk["blocks"],
    }


def _write_one(r: ACR122U, block: int, cands: list[str], data: bytes) -> str | None:
    """Write one block trying each candidate key as B then A. Returns None on success or an error text."""
    for hexkey in dict.fromkeys(cands):
        for kt in (KEY_B, KEY_A):
            try:
                r.authenticate(block, bytes.fromhex(hexkey), kt)
                r.write_block(block, data)
                return None
            except CardError:
                r._reset()
    return "no known key allows writing this block"


def format_check(r: ACR122U, keys: list[str], sectors: int = 16) -> dict:
    """Which sectors can be reset to factory state with the known keys (nothing is written)."""
    km = key_map(r, keys, sectors)
    return {"uid": r.uid().hex().upper(),
            "sectors": [{"sector": s, "ready": bool(km[s]["A"] or km[s]["B"])} for s in range(sectors)]}


def format_card(r: ACR122U, keys: list[str], sectors: int = 16) -> list[dict]:
    """Reset every openable sector: trailer -> factory keys/access bits, data blocks -> zeros.

    Block 0 is never touched. The trailer is written first so data blocks the old access bits
    forbade become writable with the default key."""
    km = key_map(r, keys, sectors)
    results = []
    for s in range(sectors):
        found = [k for k in (km[s]["A"], km[s]["B"]) if k]
        if not found:
            results.append({"sector": s, "ok": False, "error": "no known key opens this sector"})
            continue
        bl = list(blocks_in_sector(s))
        err = _write_one(r, bl[-1], found, mifare.FACTORY_TRAILER)
        if err:
            results.append({"sector": s, "ok": False, "error": f"keys/access bits: {err}"})
            continue
        default = ["FFFFFFFFFFFF"]
        bad = [b for b in bl[:-1] if b != 0 and _write_one(r, b, default, bytes(16))]
        results.append({"sector": s, "ok": not bad, "error": f"could not clear blocks {bad}" if bad else None})
    return results
