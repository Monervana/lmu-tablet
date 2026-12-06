"""Csak-olvashato nezoi szerver a tavoli nezoknek (pl. Discordon a barat).

- csak a gepen belul figyel (127.0.0.1:8398); kivulrol a Cloudflare alagut eri el
- minden cim egy titkos token moge kerul: /v/<token>/ ; token nelkul 404
- nincs gombnyomas, nincs POST: a Gombok ful nezoi modban nem is latszik
- az adatok lekerdezessel jonnek (/api/snap), mert a Cloudflare ingyenes
  gyors alagutja nem tovabbitja az SSE adatfolyamot
"""
import json
import os
import secrets
import shutil
import subprocess
import threading
import time
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
VIEW_PORT = 8398
TYPES = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
         ".js": "application/javascript; charset=utf-8"}


class Viewer:
    def __init__(self, tel, web_dir):
        self.tel = tel
        self.web_dir = web_dir
        self.token = secrets.token_urlsafe(9)
        self.seen = {}            # nezo (IP) -> utolso lekerdezes ideje
        self.server = None

    def new_token(self):
        """Uj titkos link: a regi link nezoi kiesnek."""
        self.token = secrets.token_urlsafe(9)
        self.seen.clear()

    def viewers(self):
        now = time.time()
        return sum(1 for t in list(self.seen.values()) if now - t < 6)

    def start(self):
        v = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, *args):
                pass

            def send(self, body, ctype, code=200):
                self.send_response(code)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Cache-Control", "no-store")
                self.send_header("X-Robots-Tag", "noindex")
                self.end_headers()
                self.wfile.write(body)

            def do_GET(self):
                path = self.path.split("?")[0]
                prefix = f"/v/{v.token}/"
                if path == f"/v/{v.token}":
                    self.send_response(302)
                    self.send_header("Location", prefix)
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                if not path.startswith(prefix):
                    return self.send(b"Nincs ilyen oldal.", "text/plain; charset=utf-8", 404)
                rest = path[len(prefix):]
                if rest == "api/snap":
                    try:
                        since = int(self.path.split("since=")[1].split("&")[0]) if "since=" in self.path else 0
                    except ValueError:
                        since = 0
                    who = self.headers.get("CF-Connecting-IP") or self.client_address[0]
                    v.seen[who] = time.time()
                    seq, msgs = v.tel.snapshot(since)
                    body = ('{"seq":%d,"msgs":[%s]}' % (seq, ",".join(msgs))).encode("utf-8")
                    return self.send(body, "application/json; charset=utf-8")
                if rest in ("api/traces", "api/trace"):       # az elo session korgorbei (csak olvasas)
                    anal = v.tel.track.anal if v.tel.track.key else None
                    if rest == "api/traces":
                        body = json.dumps({"traces": anal.trace_list() if anal else []}).encode("utf-8")
                        return self.send(body, "application/json; charset=utf-8")
                    try:
                        tid = int(self.path.split("id=")[1].split("&")[0]) if "id=" in self.path else 0
                    except ValueError:
                        tid = 0
                    js = anal.trace_json(tid) if anal else None
                    if js is None:
                        return self.send(b"Nincs ilyen kor.", "text/plain; charset=utf-8", 404)
                    return self.send(js.encode("utf-8"), "application/json; charset=utf-8")
                name = rest or "index.html"
                if name.startswith("api/"):
                    return self.send(b"Nincs ilyen oldal.", "text/plain; charset=utf-8", 404)
                full = os.path.normpath(os.path.join(v.web_dir, name))
                ext = os.path.splitext(full)[1]
                if not full.startswith(v.web_dir) or ext not in TYPES or not os.path.isfile(full):
                    return self.send(b"Nincs ilyen oldal.", "text/plain; charset=utf-8", 404)
                with open(full, "rb") as f:
                    self.send(f.read(), TYPES[ext])

        self.server = ThreadingHTTPServer(("127.0.0.1", VIEW_PORT), Handler)
        self.server.daemon_threads = True
        threading.Thread(target=self.server.serve_forever, daemon=True).start()


class Tunnel:
    """Cloudflare gyors alagut (ingyenes, fiok nelkul): nyilvanos https link."""

    URL_RE = re.compile(r"https://[a-z0-9-]+\.trycloudflare\.com")

    def __init__(self, log):
        self.log = log
        self.proc = None
        self.url = None
        self.state = "off"        # off / starting / on / error
        self.error = None

    @staticmethod
    def find_exe():
        local = os.path.join(HERE, "cloudflared.exe")
        if os.path.isfile(local):
            return local
        return shutil.which("cloudflared")

    def start(self):
        if self.proc and self.proc.poll() is None:
            return True
        exe = self.find_exe()
        if not exe:
            self.state, self.error = "error", "Nem található a cloudflared.exe a tablet\\ mappában."
            self.log(self.error)
            return False
        self.url, self.error, self.state = None, None, "starting"
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        try:
            self.proc = subprocess.Popen(
                [exe, "tunnel", "--no-autoupdate", "--url", f"http://127.0.0.1:{VIEW_PORT}"],
                stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, stdin=subprocess.DEVNULL,
                creationflags=flags, text=True, encoding="utf-8", errors="replace")
        except OSError as e:
            self.state, self.error = "error", f"A cloudflared nem indult: {e}"
            self.log(self.error)
            return False
        threading.Thread(target=self._read, args=(self.proc,), daemon=True).start()
        self.log("Megosztás: alagút indul…")
        return True

    def _read(self, proc):
        for line in proc.stderr:
            m = self.URL_RE.search(line)
            if m and not self.url and "api.trycloudflare.com" not in m.group(0):
                self.url = m.group(0)
            if "Registered tunnel connection" in line and self.url:
                self.state = "on"
                self.log("Megosztás: az alagút él.")
            elif "failed to request quick Tunnel" in line or "ERR" in line and not self.url:
                self.error = line.strip()[-160:]
        if self.proc is proc:
            if self.state != "off":
                self.state = "error"
                self.error = self.error or "Az alagút leállt."
                self.log("Megosztás: " + self.error)
            self.url = None

    def stop(self):
        p, self.proc = self.proc, None
        self.state, self.url, self.error = "off", None, None
        if p and p.poll() is None:
            p.terminate()
            try:
                p.wait(5)
            except subprocess.TimeoutExpired:
                p.kill()
            self.log("Megosztás leállítva.")
