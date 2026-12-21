import pytest
from acr122u import cards, dumps, service
from acr122u.reader import ACR122U
from tests.test_reader import FakeCard

TR = "FFFFFFFFFFFF" + "FF078069" + "FFFFFFFFFFFF"


def src_dump():
    secs = []
    for s in range(16):
        blocks = [("AA" if s else "E66D12FB62080400") .ljust(32, "0")] if s == 0 else []
        blocks = (["E66D12FB62" + "0" * 22] if s == 0 else ["%02X" % s * 16]) + ["11" * 16, "22" * 16, TR]
        secs.append({"sector": s, "keyA": "FFFFFFFFFFFF", "keyB": "FFFFFFFFFFFF", "blocks": blocks})
    secs[3]["blocks"][1] = None  # locked when it was read
    return {"uid": "E66D12FB", "sectors": secs}


def test_writable_excludes_block0_trailers_and_missing():
    w = service.writable_blocks(src_dump())
    assert 0 not in w and 3 not in w and 13 not in w and 1 in w and 4 in w


def test_selection_validation():
    with pytest.raises(ValueError):
        service._selected(src_dump(), [0])
    with pytest.raises(ValueError):
        service._selected(src_dump(), [7])
    assert service._selected(src_dump(), [5, 4, 4]) == [4, 5]


def test_check_then_write_only_selected():
    card = FakeCard()
    r = ACR122U(card)
    d = src_dump()
    chk = service.check_target(r, d, ["FFFFFFFFFFFF"], [4, 5])
    assert [b["status"] for b in chk["blocks"]] == ["change", "change"]
    res = service.write_dump(r, d, [], [4])
    assert res == [{"block": 4, "ok": True, "error": None}]
    assert card.mem[4] == bytes.fromhex("01" * 16) and card.mem[5] == bytes(16)
    chk2 = service.check_target(r, d, [], [4])
    assert chk2["blocks"][0]["status"] == "same"


def test_import_infers_uid():
    text = "+Sector: 0\nE66D12FB620804000556 8A1D0A49E690".replace(" ", "") + "\n" + "\n".join(["00" * 16] * 2 + [TR])
    assert dumps.from_mct(text)["uid"] == "E66D12FB"


def test_rename(tmp_path, monkeypatch):
    monkeypatch.setattr(cards, "DIR", tmp_path)
    cards.save("Old", src_dump())
    r = cards.rename("Old", "New name")
    assert r["id"] == "New-name" and [c["id"] for c in cards.list_cards()] == ["New-name"]
    cards.save("Other", src_dump())
    with pytest.raises(ValueError):
        cards.rename("Other", "New name")


def test_verify_detects_written_and_differing_cards():
    card = FakeCard()
    r = ACR122U(card)
    d = src_dump()
    v = service.verify_card(r, d, ["FFFFFFFFFFFF"])
    assert v["sameUid"] is True and v["matches"] is False and 4 in v["differ"]
    service.write_dump(r, d, [])          # make the fake card a full copy
    v2 = service.verify_card(r, d, [])
    assert v2["matches"] is True and v2["differ"] == [] and v2["compared"] == len(service.writable_blocks(d))


def test_block0_is_opt_in_and_written_last():
    card = FakeCard()
    r = ACR122U(card)
    d = src_dump()
    assert 0 not in service._selected(d, None)
    assert service._selected(d, None, block0=True)[0] == 0
    res = service.write_dump(r, d, [], [4], block0=True)   # explicit list: block 0 not in it => untouched
    assert [x["block"] for x in res] == [4]
    res = service.write_dump(r, d, [], [0, 4], block0=True)
    assert [x["block"] for x in res] == [4, 0] and all(x["ok"] for x in res)
    assert card.mem[0].hex().upper().startswith("E66D12FB62")


def test_block0_refused_when_bcc_invalid():
    d = src_dump()
    d["sectors"][0]["blocks"][0] = "E66D12FB00" + "0" * 22
    with pytest.raises(ValueError, match="BCC"):
        service._selected(d, None, block0=True)


def test_bin_roundtrip_and_format():
    d = src_dump()
    d["sectors"][3]["blocks"][1] = "00" * 16
    raw, missing = dumps.to_bin(d)
    assert len(raw) == 1024 and missing == 0
    back = dumps.from_bin(raw)
    assert back["uid"] == "E66D12FB" and len(back["sectors"]) == 16
    with pytest.raises(ValueError):
        dumps.from_bin(b"\x00" * 100)

    card = FakeCard()
    card.mem[4] = bytes([7]) * 16
    r = ACR122U(card)
    assert service.format_check(r, ["FFFFFFFFFFFF"])["sectors"][1]["ready"]
    res = service.format_card(r, ["FFFFFFFFFFFF"])
    assert all(x["ok"] for x in res)
    assert card.mem[4] == bytes(16) and card.mem[7].hex().upper() == "FFFFFFFFFFFFFF078069FFFFFFFFFFFF"
    assert card.mem[0] == bytes(16)  # block 0 untouched (it was zeros in the fake)


def test_malformed_dumps_and_blocks_are_rejected():
    from acr122u.reader import check_block
    for bad in (-1, 256, 9999, True, "4"):
        with pytest.raises(ValueError):
            check_block(bad)
    d = src_dump()
    d["sectors"][1]["sector"] = 9999
    with pytest.raises(ValueError, match="out of range"):
        service.writable_blocks(d)
    d = src_dump()
    d["sectors"][2]["sector"] = 1
    with pytest.raises(ValueError, match="twice"):
        service.writable_blocks(d)
    d = src_dump()
    d["sectors"][1]["blocks"] = d["sectors"][1]["blocks"][:3]
    with pytest.raises(ValueError, match="must have"):
        service._source_maps(d)
    with pytest.raises(ValueError):
        ACR122U(FakeCard()).read_block(300)
