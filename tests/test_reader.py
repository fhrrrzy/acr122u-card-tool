import pytest
from acr122u.reader import ACR122U, CardError, is_trailer, sector_of, blocks_in_sector


class FakeCard:
    """Minimal ACR122U/MIFARE 1K emulation: one key (FFFFFFFFFFFF) for all sectors."""

    def __init__(self):
        self.mem = {b: bytes(16) for b in range(64)}
        self.key = None
        self.authed = None
        self.log = []

    def __call__(self, apdu):
        self.log.append(apdu)
        ins = apdu[1]
        if apdu[:5] == [0xFF, 0xCA, 0, 0, 0]:
            return [0xE6, 0x6D, 0x12, 0xFB], 0x90, 0
        if ins == 0x82:
            self.key = bytes(apdu[5:11]); return [], 0x90, 0
        if ins == 0x86:
            ok = self.key == bytes.fromhex("FFFFFFFFFFFF")
            self.authed = sector_of(apdu[7]) if ok else None
            return ([], 0x90, 0) if ok else ([], 0x63, 0)
        if ins in (0xB0, 0xD6):
            blk = apdu[3]
            if self.authed != sector_of(blk):
                return [], 0x63, 0
            if ins == 0xB0:
                return list(self.mem[blk]), 0x90, 0
            self.mem[blk] = bytes(apdu[5:21]); return [], 0x90, 0
        return [], 0x6A, 0x81


def test_uid():
    assert ACR122U(FakeCard()).uid() == bytes.fromhex("E66D12FB")


def test_read_requires_auth():
    r = ACR122U(FakeCard())
    with pytest.raises(CardError):
        r.read_block(4)


def test_write_then_read_back():
    r = ACR122U(FakeCard())
    r.authenticate(4, bytes.fromhex("FFFFFFFFFFFF"))
    data = bytes(range(16))
    r.write_block(4, data)
    assert r.read_block(4) == data


def test_find_key_default_and_wrong():
    r = ACR122U(FakeCard())
    assert r.find_key(4)[0] == bytes.fromhex("FFFFFFFFFFFF")
    assert r.find_key(4, ["112233445566"]) is None


def test_bad_lengths():
    r = ACR122U(FakeCard())
    with pytest.raises(ValueError):
        r.write_block(4, b"short")
    with pytest.raises(ValueError):
        r.load_key(b"123")


def test_layout_helpers():
    assert is_trailer(3) and is_trailer(63) and not is_trailer(4)
    assert list(blocks_in_sector(1)) == [4, 5, 6, 7]
    assert sector_of(63) == 15


def test_transmit_errors_become_card_errors():
    from acr122u import reader as rd
    if not rd._TX_ERRORS:
        pytest.skip("pyscard not installed")
    resets = []

    def tx(_):
        raise rd._TX_ERRORS[0]("Card was reset")

    r = ACR122U(tx, lambda: resets.append(1))
    with pytest.raises(CardError):
        r.uid()
    assert resets == [1, 1]  # reset after each of the two failed attempts


def test_retry_once_after_card_reset():
    from acr122u import reader as rd
    if not rd._TX_ERRORS:
        pytest.skip("pyscard not installed")
    calls, resets = [], []

    def tx(a):
        calls.append(1)
        if len(calls) == 1:
            raise rd._TX_ERRORS[0]("Card was reset")
        return [0xE6, 0x6D, 0x12, 0xFB], 0x90, 0

    r = ACR122U(tx, lambda: resets.append(1))
    assert r.uid() == bytes.fromhex("E66D12FB") and len(calls) == 2 and resets == [1]
