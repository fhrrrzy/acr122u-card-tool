"""Thin wrapper over the ACR122U PC/SC pseudo-APDUs (MIFARE Classic 1K/4K)."""
from __future__ import annotations

from typing import Callable, Iterable

KEY_A, KEY_B = 0x60, 0x61

DEFAULT_KEYS = [
    "FFFFFFFFFFFF",  # factory default
    "A0A1A2A3A4A5",  # MAD
    "D3F7D3F7D3F7",  # NFC forum
    "000000000000",
    "B0B1B2B3B4B5",
    "4D3A99C351DD",
    "1A982C7E459A",
    "AABBCCDDEEFF",
]

try:  # pyscard may be absent (tests use a fake transmit)
    from smartcard.Exceptions import CardConnectionException, NoCardException
    _TX_ERRORS: tuple = (CardConnectionException, NoCardException)
except ImportError:  # pragma: no cover
    _TX_ERRORS = ()

Transmit = Callable[[list[int]], tuple[list[int], int, int]]


class CardError(Exception):
    pass


def check_block(block: int) -> int:
    """MIFARE Classic has blocks 0..255 (4K). Anything else is a bug or hostile input."""
    if not isinstance(block, int) or isinstance(block, bool) or not 0 <= block <= 255:
        raise ValueError(f"block number out of range (0-255): {block!r}")
    return block


def sector_of(block: int) -> int:
    return block // 4 if block < 128 else 32 + (block - 128) // 16


def is_trailer(block: int) -> bool:
    return (block % 4 == 3) if block < 128 else (block % 16 == 15)


def blocks_in_sector(sector: int) -> range:
    if sector < 32:
        return range(sector * 4, sector * 4 + 4)
    start = 128 + (sector - 32) * 16
    return range(start, start + 16)


class ACR122U:
    """`transmit` is injectable so the logic can be tested without hardware."""

    def __init__(self, transmit: Transmit, reset: Callable[[], None] | None = None):
        self._tx = transmit
        raw_reset = reset or (lambda: None)

        def _reset() -> None:
            self._loaded = None  # a reset clears the reader's key slot cache on our side
            try:
                raw_reset()
            except _TX_ERRORS:
                pass  # card momentarily gone; the next command reports it
        self._reset = _reset
        self.atr: bytes | None = None
        self._loaded: bytes | None = None

    @classmethod
    def connect(cls, reader_index: int = 0) -> "ACR122U":
        from smartcard.System import readers
        from smartcard.Exceptions import NoCardException, CardConnectionException

        rs = readers()
        if not rs:
            raise CardError("no PC/SC reader found (is pcscd running?)")
        conn = rs[reader_index].createConnection()
        try:
            conn.connect()
        except (NoCardException, CardConnectionException) as e:
            try:
                conn.release()
            except Exception:  # noqa: BLE001
                pass
            raise CardError(f"no card on reader: {e}") from e
        r = cls(conn.transmit, conn.reconnect)
        r._conn = conn
        r.atr = bytes(conn.getATR())
        return r

    def close(self) -> None:
        """Release the PC/SC handle AND its context. pcscd allows only ~200 contexts in total,
        so a poller that forgets this locks every PC/SC client out after a few minutes."""
        conn = getattr(self, "_conn", None)
        if conn is None:
            return
        self._conn = None
        for fn in ("disconnect", "release"):
            try:
                getattr(conn, fn, lambda: None)()
            except Exception:  # noqa: BLE001 - best effort cleanup
                pass

    def __enter__(self) -> "ACR122U":
        return self

    def __exit__(self, *exc) -> None:
        self.close()

    def _apdu(self, apdu: Iterable[int], what: str) -> list[int]:
        apdu = list(apdu)
        for attempt in (1, 2):
            try:
                data, sw1, sw2 = self._tx(apdu)
                break
            except _TX_ERRORS as e:
                # A failed authentication halts the tag; PC/SC reports "Card was reset" on the
                # next command. Reconnect and retry once; a second failure is a real error.
                self._reset()
                if attempt == 2:
                    raise CardError(f"{what}: {e}") from e
        if (sw1, sw2) != (0x90, 0x00):
            raise CardError(f"{what} failed: SW={sw1:02X}{sw2:02X}")
        return list(data)

    def uid(self) -> bytes:
        return bytes(self._apdu([0xFF, 0xCA, 0x00, 0x00, 0x00], "get UID"))

    def load_key(self, key: bytes, slot: int = 0) -> None:
        if len(key) != 6:
            raise ValueError("key must be 6 bytes")
        self._apdu([0xFF, 0x82, 0x00, slot, 0x06, *key], "load key")

    def authenticate(self, block: int, key: bytes, key_type: int = KEY_A) -> None:
        check_block(block)
        if self._loaded != key:
            self.load_key(key)
            self._loaded = key
        self._apdu([0xFF, 0x86, 0x00, 0x00, 0x05, 0x01, 0x00, block, key_type, 0x00],
                   f"authenticate block {block}")

    def read_block(self, block: int) -> bytes:
        check_block(block)
        return bytes(self._apdu([0xFF, 0xB0, 0x00, block, 0x10], f"read block {block}"))

    def write_block(self, block: int, data: bytes) -> None:
        check_block(block)
        if len(data) != 16:
            raise ValueError("block data must be exactly 16 bytes")
        self._apdu([0xFF, 0xD6, 0x00, block, 0x10, *data], f"write block {block}")

    def buzzer(self, enabled: bool) -> None:
        """Enable/disable the beep on card detection."""
        self._apdu([0xFF, 0x00, 0x52, 0xFF if enabled else 0x00, 0x00], "set buzzer")

    def find_key(self, block: int, candidates: Iterable[str] = DEFAULT_KEYS):
        """Try candidate keys (A then B). Returns (key_bytes, key_type) or None."""
        for hexkey in candidates:
            key = bytes.fromhex(hexkey)
            for kt in (KEY_A, KEY_B):
                try:
                    self.authenticate(block, key, kt)
                    return key, kt
                except CardError:
                    self._reset()  # a failed auth halts the tag; re-select it
                    continue
        return None
