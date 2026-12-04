"""SimRacing MIDI -> vJoy, modern (HTML/CSS) felulet.

Helyi webszervert indit (csak erre a gepre, 127.0.0.1), es a feluletet
az Edge alkalmazas-modjaban nyitja meg. Az ablak bezarasakor kilep.
"""
import json
import os
import queue
import shutil
import socket
import subprocess
import sys
import threading
import time
import traceback
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
LOGFILE = os.path.join(HERE, "hiba.log")

import motor  # noqa: E402
import telemetria  # noqa: E402

UI_DIR = os.path.join(HERE, "ui")
TYPES = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
         ".js": "application/javascript; charset=utf-8", ".svg": "image/svg+xml"}


class Hub:
    """Osszekoti a motort es a bongeszos feluletet."""

    def __init__(self):
        self.lock = threading.Lock()
        self.clients = []
        self.events = queue.Queue()
        self.engine = None
        self.learning = None
        self.data = motor.load_data()
        self.status = {"midi": {"ok": None, "text": "–"}, "vjoy": {"ok": None, "text": "–"},
                       "tel": {"ok": None, "text": "–"}}
        self.logs = []
        self.ever_connected = False
        self.last_seen = time.time()
        threading.Thread(target=self.pump, daemon=True).start()

    # --- kuldes a feluletnek
    def broadcast(self, obj):
        msg = json.dumps(obj, ensure_ascii=False)
        with self.lock:
            for q in self.clients:
                q.put(msg)

    def log(self, text):
        entry = {"t": "log", "time": time.strftime("%H:%M:%S"), "text": text}
        self.logs = (self.logs + [entry])[-60:]
        self.broadcast(entry)

    def set_status(self, key, ok, text):
        self.status[key] = {"ok": ok, "text": text}
        self.broadcast({"t": key, "ok": ok, "text": text})

    def initial_messages(self):
        msgs = [{"t": "midi", **self.status["midi"]}, {"t": "vjoy", **self.status["vjoy"]},
                {"t": "tel", **self.status["tel"]},
                {"t": "run", "on": self.engine is not None}]
        return [json.dumps(m, ensure_ascii=False) for m in msgs + self.logs]

    # --- motor
    def start(self):
        self.engine = motor.Engine(self.data, self.events)
        self.engine.start()
        self.broadcast({"t": "run", "on": True})

    def stop(self):
        if self.engine:
            self.engine.stop()
            self.engine.join(timeout=2)
            self.engine = None
        self.set_status("midi", None, "leállítva")
        self.set_status("vjoy", None, "leállítva")
        self.broadcast({"t": "run", "on": False})

    def pump(self):
        while True:
            e = self.events.get()
            kind = e[0]
            try:
                if kind == "nyers":
                    if self.learning:
                        self.handle_learn(*e[1:])
                elif kind == "tekero":
                    self.broadcast({"t": "knob", "i": e[1], "n": e[2]})
                elif kind == "tekero_kuldve":
                    self.broadcast({"t": "knobsent", "i": e[1], "up": e[2]})
                elif kind == "pad":
                    self.broadcast({"t": "pad", "i": e[1], "down": e[2]})
                elif kind == "midi":
                    self.set_status("midi", e[1], e[2])
                    if not e[1]:
                        self.log(f"MIDI hiba: {e[2]}")
                elif kind == "vjoy":
                    ok, text, n = e[1], e[2], e[3]
                    self.set_status("vjoy", ok, text if ok else "PRÓBA MÓD")
                    if not ok:
                        self.log(f"vJoy: {text} – próba mód, gombnyomás nincs.")
                    top = max([int(d["gomb_fel"]) for d in self.data["tekerok"]] +
                              [int(d["gomb_le"]) for d in self.data["tekerok"]] +
                              [int(d["gomb"]) for d in self.data["padek"]] + [0])
                    if ok and top > n:
                        self.log(f"FIGYELEM: a kiosztás {top} gombot használ, a vJoy-on csak {n} van.")
                elif kind == "hiba":
                    self.log(f"Hiba: {e[1]}")
                elif kind == "leallt":
                    if self.engine is not None and not self.engine.is_alive():
                        self.engine = None
                        self.broadcast({"t": "run", "on": False})
            except Exception:
                write_error()

    def handle_learn(self, st, d1, d2):
        kind, i = self.learning
        typ, ch = st & 0xF0, (st & 0x0F) + 1
        if kind == "tekero" and typ == 0xB0:
            self.broadcast({"t": "learned", "kind": kind, "i": i, "csatorna": ch, "num": d1})
            self.log(f"Megtanulva: csatorna {ch}, CC {d1}. Mentsd el az alkalmazáshoz.")
        elif kind == "pad" and typ == 0x90 and d2 > 0:
            self.broadcast({"t": "learned", "kind": kind, "i": i, "csatorna": ch, "num": d1})
            self.log(f"Megtanulva: csatorna {ch}, hang {d1}. Mentsd el az alkalmazáshoz.")
        else:
            return
        self.learning = None

    # --- mentes
    def save(self, incoming):
        data = {"altalanos": dict(self.data["altalanos"]), "vjoy": dict(self.data["vjoy"]),
                "tekerok": [], "padek": []}
        for k in ("nyomas_ms", "szunet_ms", "max_sor"):
            data["altalanos"][k] = str(max(1, int(incoming["altalanos"][k])))
        for old, new in zip(self.data["tekerok"], incoming["tekerok"]):
            d = {"label": old["label"], "nev": str(new["nev"]).strip() or old["label"],
                 "forditott": "igen" if str(new["forditott"]).lower() in ("igen", "true", "1") else "nem",
                 "erzekenyseg": str(max(1, min(100, int(new["erzekenyseg"]))))}
            for f in ("csatorna", "cc", "gomb_fel", "gomb_le"):
                d[f] = str(int(new[f]))
            data["tekerok"].append(d)
        for old, new in zip(self.data["padek"], incoming["padek"]):
            d = {"label": old["label"], "nev": str(new["nev"]).strip() or old["label"]}
            for f in ("csatorna", "hang", "gomb"):
                d[f] = str(int(new[f]))
            data["padek"].append(d)
        used = {}
        for d in data["tekerok"]:
            for b in (d["gomb_fel"], d["gomb_le"]):
                used.setdefault(int(b), []).append(d["nev"])
        for d in data["padek"]:
            used.setdefault(int(d["gomb"]), []).append(d["nev"])
        motor.save_data(data)
        self.data = data
        self.log("Elmentve és alkalmazva.")
        for b, who in sorted(used.items()):
            if len(who) > 1:
                self.log(f"FIGYELEM: a {b}. vJoy gomb többször kiosztva: {', '.join(who)}")
        if self.engine:
            self.stop()
        self.start()


HUB = None


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    def send_json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def read_json(self):
        n = int(self.headers.get("Content-Length", 0))
        return json.loads(self.rfile.read(n).decode("utf-8") or "{}")

    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/events":
            return self.events()
        if path == "/api/config":
            return self.send_json(HUB.data)
        name = "index.html" if path == "/" else path.lstrip("/")
        full = os.path.normpath(os.path.join(UI_DIR, name))
        if not full.startswith(UI_DIR) or not os.path.isfile(full):
            self.send_error(404)
            return
        with open(full, "rb") as f:
            body = f.read()
        self.send_response(200)
        self.send_header("Content-Type", TYPES.get(os.path.splitext(full)[1], "application/octet-stream"))
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        try:
            body = self.read_json()
            if self.path == "/api/config":
                HUB.save(body)
                return self.send_json({"ok": True})
            if self.path == "/api/run":
                if body.get("on") and not HUB.engine:
                    HUB.start()
                    HUB.log("Elindítva.")
                elif not body.get("on") and HUB.engine:
                    HUB.stop()
                    HUB.log("Leállítva.")
                return self.send_json({"ok": True})
            if self.path == "/api/learn":
                if not HUB.engine:
                    return self.send_json({"ok": False, "error": "A tanításhoz fusson a program."})
                HUB.learning = (body["kind"], int(body["i"]))
                what = "tekerd meg a tekerőt" if body["kind"] == "tekero" else "nyomd meg a padet"
                HUB.log(f"Tanítás – most {what}, amit ide szeretnél rendelni…")
                return self.send_json({"ok": True})
            self.send_error(404)
        except (ValueError, KeyError, TypeError) as e:
            self.send_json({"ok": False, "error": f"Hibás adat: {e}"}, 400)

    def events(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "keep-alive")
        self.end_headers()
        q = queue.Queue()
        for m in HUB.initial_messages():
            q.put(m)
        with HUB.lock:
            HUB.clients.append(q)
            HUB.ever_connected = True
        try:
            while True:
                try:
                    msg = q.get(timeout=10)
                    chunk = f"data: {msg}\n\n"
                except queue.Empty:
                    chunk = ": ping\n\n"
                self.wfile.write(chunk.encode("utf-8"))
                self.wfile.flush()
        except (BrokenPipeError, ConnectionError, OSError):
            pass
        finally:
            with HUB.lock:
                if q in HUB.clients:
                    HUB.clients.remove(q)
                HUB.last_seen = time.time()


def write_error():
    with open(LOGFILE, "a", encoding="utf-8") as f:
        f.write(time.strftime("%Y-%m-%d %H:%M:%S\n") + traceback.format_exc() + "\n")


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def open_window(url):
    candidates = [
        os.path.expandvars(r"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"),
        os.path.expandvars(r"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"),
        shutil.which("msedge") or "",
    ]
    edge = next((c for c in candidates if c and os.path.isfile(c)), None)
    if edge:
        profile = os.path.join(os.environ.get("LOCALAPPDATA", HERE), "SimRacingMIDI", "edge")
        subprocess.Popen([edge, f"--app={url}", "--window-size=920,900",
                          f"--user-data-dir={profile}", "--no-first-run",
                          "--disable-features=Translate"])
    else:
        webbrowser.open(url)


def watchdog(server):
    """Ha az ablak bezarult (nincs kapcsolat 4 mp-ig), kilep."""
    started = time.time()
    while True:
        time.sleep(1)
        with HUB.lock:
            n = len(HUB.clients)
        idle = time.time() - (HUB.last_seen if HUB.ever_connected else started)
        if n == 0 and idle > (4 if HUB.ever_connected else 60):
            HUB.stop()
            server.shutdown()
            return


def start_telemetry():
    """Verseny-kijelzo a tabletre/telefonra (LMU shared memory -> helyi halozat)."""
    tel = telemetria.Telemetry()
    tel.buttons_cb = lambda: telemetria.buttons_from_config(HUB.data, HUB.engine is not None)
    tel.press_cb = lambda b: HUB.engine.press(b) if HUB.engine else False
    try:
        url = tel.start()
    except OSError as e:
        HUB.set_status("tel", False, "nem indult")
        HUB.log(f"Verseny-kijelző nem indult el (a {telemetria.PORT} port foglalt?): {e}")
        return
    short = url.replace("http://", "").rstrip("/")
    tel.on_status = lambda ok, text: HUB.set_status("tel", True if ok else None, f"{short} · {text}")
    HUB.set_status("tel", None, f"{short} · nincs játék")
    tel.state = None   # a kovetkezo olvasas ujra jelzi az allapotot
    HUB.log(f"Verseny-kijelző a tableten: {url}")


def main():
    global HUB
    HUB = Hub()
    port = free_port()
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.daemon_threads = True
    threading.Thread(target=watchdog, args=(server,), daemon=True).start()
    HUB.start()
    start_telemetry()
    open_window(f"http://127.0.0.1:{port}/")
    server.serve_forever()


if __name__ == "__main__":
    try:
        main()
    except Exception:
        write_error()
        raise
