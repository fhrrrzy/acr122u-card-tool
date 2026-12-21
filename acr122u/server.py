"""Local web server: JSON API for the ACR122U tool + static frontend (web/dist).

Security: binds to 127.0.0.1, rejects foreign Host headers (DNS rebinding), and every
POST needs the per-run token that is only embedded in the page we serve.
"""
from __future__ import annotations

import argparse
import fcntl
import json
import os
import tempfile
import time
import mimetypes
import secrets
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from . import cards, dumps, keyfiles, mifare, service
from .reader import ACR122U, CardError, KEY_A, KEY_B, check_block, is_trailer, sector_of

DIST = Path(__file__).resolve().parent.parent / "web" / "dist"
class CardLock:
    """One PC/SC conversation at a time, across threads AND across server processes
    (two servers resetting the same card break each other's reads)."""

    def __init__(self):
        self._t = threading.Lock()
        self._path = os.path.join(tempfile.gettempdir(), f"acr122u-tool-{os.getuid()}.lock")
        self._fd = None

    def acquire(self, blocking: bool = True) -> bool:
        if not self._t.acquire(blocking):
            return False
        fd = os.open(self._path, os.O_CREAT | os.O_RDWR, 0o600)
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | (0 if blocking else fcntl.LOCK_NB))
        except BlockingIOError:
            os.close(fd)
            self._t.release()
            return False
        self._fd = fd
        return True

    def release(self) -> None:
        fd, self._fd = self._fd, None
        if fd is not None:
            fcntl.flock(fd, fcntl.LOCK_UN)
            os.close(fd)
        self._t.release()

    def __enter__(self):
        self.acquire()
        return self

    def __exit__(self, *a):
        self.release()


LOCK = CardLock()


def _hex(s: str, n: int | None = None) -> bytes:
    b = bytes.fromhex(s.replace(" ", ""))
    if n is not None and len(b) != n:
        raise ValueError(f"expected {n} bytes")
    return b


def api_status(_body):
    from smartcard.System import readers
    rs = [str(x) for x in readers()]
    card = None
    if rs:
        try:
            with ACR122U.connect() as r:
                uid = r.uid()
                card = {"uid": uid.hex().upper(), "atr": r.atr.hex().upper(),
                    "bcc": f"{mifare.bcc(uid):02X}" if len(uid) == 4 else None,
                        "type": mifare.card_type(r.atr), "uidLength": len(uid)}
        except CardError:
            card = None
    return {"readers": rs, "card": card}


PROGRESS = {"text": None}  # shown in the status bar while a long operation runs


def _progress(text):
    PROGRESS["text"] = text


def api_dump(body):
    keys = keyfiles.load_keys(body.get("keyfiles") or ["std.keys"])
    keys = list(dict.fromkeys([k.upper() for k in body.get("keys", [])] + keys))
    try:
        with ACR122U.connect() as r:
            d = service.dump_card(r, keys, int(body.get("sectors", 16)), bool(body.get("thorough")), _progress)
            d.update(atr=r.atr.hex().upper(), type=mifare.card_type(r.atr), readAt=int(time.time()))
            return d
    finally:
        PROGRESS["text"] = None


def api_read(body):
    blk = check_block(int(body["block"]))
    with ACR122U.connect() as r:
        r.authenticate(blk, _hex(body.get("key", "FFFFFFFFFFFF"), 6), KEY_B if body.get("keyType") == "B" else KEY_A)
        return {"block": blk, "data": r.read_block(blk).hex().upper()}


def api_write(body):
    blk, data = check_block(int(body["block"])), _hex(body["data"], 16)
    if blk == 0:
        raise ValueError("block 0 (manufacturer block) is never written")
    if is_trailer(blk) and not body.get("allowTrailer"):
        raise ValueError("sector trailer: keys + access bits. Enable 'allow trailer' if you are sure.")
    if is_trailer(blk):
        d = mifare.decode_access(data[6:10])
        if not d["valid"]:
            raise ValueError("refusing: these access bits are invalid and would brick the sector")
    if not body.get("confirm"):
        return {"dryRun": True, "block": blk, "sector": sector_of(blk), "data": data.hex().upper()}
    with ACR122U.connect() as r:
        r.authenticate(blk, _hex(body.get("key", "FFFFFFFFFFFF"), 6), KEY_B if body.get("keyType") == "B" else KEY_A)
        r.write_block(blk, data)
        return {"dryRun": False, "block": blk, "verify": r.read_block(blk).hex().upper()}


def api_write_check(body):
    keys = keyfiles.load_keys(body.get("keyfiles") or ["std.keys"])
    with ACR122U.connect() as r:
        return service.check_target(r, body["dump"], keys, body.get("blocks"), bool(body.get("block0")))


def api_verify(body):
    dumps.validate_dump(body["dump"])
    keys = keyfiles.load_keys(body.get("keyfiles") or ["std.keys"])
    with ACR122U.connect() as r:
        res = service.verify_card(r, body["dump"], keys)
        res["type"] = mifare.card_type(r.atr)
        return res


def api_write_dump(body):
    dump = body["dump"]
    blocks = body.get("blocks")
    if not body.get("confirm"):
        return {"dryRun": True, "blocks": service._selected(dump, blocks, bool(body.get("block0")))}
    keys = keyfiles.load_keys(body.get("keyfiles") or ["std.keys"])
    with ACR122U.connect() as r:
        uid = r.uid().hex().upper()
        expect = (body.get("expectUid") or "").upper()
        if expect and uid != expect:
            raise ValueError(f"The card on the reader changed (checked {expect}, now {uid}). "
                             "Check the target again before writing.")
        return {"dryRun": False, "uid": uid, "results": service.write_dump(r, dump, keys, blocks, bool(body.get("block0")))}


def api_format_check(body):
    keys = keyfiles.load_keys(body.get("keyfiles") or ["std.keys"])
    with ACR122U.connect() as r:
        return service.format_check(r, keys)


def api_format(body):
    if not body.get("confirm"):
        raise ValueError("formatting needs confirm: true")
    keys = keyfiles.load_keys(body.get("keyfiles") or ["std.keys"])
    with ACR122U.connect() as r:
        uid = r.uid().hex().upper()
        expect = (body.get("expectUid") or "").upper()
        if not expect or uid != expect:
            raise ValueError(f"The card on the reader changed (checked {expect or 'none'}, now {uid}). Check it again first.")
        return {"uid": uid, "results": service.format_card(r, keys)}


def api_parse_bin(body):
    return dumps.from_bin(bytes.fromhex(body["hex"]))


def api_export_bin(body):
    raw, missing = dumps.to_bin(body["dump"])
    return {"hex": raw.hex().upper(), "missing": missing}


def api_cards_list(_b):
    return {"cards": cards.list_cards()}


def api_cards_save(body):
    return cards.save(body["name"], body["dump"], bool(body.get("overwrite")))


def api_cards_get(body):
    return cards.get(body["id"])


def api_cards_rename(body):
    return cards.rename(body["id"], body["name"])


def api_cards_delete(body):
    cards.delete(body["id"])
    return {"ok": True}


def api_keyfiles(_b):
    return {"files": keyfiles.list_files()}


def api_keyfile_get(body):
    return {"name": body["name"], "text": keyfiles.read_file(body["name"])}


def api_keyfile_save(body):
    keyfiles.save_user_file(body["name"], body["text"], bool(body.get("overwrite")))
    return {"ok": True}


def api_decode_access(body):
    return mifare.decode_access(_hex(body["hex"], 4))


def api_encode_access(body):
    return {"hex": mifare.encode_access(body["codes"], int(body.get("gpb", 0x69))).hex().upper()}


def api_decode_value(body):
    return mifare.decode_value(_hex(body["hex"], 16))


def api_encode_value(body):
    return {"hex": mifare.encode_value(int(body["value"]), int(body.get("addr", 0))).hex().upper()}


def api_bcc(body):
    return {"bcc": f"{mifare.bcc(_hex(body['uid'], 4)):02X}"}


def api_parse_dump(body):
    return dumps.from_mct(body["text"])


def api_export_dump(body):
    return {"text": dumps.to_mct(body["dump"])}


def api_diff(body):
    return {"diff": dumps.diff(body["a"], body["b"])}


def friendly(msg: str) -> str:
    """Turn PC/SC jargon into something a person can act on."""
    m = msg.lower()
    if "0x8010006a" in m or "establish context" in m:
        return ("The smart-card service (pcscd) refused the connection. It may have run out of "
                "connections: run `sudo systemctl restart pcscd`, then reload this page.")
    if "no pc/sc reader" in m:
        return "No reader found. Plug in the ACR122U (and check that pcscd is running)."
    if "no card on reader" in m or "nocard" in m or "0x8010000c" in m:
        return "No card on the reader. Place a card on it and try again."
    if "card was reset" in m or "removed" in m or "0x80100069" in m or "0x80100068" in m:
        return "The card moved or was lifted during the operation. Hold it still on the reader and try again."
    return msg


# path -> (needs_hardware, handler)
ROUTES = {
    "/api/status": (True, api_status), "/api/dump": (True, api_dump),
    "/api/read": (True, api_read), "/api/write": (True, api_write),
    "/api/write-dump": (True, api_write_dump),
    "/api/cards/list": (False, api_cards_list), "/api/cards/save": (False, api_cards_save),
    "/api/cards/get": (False, api_cards_get), "/api/cards/delete": (False, api_cards_delete),
    "/api/cards/rename": (False, api_cards_rename), "/api/write-check": (True, api_write_check),
    "/api/verify": (True, api_verify),
    "/api/format-check": (True, api_format_check), "/api/format": (True, api_format),
    "/api/parse-bin": (False, api_parse_bin), "/api/export-bin": (False, api_export_bin),
    "/api/keyfiles": (False, api_keyfiles), "/api/keyfile/get": (False, api_keyfile_get),
    "/api/keyfile/save": (False, api_keyfile_save),
    "/api/decode-access": (False, api_decode_access), "/api/encode-access": (False, api_encode_access),
    "/api/decode-value": (False, api_decode_value), "/api/encode-value": (False, api_encode_value),
    "/api/bcc": (False, api_bcc), "/api/parse-dump": (False, api_parse_dump),
    "/api/export-dump": (False, api_export_dump), "/api/diff": (False, api_diff),
}


def make_handler(token: str, port: int):
    allowed_hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}

    class H(BaseHTTPRequestHandler):
        server_version = "acr122u-web"

        def log_message(self, fmt, *a):  # quiet
            pass

        def _send(self, code, body: bytes, ctype="application/json"):
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(body)

        def _json(self, code, obj):
            self._send(code, json.dumps(obj).encode())

        def _host_ok(self) -> bool:
            if self.headers.get("Host", "") not in allowed_hosts:
                self._json(403, {"error": "bad Host header"})
                return False
            return True

        def do_GET(self):
            if not self._host_ok():
                return
            path = self.path.split("?", 1)[0]
            if path.startswith("/api/"):
                return self._json(405, {"error": "use POST"})
            rel = "index.html" if path in ("/", "") else path.lstrip("/")
            f = (DIST / rel).resolve()
            if DIST.resolve() not in f.parents and f != DIST.resolve():
                return self._json(404, {"error": "not found"})
            if not f.is_file():
                f = DIST / "index.html"  # SPA fallback
            if not f.is_file():
                return self._send(503, b"frontend not built: run `npm run build` in web/", "text/plain")
            data = f.read_bytes()
            if f.name == "index.html":
                data = data.replace(b"__TOKEN__", token.encode())
            self._send(200, data, mimetypes.guess_type(f.name)[0] or "application/octet-stream")

        def do_POST(self):
            if not self._host_ok():
                return
            path = self.path.split("?", 1)[0]
            if not secrets.compare_digest(self.headers.get("X-Token", ""), token):
                return self._json(403, {"error": "missing or bad token"})
            route = ROUTES.get(path)
            if not route:
                return self._json(404, {"error": "unknown endpoint"})
            try:
                n = int(self.headers.get("Content-Length", "0"))
                if n > 2_000_000:
                    return self._json(413, {"error": "body too large"})
                body = json.loads(self.rfile.read(n) or b"{}")
                if path == "/api/status":  # polled: never wait behind a long operation
                    if LOCK.acquire(blocking=False):
                        try:
                            res = route[1](body)
                        finally:
                            LOCK.release()
                    else:
                        res = {"busy": True, "progress": PROGRESS["text"]}
                elif route[0]:
                    with LOCK:
                        res = route[1](body)
                else:
                    res = route[1](body)
                self._json(200, res)
            except (CardError, ValueError, KeyError, FileNotFoundError, json.JSONDecodeError) as e:
                self._json(400, {"error": friendly(str(e) or e.__class__.__name__)})
            except Exception as e:  # noqa: BLE001
                self._json(500, {"error": friendly(f"{e.__class__.__name__}: {e}")})

    return H


def main():
    p = argparse.ArgumentParser(description="ACR122U web interface (localhost only)")
    p.add_argument("--port", type=int, default=8722)
    a = p.parse_args()
    token = secrets.token_urlsafe(24)
    srv = ThreadingHTTPServer(("127.0.0.1", a.port), make_handler(token, a.port))
    print(f"http://127.0.0.1:{a.port}/  (Ctrl-C to stop)")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
