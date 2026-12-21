"""Pure MIFARE Classic helpers: access bits, value blocks, BCC. No hardware."""
from __future__ import annotations

import struct

# C1C2C3 -> (read, write, increment, decrement) for data blocks
_DATA = {
    "000": ("A|B", "A|B", "A|B", "A|B"),
    "010": ("A|B", "never", "never", "never"),
    "100": ("A|B", "B", "never", "never"),
    "110": ("A|B", "B", "B", "A|B"),
    "001": ("A|B", "never", "never", "A|B"),
    "011": ("B", "B", "never", "never"),
    "101": ("B", "never", "never", "never"),
    "111": ("never", "never", "never", "never"),
}
# C1C2C3 -> (write keyA, read AC, write AC, read keyB, write keyB) for the sector trailer
_TRAILER = {
    "000": ("A", "A", "never", "A", "A"),
    "010": ("never", "A", "never", "A", "never"),
    "100": ("B", "A|B", "never", "never", "B"),
    "110": ("never", "A|B", "never", "never", "never"),
    "001": ("A", "A", "A", "A", "A"),
    "011": ("B", "A|B", "B", "never", "B"),
    "101": ("never", "A|B", "B", "never", "never"),
    "111": ("never", "A|B", "never", "never", "never"),
}
_VALUE_CODES = {"110", "001"}


def bcc(uid: bytes) -> int:
    if len(uid) != 4:
        raise ValueError("BCC is defined for a 4-byte UID")
    x = 0
    for b in uid:
        x ^= b
    return x


def decode_access(ac: bytes, sector: int | None = None) -> dict:
    """Decode the 4 access bytes (trailer bytes 6..9). Invalid if inverted nibbles mismatch."""
    if len(ac) != 4:
        raise ValueError("access bits are 4 bytes (trailer bytes 6-9)")
    b6, b7, b8 = ac[0], ac[1], ac[2]
    n_c1, n_c2, n_c3 = b6 & 0xF, b6 >> 4, b7 & 0xF
    c1, c3, c2 = b7 >> 4, b8 >> 4, b8 & 0xF
    valid = (c1 ^ n_c1) == 0xF and (c2 ^ n_c2) == 0xF and (c3 ^ n_c3) == 0xF
    res: dict = {"valid": valid, "gpb": f"{ac[3]:02X}", "groups": []}
    if not valid:
        res["warning"] = ("Access bits are inconsistent (inverted copies do not match). "
                          "The sector is permanently unreadable on a real card if written like this.")
        return res
    n = 4 if (sector is None or sector < 32) else 4
    for g in range(n):
        code = f"{(c1 >> g) & 1}{(c2 >> g) & 1}{(c3 >> g) & 1}"
        if g == 3:
            w_a, r_ac, w_ac, r_b, w_b = _TRAILER[code]
            res["groups"].append({"group": g, "code": code, "kind": "trailer",
                                  "keyA_write": w_a, "access_read": r_ac, "access_write": w_ac,
                                  "keyB_read": r_b, "keyB_write": w_b})
        else:
            r, w, i, d = _DATA[code]
            res["groups"].append({"group": g, "code": code, "kind": "value" if code in _VALUE_CODES else "data",
                                  "read": r, "write": w, "increment": i, "decrement": d})
    return res


def encode_access(codes: list[str], gpb: int = 0x69) -> bytes:
    """codes = four 'C1C2C3' strings (blocks 0,1,2,trailer) -> 4 access bytes."""
    if len(codes) != 4 or any(len(c) != 3 or set(c) - {"0", "1"} for c in codes):
        raise ValueError("need four codes like '000'")
    c1 = sum(int(c[0]) << g for g, c in enumerate(codes))
    c2 = sum(int(c[1]) << g for g, c in enumerate(codes))
    c3 = sum(int(c[2]) << g for g, c in enumerate(codes))
    b6 = ((~c2 & 0xF) << 4) | (~c1 & 0xF)
    b7 = (c1 << 4) | (~c3 & 0xF)
    b8 = (c3 << 4) | c2
    return bytes([b6, b7, b8, gpb])


def decode_value(block: bytes) -> dict:
    if len(block) != 16:
        raise ValueError("block must be 16 bytes")
    v1, v2, v3 = (struct.unpack("<i", block[i:i + 4])[0] for i in (0, 4, 8))
    a = block[12:16]
    valid = v1 == v3 and v2 == ~v1 and a[0] == a[2] and a[1] == a[3] == (~a[0] & 0xFF)
    out = {"valid": valid}
    if valid:
        out.update(value=v1, addr=a[0])
    return out


def encode_value(value: int, addr: int = 0) -> bytes:
    if not -(2 ** 31) <= value < 2 ** 31 or not 0 <= addr <= 255:
        raise ValueError("value must be int32, addr 0-255")
    v = struct.pack("<i", value)
    nv = struct.pack("<i", ~value)
    return v + nv + v + bytes([addr, ~addr & 0xFF, addr, ~addr & 0xFF])


_CARD_NAMES = {0x0001: "MIFARE Classic 1K", 0x0002: "MIFARE Classic 4K", 0x0003: "MIFARE Ultralight",
               0x0026: "MIFARE Mini", 0x003A: "MIFARE Ultralight C", 0xF004: "Topaz/Jewel",
               0xF011: "FeliCa 212K", 0xF012: "FeliCa 424K"}


def card_type(atr: bytes) -> str:
    """Card name from a PC/SC contactless ATR (3B 8F 80 01 80 4F 0C A0 00 00 03 06 SS NN NN ...)."""
    if len(atr) >= 15 and atr[4:5] == b"\x80" and atr[5] == 0x4F and atr[12] <= 0x0F:
        return _CARD_NAMES.get((atr[13] << 8) | atr[14], "Unknown contactless card")
    return "Unknown card"


FACTORY_TRAILER = bytes.fromhex("FFFFFFFFFFFF" "FF078069" "FFFFFFFFFFFF")
