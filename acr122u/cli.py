from __future__ import annotations

import argparse
import sys

from .reader import (ACR122U, CardError, DEFAULT_KEYS, KEY_A, KEY_B,
                     blocks_in_sector, is_trailer, sector_of)


def _key(args) -> tuple[bytes, int]:
    return bytes.fromhex(args.key), (KEY_B if args.key_type.upper() == "B" else KEY_A)


def cmd_uid(r: ACR122U, args) -> None:
    print(r.uid().hex().upper())


def cmd_dump(r: ACR122U, args) -> None:
    sectors = range(16) if args.sectors is None else range(args.sectors)
    for s in sectors:
        blocks = blocks_in_sector(s)
        found = r.find_key(blocks[0], [args.key] if args.key else DEFAULT_KEYS)
        if not found:
            print(f"sector {s:2}: locked (no known key)")
            continue
        key, kt = found
        for b in blocks:
            r.authenticate(b, key, kt)
            print(f"block {b:3}: {r.read_block(b).hex(' ').upper()}")


def cmd_read(r: ACR122U, args) -> None:
    key, kt = _key(args)
    r.authenticate(args.block, key, kt)
    print(r.read_block(args.block).hex(" ").upper())


def cmd_write(r: ACR122U, args) -> None:
    data = bytes.fromhex(args.data)
    if len(data) != 16:
        sys.exit("data must be 32 hex chars (16 bytes)")
    if args.block == 0:
        sys.exit("refusing to write block 0 (manufacturer block)")
    if is_trailer(args.block) and not args.allow_trailer:
        sys.exit(f"block {args.block} is a sector trailer (keys + access bits); "
                 "a bad write can brick the sector. Use --allow-trailer if you are sure.")
    key, kt = _key(args)
    print(f"UID {r.uid().hex().upper()}  sector {sector_of(args.block)}  block {args.block}")
    print(f"  new data: {data.hex(' ').upper()}")
    if not args.yes:
        sys.exit("dry run: nothing written. Re-run with --yes to write.")
    r.authenticate(args.block, key, kt)
    r.write_block(args.block, data)
    print("  verify  :", r.read_block(args.block).hex(" ").upper())


def cmd_buzzer(r: ACR122U, args) -> None:
    r.buzzer(args.state == "on")
    print(f"buzzer {args.state}")


def main(argv=None) -> None:
    p = argparse.ArgumentParser(prog="acr122u", description=__doc__)
    sub = p.add_subparsers(dest="cmd", required=True)

    sub.add_parser("uid", help="print card UID").set_defaults(fn=cmd_uid)

    d = sub.add_parser("dump", help="dump sectors, trying common default keys")
    d.add_argument("--key", help="only try this 12-hex-char key")
    d.add_argument("--sectors", type=int, help="number of sectors (default 16 = 1K)")
    d.set_defaults(fn=cmd_dump)

    for name, fn in (("read", cmd_read), ("write", cmd_write)):
        c = sub.add_parser(name, help=f"{name} one 16-byte block")
        c.add_argument("block", type=int)
        if name == "write":
            c.add_argument("data", help="32 hex chars")
            c.add_argument("--yes", action="store_true", help="actually write")
            c.add_argument("--allow-trailer", action="store_true")
        c.add_argument("--key", default="FFFFFFFFFFFF")
        c.add_argument("--key-type", default="A", choices=["A", "B", "a", "b"])
        c.set_defaults(fn=fn)

    b = sub.add_parser("buzzer", help="turn the card-detect beep on/off")
    b.add_argument("state", choices=["on", "off"])
    b.set_defaults(fn=cmd_buzzer)

    args = p.parse_args(argv)
    try:
        with ACR122U.connect() as r:
            args.fn(r, args)
    except CardError as e:
        sys.exit(f"error: {e}")
