"""LMU Tablet - verseny-kijelzo a tabletre + erintogombok (vJoy).

Inditas: dupla kattintas a gyokerben levo LMU_Tablet.pyw-re.
- a tabletnek szolo weboldal: http://<a gep IP-cime>:8397/  (helyi halozat)
- a PC-n egy kis allapotablak nyilik (cim, LMU, vJoy, tabletek, gombteszt);
  az ablak bezarasakor a program kilep.
"""
import atexit
import json
import os
import shutil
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

import gombok      # noqa: E402
import nezo        # noqa: E402
import telemetria  # noqa: E402

PC_DIR = os.path.join(HERE, "pc")


def read_version():
    """A kiadott csomagban a VERSION fajl (a GitHub-os epites irja); forrasbol futtatva "dev"."""
    try:
        with open(os.path.join(HERE, "VERSION"), encoding="utf-8") as f:
            return f.read().strip() or "dev"
    except OSError:
        return "dev"


VERSION = read_version()


class App:
    def __init__(self):
        self.logs = []
        self.lmu = {"cls": "", "text": "nincs játék"}
        self.tel_error = None
        self.last_poll = None
        self.started = time.time()
        self.buttons = gombok.Buttons(log=self.log)
        self.tel = telemetria.Telemetry(on_status=self.on_lmu)
        self.tel.buttons_cb = self.buttons.web_config
        self.tel.press_cb = self.buttons.press
        self.viewer = nezo.Viewer(self.tel, telemetria.UI_DIR)
        self.tunnel = nezo.Tunnel(log=self.log)
        self.viewer_error = None

    def log(self, text):
        self.logs = (self.logs + [{"time": time.strftime("%H:%M:%S"), "text": text}])[-80:]

    def on_lmu(self, ok, text):
        self.lmu = {"cls": "ok" if ok else ("warn" if "szünet" in text else ""), "text": text}
        self.log("LMU: " + text)

    def start(self):
        self.buttons.connect()
        try:
            url = self.tel.start()
            self.log("Tablet: " + url)
        except OSError as e:
            self.tel_error = (f"A {telemetria.PORT} port foglalt – fut már egy másik példány "
                              f"(vagy a régi MIDI+tablet verzió)? ({e})")
            self.log(self.tel_error)
        try:
            self.viewer.start()
        except OSError as e:
            self.viewer_error = f"A nézői szerver nem indult (a {nezo.VIEW_PORT} port foglalt?): {e}"
            self.log(self.viewer_error)

    def share_link(self):
        if self.tunnel.url:
            return f"{self.tunnel.url}/v/{self.viewer.token}/"
        return None

    def status(self):
        m = self.tel.model
        return {
            "version": VERSION, "url": self.tel.url, "error": self.tel_error,
            "lmu": self.lmu, "vjoy": self.buttons.status,
            "tablets": self.tel.tablet_count() if self.tel.server else 0,
            "laps": len([r for r in m.laps if not r.get("partial")]),
            "csv": os.path.basename(m.csv_path) if m.csv_path else None,
            "session": m.key.replace("|", " · ") if m.key else None,
            "buttons": self.buttons.items, "logs": self.logs,
            "share": {"state": self.tunnel.state, "link": self.share_link(),
                      "error": self.viewer_error or self.tunnel.error,
                      "viewers": self.viewer.viewers(), "exe": bool(nezo.Tunnel.find_exe())},
        }


APP = None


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

    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/api/status":
            APP.last_poll = time.time()
            return self.send_json(APP.status())
        name = "index.html" if path == "/" else path.lstrip("/")
        full = os.path.normpath(os.path.join(PC_DIR, name))
        if path == "/i18n.js":                     # a nyelvi szotar kozos a tablet feluletevel
            full = os.path.join(HERE, "web", "i18n.js")
        elif not full.startswith(PC_DIR) or not os.path.isfile(full):
            return self.send_error(404)
        with open(full, "rb") as f:
            body = f.read()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8" if full.endswith(".html")
                         else "text/javascript; charset=utf-8" if full.endswith(".js") else "application/octet-stream")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        try:
            n = int(self.headers.get("Content-Length", 0))
            body = json.loads(self.rfile.read(min(n, 1000)).decode("utf-8") or "{}")
        except ValueError:
            body = {}
        if self.path == "/api/test":
            try:
                ok = APP.buttons.press(int(body.get("gomb")))
            except (TypeError, ValueError):
                ok = False
            return self.send_json({"ok": ok})
        if self.path == "/api/share":
            if body.get("on"):
                ok = not APP.viewer_error and APP.tunnel.start()
            else:
                APP.tunnel.stop()
                ok = True
            return self.send_json({"ok": bool(ok)})
        if self.path == "/api/share-new":
            APP.viewer.new_token()
            APP.log("Megosztás: új link – a régi link már nem működik.")
            return self.send_json({"ok": True})
        if self.path == "/api/reload":
            APP.buttons.reload()
            return self.send_json({"ok": True})
        if self.path == "/api/vjoy":
            return self.send_json({"ok": APP.buttons.connect()})
        if self.path == "/api/open-ini":
            try:
                os.startfile(gombok.INI)   # Jegyzettomb / alapertelmezett szerkeszto
                return self.send_json({"ok": True})
            except (AttributeError, OSError) as e:
                return self.send_json({"ok": False, "error": str(e)})
        if self.path == "/api/open-log":
            try:
                os.makedirs(telemetria.LOG_DIR, exist_ok=True)
                os.startfile(telemetria.LOG_DIR)
                return self.send_json({"ok": True})
            except (AttributeError, OSError) as e:
                return self.send_json({"ok": False, "error": str(e)})
        self.send_error(404)


def write_error():
    with open(LOGFILE, "a", encoding="utf-8") as f:
        f.write(time.strftime("%Y-%m-%d %H:%M:%S\n") + traceback.format_exc() + "\n")


def open_window(url):
    candidates = [
        os.path.expandvars(r"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"),
        os.path.expandvars(r"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"),
        shutil.which("msedge") or "",
    ]
    edge = next((c for c in candidates if c and os.path.isfile(c)), None)
    if edge:
        profile = os.path.join(os.environ.get("LOCALAPPDATA", HERE), "LMUTablet", "edge")
        subprocess.Popen([edge, f"--app={url}", "--window-size=760,820",
                          f"--user-data-dir={profile}", "--no-first-run",
                          "--disable-features=Translate"])
    else:
        webbrowser.open(url)


def watchdog(server):
    """Ha az allapotablak bezarult (6 mp-ig nem kerdez), kilep."""
    while True:
        time.sleep(1)
        last = APP.last_poll
        if (last is None and time.time() - APP.started > 90) or (last and time.time() - last > 6):
            APP.buttons.close()
            APP.tunnel.stop()
            server.shutdown()
            return


def main():
    global APP
    APP = App()
    atexit.register(APP.tunnel.stop)   # a cloudflared ne maradjon futva
    APP.start()
    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.daemon_threads = True
    threading.Thread(target=watchdog, args=(server,), daemon=True).start()
    open_window(f"http://127.0.0.1:{server.server_address[1]}/")
    server.serve_forever()


if __name__ == "__main__":
    try:
        main()
    except Exception:
        write_error()
        raise
