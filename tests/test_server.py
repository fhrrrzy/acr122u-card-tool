import json
import threading
import urllib.request
from http.server import ThreadingHTTPServer

import pytest

from acr122u import server


@pytest.fixture
def srv():
    port = 18722
    s = ThreadingHTTPServer(("127.0.0.1", port), server.make_handler("tok", port))
    threading.Thread(target=s.serve_forever, daemon=True).start()
    yield port
    s.shutdown()


def post(port, path, body, token="tok", host=None):
    req = urllib.request.Request(f"http://127.0.0.1:{port}{path}", json.dumps(body).encode(),
                                 {"X-Token": token, "Content-Type": "application/json"})
    if host:
        req.add_header("Host", host)
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        return e.code, json.load(e)


def test_token_required(srv):
    assert post(srv, "/api/bcc", {"uid": "E66D12FB"}, token="x")[0] == 403


def test_host_checked(srv):
    assert post(srv, "/api/bcc", {"uid": "E66D12FB"}, host="evil.example")[0] == 403


def test_bcc_and_errors(srv):
    assert post(srv, "/api/bcc", {"uid": "E66D12FB"}) == (200, {"bcc": "62"})
    assert post(srv, "/api/bcc", {"uid": "zz"})[0] == 400
    assert post(srv, "/api/nope", {})[0] == 404


def test_write_guards_without_hardware(srv):
    assert post(srv, "/api/write", {"block": 0, "data": "00" * 16, "confirm": True})[0] == 400
    assert post(srv, "/api/write", {"block": 3, "data": "00" * 16, "confirm": True})[0] == 400
    code, res = post(srv, "/api/write", {"block": 4, "data": "00" * 16})
    assert code == 200 and res["dryRun"] is True
    bad = "FFFFFFFFFFFF" + "00000000" + "FFFFFFFFFFFF"
    assert post(srv, "/api/write", {"block": 3, "data": bad, "allowTrailer": True, "confirm": True})[0] == 400


def test_card_lock_excludes_second_holder():
    a, b = server.CardLock(), server.CardLock()  # separate instances == separate processes
    assert a.acquire(blocking=False)
    assert not b.acquire(blocking=False)
    a.release()
    assert b.acquire(blocking=False)
    b.release()
