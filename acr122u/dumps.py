"""Dump model + MCT-compatible text format (.mct) + diff.

Dump = {"uid": hex, "sectors": [{"sector": n, "keyA": hex|None, "keyB": hex|None,
         "blocks": [hex32 | None, ...]}]}
"""
from __future__ import annotations

import re

from .reader import blocks_in_sector

_HEX32 = re.compile(r"^[0-9A-Fa-f]{32}$")


def validate_dump(dump: dict) -> dict:
    """Reject malformed dumps before any of their block numbers reach the card."""
    if not isinstance(dump, dict) or not isinstance(dump.get("sectors"), list) or not dump["sectors"]:
        raise ValueError("invalid dump: no sectors")
    seen = set()
    for s in dump["sectors"]:
        n = s.get("sector") if isinstance(s, dict) else None
        if not isinstance(n, int) or isinstance(n, bool) or not 0 <= n < 40:
            raise ValueError(f"invalid dump: sector {n!r} out of range (0-39)")
        if n in seen:
            raise ValueError(f"invalid dump: sector {n} appears twice")
        seen.add(n)
        blocks = s.get("blocks")
        if not isinstance(blocks, list) or len(blocks) != len(blocks_in_sector(n)):
            raise ValueError(f"invalid dump: sector {n} must have {len(blocks_in_sector(n))} blocks")
        for b in blocks:
            if b is not None and not (isinstance(b, str) and _HEX32.match(b)):
                raise ValueError(f"invalid dump: sector {n} has a block that is not 32 hex characters")
    return dump


def to_mct(dump: dict) -> str:
    lines = []
    for s in dump["sectors"]:
        lines.append(f"+Sector: {s['sector']}")
        for b in s["blocks"]:
            lines.append(b.upper() if b else "-" * 32)
    return "\n".join(lines) + "\n"


def from_mct(text: str) -> dict:
    sectors: list[dict] = []
    cur = None
    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue
        m = re.fullmatch(r"\+Sector:\s*(\d+)", line)
        if m:
            cur = {"sector": int(m.group(1)), "keyA": None, "keyB": None, "blocks": []}
            sectors.append(cur)
        elif cur is None:
            raise ValueError("expected '+Sector: N' header")
        elif _HEX32.match(line):
            cur["blocks"].append(line.upper())
        elif set(line) == {"-"}:
            cur["blocks"].append(None)
        else:
            raise ValueError(f"bad line: {line[:40]!r}")
    if not sectors:
        raise ValueError("empty dump")
    validate_dump({"sectors": sectors})
    for s in sectors:
        if len(s["blocks"]) != len(blocks_in_sector(s["sector"])):
            raise ValueError(f"sector {s['sector']} has {len(s['blocks'])} blocks")
        tr = s["blocks"][-1]
        if tr:  # keys are readable only if the card exposes them; MCT dumps carry them
            s["keyA"] = tr[:12]
            if tr[20:] != "0" * 12:
                s["keyB"] = tr[20:]
    uid = None
    if sectors[0]["sector"] == 0 and sectors[0]["blocks"][0]:
        b0 = bytes.fromhex(sectors[0]["blocks"][0])
        if b0[0] ^ b0[1] ^ b0[2] ^ b0[3] == b0[4]:  # valid BCC => 4-byte UID
            uid = b0[:4].hex().upper()
    return {"uid": uid, "sectors": sectors}


def diff(a: dict, b: dict) -> list[dict]:
    """Per-block differences between two dumps."""
    def flat(d):
        out = {}
        for s in d["sectors"]:
            for blk, data in zip(blocks_in_sector(s["sector"]), s["blocks"]):
                out[blk] = data
        return out
    fa, fb = flat(a), flat(b)
    res = []
    for blk in sorted(set(fa) | set(fb)):
        x, y = fa.get(blk), fb.get(blk)
        if x != y:
            res.append({"block": blk, "a": x, "b": y})
    return res


BIN_SIZES = {320: 5, 1024: 16, 2048: 32, 4096: 40}  # Mini, 1K, 2K, 4K


def to_bin(dump: dict) -> tuple[bytes, int]:
    """Raw binary image (all blocks in order). Unreadable blocks become zeros; returns (bytes, n_missing)."""
    out, missing = bytearray(), 0
    for s in dump["sectors"]:
        for b in s["blocks"]:
            if b:
                out += bytes.fromhex(b)
            else:
                out += bytes(16)
                missing += 1
    return bytes(out), missing


def from_bin(raw: bytes) -> dict:
    n = BIN_SIZES.get(len(raw))
    if n is None:
        raise ValueError(f"unexpected file size {len(raw)} bytes (a MIFARE Classic image is 320, 1024, 2048 or 4096 bytes)")
    lines, pos = [], 0
    for s in range(n):
        lines.append(f"+Sector: {s}")
        for _ in blocks_in_sector(s):
            lines.append(raw[pos:pos + 16].hex().upper())
            pos += 16
    return from_mct("\n".join(lines))
