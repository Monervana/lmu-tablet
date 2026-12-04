"""A tablet Gombok fulje: erintogombok -> vJoy gombnyomas (MIDI nelkul).

A gombok listaja a gombok.ini-ben van. A szamok a vJoy gombok sorszamai;
az LMU Controls menujeben ezekhez kotod a funkciokat (pl. Pit request).
"""
import configparser
import os
import queue
import threading
import time

from vjoy import VJoy

HERE = os.path.dirname(os.path.abspath(__file__))
INI = os.path.join(HERE, "gombok.ini")
DEFAULT_DLL = r"C:\Program Files\vJoy\x64\vJoyInterface.dll"


class Buttons:
    def __init__(self, log=print):
        self.log = log
        self.lock = threading.Lock()
        self.queue = queue.Queue()
        self.joy = None
        self.status = {"ok": None, "text": "–"}
        self.items = []
        self.device = 1
        self.dll = DEFAULT_DLL
        self.press_s = 0.08
        self.load()
        threading.Thread(target=self._worker, daemon=True).start()

    # --- beallitasok
    def load(self):
        cfg = configparser.ConfigParser(inline_comment_prefixes=(";",))
        cfg.read(INI, encoding="utf-8")
        v = cfg["vjoy"] if cfg.has_section("vjoy") else {}
        self.device = int(v.get("eszkoz", "1"))
        self.dll = v.get("dll", DEFAULT_DLL)
        self.press_s = max(20, int(v.get("nyomas_ms", "80"))) / 1000
        items = []
        for sec in cfg.sections():
            kind, _, _ = sec.partition(" ")
            s = cfg[sec]
            try:
                if kind == "gomb":
                    items.append({"kind": "pad", "nev": s.get("nev", sec), "gombok": [int(s["vjoy"])]})
                elif kind == "tekero":
                    items.append({"kind": "knob", "nev": s.get("nev", sec),
                                  "gombok": [int(s["le"]), int(s["fel"])]})
            except (KeyError, ValueError) as e:
                self.log(f"gombok.ini: hibás szakasz [{sec}] ({e}) – kihagyva")
        self.items = items
        return items

    def connect(self):
        """vJoy eszkoz lefoglalasa (ujraprobalhato)."""
        with self.lock:
            if self.joy:
                return True
            try:
                self.joy = VJoy(self.dll, self.device)
                n = self.joy.button_count()
                self.status = {"ok": True, "text": f"{self.device}. eszköz, {n} gomb"}
                top = max([b for it in self.items for b in it["gombok"]] + [0])
                if top > n:
                    self.log(f"FIGYELEM: a gombok.ini {top}. gombot is használ, a vJoy-on csak {n} van.")
                return True
            except (OSError, FileNotFoundError) as e:
                self.joy = None
                first = str(e).splitlines()[0]
                self.status = {"ok": False, "text": first}
                self.log("vJoy: " + str(e))
                return False

    def reload(self):
        self.load()
        self.log(f"gombok.ini újratöltve: {len(self.items)} gomb.")

    # --- a tablet es a PC ablak hasznalja
    def web_config(self):
        return {"available": bool(self.joy), "error": None if self.joy else self.status["text"],
                "items": self.items}

    def allowed(self):
        return {b for it in self.items for b in it["gombok"]}

    def press(self, btn):
        btn = int(btn)
        if not self.joy or btn not in self.allowed():
            return False
        self.queue.put(btn)
        return True

    def _worker(self):
        while True:
            btn = self.queue.get()
            joy = self.joy
            if not joy:
                continue
            try:
                joy.set_button(btn, True)
                time.sleep(self.press_s)
            finally:
                joy.set_button(btn, False)
            time.sleep(0.02)

    def close(self):
        with self.lock:
            if self.joy:
                try:
                    for b in self.allowed():
                        self.joy.set_button(b, False)
                    self.joy.close()
                finally:
                    self.joy = None
