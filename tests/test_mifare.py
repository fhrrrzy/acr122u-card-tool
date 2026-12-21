import pytest
from acr122u import mifare, dumps, keyfiles


def test_default_access_bits():
    d = mifare.decode_access(bytes.fromhex("FF078069"))
    assert d["valid"]
    assert [g["code"] for g in d["groups"]] == ["000", "000", "000", "001"]
    assert d["groups"][3]["keyB_read"] == "A"


def test_encode_roundtrip_and_invalid():
    ac = mifare.encode_access(["000", "000", "000", "001"])
    assert ac.hex().upper() == "FF078069"
    assert not mifare.decode_access(bytes.fromhex("00000000"))["valid"]
    codes = ["110", "001", "100", "011"]
    d = mifare.decode_access(mifare.encode_access(codes))
    assert [g["code"] for g in d["groups"]] == codes


def test_value_block():
    blk = mifare.encode_value(-5, 7)
    assert mifare.decode_value(blk) == {"valid": True, "value": -5, "addr": 7}
    assert not mifare.decode_value(bytes(16))["valid"]


def test_bcc_matches_real_card():
    assert mifare.bcc(bytes.fromhex("E66D12FB")) == 0x62  # block 0 byte 4 on the test card


def test_keyfile_parse():
    assert keyfiles.parse_keys("# c\nffffffffffff # x\n\nA0A1A2A3A4A5\nFFFFFFFFFFFF") == ["FFFFFFFFFFFF", "A0A1A2A3A4A5"]
    with pytest.raises(ValueError):
        keyfiles.parse_keys("nothex")
    assert not keyfiles.valid_name("../x.keys")


def test_mct_roundtrip_and_diff():
    sec = {"sector": 0, "keyA": None, "keyB": None,
           "blocks": ["00" * 16, None, "11" * 16, "FFFFFFFFFFFF" + "FF078069" + "FFFFFFFFFFFF"]}
    d = {"uid": None, "sectors": [sec]}
    back = dumps.from_mct(dumps.to_mct(d))
    assert back["sectors"][0]["blocks"] == sec["blocks"]
    assert back["sectors"][0]["keyA"] == "FFFFFFFFFFFF"
    e = {"uid": None, "sectors": [{**sec, "blocks": ["01" + "00" * 15] + sec["blocks"][1:]}]}
    assert [x["block"] for x in dumps.diff(d, e)] == [0]
    with pytest.raises(ValueError):
        dumps.from_mct("garbage")


def test_card_type_from_real_atr():
    atr = bytes.fromhex("3B8F8001804F0CA0000003060300010000000 06A".replace(" ", ""))
    assert mifare.card_type(atr) == "MIFARE Classic 1K"
    assert mifare.card_type(b"\x3b\x00") == "Unknown card"


def test_keyfile_no_silent_overwrite(tmp_path, monkeypatch):
    monkeypatch.setattr(keyfiles, "USER_DIR", tmp_path)
    keyfiles.save_user_file("a.keys", "FFFFFFFFFFFF")
    with pytest.raises(ValueError):
        keyfiles.save_user_file("a.keys", "000000000000")
    keyfiles.save_user_file("a.keys", "000000000000", overwrite=True)
    assert keyfiles.parse_keys((tmp_path / "a.keys").read_text()) == ["000000000000"]
