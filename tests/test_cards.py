import pytest
from acr122u import cards

DUMP = {"uid": "E66D12FB", "sectors": [{"sector": 0, "keyA": None, "keyB": None,
                                          "blocks": ["00" * 16, None, "11" * 16, "FF" * 16]}]}


@pytest.fixture(autouse=True)
def tmp_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(cards, "DIR", tmp_path / "cards")


def test_save_list_get_delete():
    s = cards.save("My Door Card!", DUMP)
    assert s["id"] == "My-Door-Card" and s["readable"] == 3 and s["total"] == 4 and s["sectorsRead"] == 1
    assert [c["id"] for c in cards.list_cards()] == ["My-Door-Card"]
    assert cards.get("My-Door-Card")["dump"]["uid"] == "E66D12FB"
    cards.delete("My-Door-Card")
    assert cards.list_cards() == []


def test_no_silent_overwrite_and_validation():
    cards.save("a", DUMP)
    with pytest.raises(ValueError):
        cards.save("a", DUMP)
    cards.save("a", DUMP, overwrite=True)
    with pytest.raises(ValueError):
        cards.save("   ", DUMP)
    with pytest.raises(ValueError):
        cards.save("x", {"sectors": []})


def test_path_traversal_rejected():
    for bad in ("../etc/passwd", "a/b", ".."):
        with pytest.raises((ValueError, FileNotFoundError)):
            cards.get(bad)
