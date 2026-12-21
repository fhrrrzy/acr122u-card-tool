"""Key files: one 12-hex-digit key per line, '#' starts a comment (MCT / Proxmark format)."""
from __future__ import annotations

import re
from pathlib import Path

BUILTIN_DIR = Path(__file__).parent / "keys"
USER_DIR = Path(__file__).resolve().parent.parent / "data" / "keys"
_NAME = re.compile(r"^[A-Za-z0-9_.-]{1,64}\.keys$")


def parse_keys(text: str) -> list[str]:
    keys: list[str] = []
    for line in text.splitlines():
        line = line.split("#", 1)[0].strip().upper()
        if not line:
            continue
        if not re.fullmatch(r"[0-9A-F]{12}", line):
            raise ValueError(f"invalid key line: {line!r}")
        if line not in keys:
            keys.append(line)
    return keys


def valid_name(name: str) -> bool:
    return bool(_NAME.match(name))


def list_files() -> list[dict]:
    out = []
    for kind, d in (("builtin", BUILTIN_DIR), ("user", USER_DIR)):
        if d.is_dir():
            for p in sorted(d.glob("*.keys")):
                out.append({"name": p.name, "kind": kind, "count": len(parse_keys(p.read_text()))})
    return out


def _path(name: str) -> Path:
    if not valid_name(name):
        raise ValueError("key file name must look like mykeys.keys")
    for d in (USER_DIR, BUILTIN_DIR):
        if (d / name).is_file():
            return d / name
    raise FileNotFoundError(name)


def read_file(name: str) -> str:
    return _path(name).read_text()


def save_user_file(name: str, text: str, overwrite: bool = False) -> None:
    if not valid_name(name):
        raise ValueError("key file name must look like mykeys.keys")
    if (BUILTIN_DIR / name).exists():
        raise ValueError("cannot overwrite a built-in key file; pick another name")
    parse_keys(text)  # validate
    if (USER_DIR / name).exists() and not overwrite:
        raise ValueError(f"a key file named '{name}' already exists")
    USER_DIR.mkdir(parents=True, exist_ok=True)
    (USER_DIR / name).write_text(text if text.endswith("\n") else text + "\n")


def load_keys(names: list[str]) -> list[str]:
    keys: list[str] = []
    for n in names:
        for k in parse_keys(read_file(n)):
            if k not in keys:
                keys.append(k)
    return keys
