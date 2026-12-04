"""Kozos resz: beallitasok betoltese/mentese es a hatterben futo motor."""
import configparser
import os
import queue
import threading
import time

import midi_in
import vjoy
from midi_vjoy import Encoder, pulses_to_sensitivity

HERE = os.path.dirname(os.path.abspath(__file__))
INI = os.path.join(HERE, "beallitasok.ini")

ENC_FIELDS = ["nev", "csatorna", "cc", "gomb_fel", "gomb_le", "erzekenyseg", "forditott"]
PAD_FIELDS = ["nev", "csatorna", "hang", "gomb"]


# ---------------------------------------------------------------- beallitasok
def load_data():
    cfg = configparser.ConfigParser(inline_comment_prefixes=(";",))
    cfg.read(INI, encoding="utf-8")
    g = cfg["altalanos"] if cfg.has_section("altalanos") else {}
    v = cfg["vjoy"] if cfg.has_section("vjoy") else {}
    data = {
        "altalanos": {
            "eszkoz": g.get("eszkoz", "MPK"),
            "nyomas_ms": g.get("nyomas_ms", "40"),
            "szunet_ms": g.get("szunet_ms", "40"),
            "max_sor": g.get("max_sor", "15"),
        },
        "vjoy": {
            "eszkoz": v.get("eszkoz", "1"),
            "dll": v.get("dll", r"C:\Program Files\vJoy\x64\vJoyInterface.dll"),
        },
        "tekerok": [],
        "padek": [],
    }
    for section in cfg.sections():
        kind, _, label = section.partition(" ")
        sec = cfg[section]
        if kind == "tekero":
            d = {"label": label}
            for f in ENC_FIELDS:
                d[f] = sec.get(f, "")
            if not d["erzekenyseg"]:
                d["erzekenyseg"] = str(pulses_to_sensitivity(sec.get("impulzus_per_lepes", "3")))
            d["forditott"] = d["forditott"] or "nem"
            d["nev"] = d["nev"] or label
            data["tekerok"].append(d)
        elif kind == "pad":
            d = {"label": label}
            for f in PAD_FIELDS:
                d[f] = sec.get(f, "")
            d["nev"] = d["nev"] or label
            data["padek"].append(d)
    return data


def data_to_cfg(data):
    cfg = configparser.ConfigParser(inline_comment_prefixes=(";",))
    cfg["altalanos"] = data["altalanos"]
    cfg["vjoy"] = data["vjoy"]
    for d in data["tekerok"]:
        cfg[f"tekero {d['label']}"] = {f: d[f] for f in ENC_FIELDS}
    for d in data["padek"]:
        cfg[f"pad {d['label']}"] = {f: d[f] for f in PAD_FIELDS}
    return cfg


def save_data(data):
    cfg = data_to_cfg(data)
    with open(INI, "w", encoding="utf-8") as f:
        f.write("; SimRacing MIDI -> vJoy beallitasok (a program is irja)\n\n")
        cfg.write(f)


# ---------------------------------------------------------------- motor
class Engine(threading.Thread):
    """Hatterszal: MIDI olvasas, vJoy gombnyomasok. Esemenyek az events sorba."""

    def __init__(self, data, events):
        super().__init__(daemon=True)
        self.data = data
        self.events = events
        self.stop_evt = threading.Event()
        self.inject = queue.Queue()   # a tabletrol kert gombnyomasok
        self.has_joy = False

    def press(self, btn):
        """Egy rovid vJoy gombnyomas kerese (barmelyik szalbol hivhato)."""
        if not self.is_alive() or not self.has_joy:
            return False
        self.inject.put(int(btn))
        return True

    def stop(self):
        self.stop_evt.set()

    def run(self):
        try:
            self._run()
        except Exception as e:  # minden hiba jelenjen meg a feluleten
            self.events.put(("hiba", str(e)))
        finally:
            self.events.put(("leallt",))

    def _run(self):
        ev = self.events
        cfg = data_to_cfg(self.data)
        gen, vj = cfg["altalanos"], cfg["vjoy"]
        press_s = gen.getint("nyomas_ms") / 1000
        gap_s = gen.getint("szunet_ms") / 1000
        max_queue = gen.getint("max_sor")

        encoders = {}
        for i, d in enumerate(self.data["tekerok"]):
            sec = cfg[f"tekero {d['label']}"]
            enc = Encoder(d["label"], sec, press_s, gap_s, max_queue)
            enc.on_step = lambda up, i=i: ev.put(("tekero_kuldve", i, up))
            enc.on_queue = lambda n, i=i: ev.put(("tekero", i, n))
            encoders[(0xB0 | (sec.getint("csatorna") - 1), sec.getint("cc"))] = enc
        pads = {}
        for i, d in enumerate(self.data["padek"]):
            sec = cfg[f"pad {d['label']}"]
            pads[(sec.getint("csatorna") - 1, sec.getint("hang"))] = (i, sec.getint("gomb"))

        dev = midi_in.find_input(gen.get("eszkoz"))
        if dev is None:
            ev.put(("midi", False, f"Nem talalhato: {gen.get('eszkoz')}"))
            return
        port = midi_in.MidiIn(dev)
        ev.put(("midi", True, midi_in.list_inputs()[dev]))

        joy = None
        try:
            joy = vjoy.VJoy(vj.get("dll"), vj.getint("eszkoz"))
            ev.put(("vjoy", True, f"{joy.button_count()} gomb", joy.button_count()))
            self.has_joy = True
        except (OSError, FileNotFoundError) as e:
            ev.put(("vjoy", False, str(e), 0))

        held_pads = set()
        release_at = {}          # tabletrol nyomott gombok: gomb -> elengedes ideje
        tap_s = max(press_s, 0.08)
        try:
            while not self.stop_evt.is_set():
                busy = bool(release_at) or any(e.busy() for e in encoders.values())
                try:
                    msg = port.messages.get(timeout=0.002 if busy else 0.05)
                    while True:
                        st, d1, d2 = msg
                        ev.put(("nyers", st, d1, d2))
                        kind, ch = st & 0xF0, st & 0x0F
                        if kind == 0xB0:
                            enc = encoders.get((st, d1))
                            if enc:
                                enc.feed(d2)
                        elif kind in (0x90, 0x80):
                            pad = pads.get((ch, d1))
                            if pad:
                                i, btn = pad
                                down = kind == 0x90 and d2 > 0
                                if down != (btn in held_pads):
                                    (held_pads.add if down else held_pads.discard)(btn)
                                    if joy:
                                        joy.set_button(btn, down)
                                    ev.put(("pad", i, down))
                        msg = port.messages.get_nowait()
                except queue.Empty:
                    pass
                now = time.perf_counter()
                while True:
                    try:
                        btn = self.inject.get_nowait()
                    except queue.Empty:
                        break
                    if joy and btn not in release_at and btn not in held_pads:
                        joy.set_button(btn, True)
                        release_at[btn] = now + tap_s
                for btn, t_rel in list(release_at.items()):
                    if now >= t_rel:
                        if joy:
                            joy.set_button(btn, False)
                        del release_at[btn]
                for enc in encoders.values():
                    enc.update(now, joy)
        finally:
            port.close()
            if joy:
                for enc in encoders.values():
                    enc.release(joy)
                for btn in set(held_pads) | set(release_at):
                    joy.set_button(btn, False)
                joy.close()


