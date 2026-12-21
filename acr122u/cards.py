"""Saved cards: dumps stored as JSON in data/cards/ (like MCT's dump files)."""
from __future__ import annotations

import json
import re
import time
from pathlib import Path

DIR = Path(__file__).resolve().parent.parent / "data" / "cards"
_ID = re.compile(r"^[A-Za-z0-9._-]{1,60}$")


def slug(name: str) -> str:
    s = re.sub(r"[^A-Za-z0-9._-]+", "-", name.strip()).strip("-.")[:60]
    if not s:
        raise ValueError("give the card a name")
    return s


def _path(card_id: str) -> Path:
    if not _ID.match(card_id):
        raise ValueError("bad card id")
    return DIR / f"{card_id}.json"


def _summary(card_id: str, rec: dict) -> dict:
    blocks = [b for s in rec["dump"]["sectors"] for b in s["blocks"]]
    d = rec["dump"]
    sectors_read = sum(1 for s in d["sectors"] if any(s["blocks"]))
    return {"id": card_id, "name": rec["name"], "uid": d.get("uid"), "type": d.get("type"),
            "sectorsRead": sectors_read, "sectors": len(d["sectors"]),
            "savedAt": rec["savedAt"], "readable": sum(1 for b in blocks if b), "total": len(blocks)}


def save(name: str, dump: dict, overwrite: bool = False) -> dict:
    card_id = slug(name)
    p = _path(card_id)
    if p.exists() and not overwrite:
        raise ValueError(f"a card named '{card_id}' already exists")
    if not dump.get("sectors"):
        raise ValueError("nothing to save: read a card first")
    from .dumps import validate_dump
    validate_dump(dump)
    DIR.mkdir(parents=True, exist_ok=True)
    rec = {"name": name.strip(), "savedAt": int(time.time()), "dump": dump}
    p.write_text(json.dumps(rec))
    return _summary(card_id, rec)


def list_cards() -> list[dict]:
    out = []
    if DIR.is_dir():
        for p in DIR.glob("*.json"):
            try:
                out.append(_summary(p.stem, json.loads(p.read_text())))
            except (ValueError, KeyError):
                continue
    return sorted(out, key=lambda c: c["savedAt"], reverse=True)


def get(card_id: str) -> dict:
    p = _path(card_id)
    if not p.is_file():
        raise FileNotFoundError(card_id)
    rec = json.loads(p.read_text())
    return {**_summary(card_id, rec), "dump": rec["dump"]}


def delete(card_id: str) -> None:
    p = _path(card_id)
    if not p.is_file():
        raise FileNotFoundError(card_id)
    p.unlink()


def rename(card_id: str, new_name: str) -> dict:
    src = _path(card_id)
    if not src.is_file():
        raise FileNotFoundError(card_id)
    new_id = slug(new_name)
    dst = _path(new_id)
    if dst.exists() and new_id != card_id:
        raise ValueError(f"a card named '{new_id}' already exists")
    rec = json.loads(src.read_text())
    rec["name"] = new_name.strip()
    dst.write_text(json.dumps(rec))
    if new_id != card_id:
        src.unlink()
    return _summary(new_id, rec)
