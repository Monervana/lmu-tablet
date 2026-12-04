"""MIDI kontroller (tekerok + padek) -> vJoy gombok. Kilepes: Ctrl+C."""
import configparser
import math
import os
import queue
import sys
import time

import midi_in
import vjoy

try:
    sys.stdout.reconfigure(errors="replace")
except Exception:
    pass


def yes(value):
    return str(value).strip().lower() in ("igen", "1", "true", "yes")


MAX_PULSES = 30.0


def sensitivity_to_pulses(s):
    """Erzekenyseg (1-100) -> ennyi MIDI impulzus ad egy lepest (30 ... 1, logaritmikus)."""
    s = max(1, min(100, int(s)))
    return MAX_PULSES ** ((100 - s) / 99)


def pulses_to_sensitivity(p):
    p = max(1.0, min(MAX_PULSES, float(p)))
    return round(100 - 99 * math.log(p) / math.log(MAX_PULSES))


class Encoder:
    """Relativ tekero: impulzusokbol lepesek, lepesekbol utemezett gombnyomasok."""

    def __init__(self, name, sec, press_s, gap_s, max_queue):
        self.name = sec.get("nev", name)
        self.btn_up = sec.getint("gomb_fel")
        self.btn_down = sec.getint("gomb_le")
        if sec.get("erzekenyseg"):
            self.per_step = sensitivity_to_pulses(sec.getint("erzekenyseg"))
        else:
            self.per_step = max(1, sec.getint("impulzus_per_lepes", 3))
        self.sign = -1 if yes(sec.get("forditott", "nem")) else 1
        self.press_s, self.gap_s, self.max_queue = press_s, gap_s, max_queue
        self.ticks = 0
        self.pending = 0
        self.held = None        # eppen lenyomott gomb
        self.next_time = 0.0    # mikor johet a kovetkezo allapotvaltas
        self.on_step = None     # opcionalis visszahivas: on_step(fel: bool)
        self.on_queue = None    # opcionalis: on_queue(uj lepesek szama, elojeles)

    def feed(self, value):
        if value in (0, 64):
            return
        delta = (value if value < 64 else value - 128) * self.sign
        if self.ticks and (delta > 0) != (self.ticks > 0):
            self.ticks = 0
        if self.pending and (delta > 0) != (self.pending > 0):
            self.pending = 0
        self.ticks += delta
        steps = int(self.ticks / self.per_step)
        self.ticks -= steps * self.per_step
        before = self.pending
        self.pending = max(-self.max_queue, min(self.max_queue, self.pending + steps))
        if self.on_queue and self.pending != before:
            self.on_queue(self.pending - before)

    def busy(self):
        return bool(self.pending) or self.held is not None

    def update(self, now, joy):
        if now < self.next_time:
            return
        if self.held is not None:
            if joy:
                joy.set_button(self.held, False)
            self.held = None
            self.next_time = now + self.gap_s
        elif self.pending:
            up = self.pending > 0
            self.pending -= 1 if up else -1
            btn = self.btn_up if up else self.btn_down
            if self.on_step:
                self.on_step(up)
            else:
                print(f"{self.name}: {'+' if up else '-'}", flush=True)
            if joy:
                joy.set_button(btn, True)
            self.held = btn
            self.next_time = now + self.press_s

    def release(self, joy):
        if joy and self.held is not None:
            joy.set_button(self.held, False)


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    cfg = configparser.ConfigParser(inline_comment_prefixes=(";",))
    cfg.read(os.path.join(here, "beallitasok.ini"), encoding="utf-8")
    gen, vj = cfg["altalanos"], cfg["vjoy"]
    press_s = gen.getint("nyomas_ms", 40) / 1000
    gap_s = gen.getint("szunet_ms", 40) / 1000
    max_queue = gen.getint("max_sor", 15)

    encoders = {}   # (status, cc) -> Encoder
    pads = {}       # (csatorna index, hang) -> (nev, gomb)
    used = {}
    for section in cfg.sections():
        sec = cfg[section]
        kind, _, label = section.partition(" ")
        if kind == "tekero":
            enc = Encoder(label, sec, press_s, gap_s, max_queue)
            encoders[(0xB0 | (sec.getint("csatorna") - 1), sec.getint("cc"))] = enc
            btns = [(enc.btn_up, f"{section} fel"), (enc.btn_down, f"{section} le")]
        elif kind == "pad":
            name = sec.get("nev", label)
            pads[(sec.getint("csatorna") - 1, sec.getint("hang"))] = (name, sec.getint("gomb"))
            btns = [(sec.getint("gomb"), section)]
        else:
            continue
        for b, who in btns:
            if b in used:
                print(f"FIGYELEM: a {b}. vJoy gomb ketszer van kiosztva: {used[b]} es {who}")
            used[b] = who

    dev = midi_in.find_input(gen.get("eszkoz"))
    if dev is None:
        print(f"Nem talalhato MIDI eszkoz ezzel a nevvel: {gen.get('eszkoz')}")
        sys.exit(1)

    try:
        joy = vjoy.VJoy(vj.get("dll"), vj.getint("eszkoz"))
        n = joy.button_count()
        print(f"vJoy rendben ({n} gomb).")
        if used and max(used) > n:
            print(f"FIGYELEM: a kiosztas {max(used)} gombot hasznal, a vJoy-on csak {n} van."
                  " Emeld meg a Configure vJoy-ban.")
    except (OSError, FileNotFoundError) as e:
        joy = None
        print(e)
        print("\n>>> PROBA MOD: gombnyomas nincs, csak kiirom az esemenyeket. <<<")

    port = midi_in.MidiIn(dev)
    print(f"Figyelem: {midi_in.list_inputs()[dev]}")
    print(f"  {len(encoders)} tekero: " + ", ".join(e.name for e in encoders.values()))
    print(f"  {len(pads)} pad: " + ", ".join(p[0] for p in pads.values()))
    print("Kilepes: Ctrl+C\n")

    held_pads = set()
    try:
        while True:
            busy = any(e.busy() for e in encoders.values())
            try:
                msg = port.messages.get(timeout=0.002 if busy else 0.2)
                while True:
                    st, d1, d2 = msg
                    kind, ch = st & 0xF0, st & 0x0F
                    if kind == 0xB0:
                        enc = encoders.get((st, d1))
                        if enc:
                            enc.feed(d2)
                    elif kind in (0x90, 0x80):
                        pad = pads.get((ch, d1))
                        if pad:
                            down = kind == 0x90 and d2 > 0
                            name, btn = pad
                            if down != (btn in held_pads):
                                (held_pads.add if down else held_pads.discard)(btn)
                                if joy:
                                    joy.set_button(btn, down)
                                if down:
                                    print(f"{name}: nyomva", flush=True)
                    msg = port.messages.get_nowait()
            except queue.Empty:
                pass
            now = time.perf_counter()
            for enc in encoders.values():
                enc.update(now, joy)
    except KeyboardInterrupt:
        pass
    finally:
        port.close()
        if joy:
            for enc in encoders.values():
                enc.release(joy)
            for btn in held_pads:
                joy.set_button(btn, False)
            joy.close()


if __name__ == "__main__":
    main()
