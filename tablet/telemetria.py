"""LMU elo telemetria -> tabletes verseny-kijelzo (bongeszo, helyi halozat).

A Le Mans Ultimate "LMU_Data" shared memory-jabol olvas (csak olvasas), es a
helyi halozaton elerheto weboldalra kuldi. Fulek: Verseny, Strategia,
Gumi & palya, G-ero, Gombok, Naplo.

Inditas: a gyokerben levo LMU_Tablet.pyw (main.py). Ez a modul csak a
telemetriat es a webszervert adja; a gombokat a gombok.py kezeli.

Tableten:  http://<a gep IP-cime>:8397/      Proba jatek nelkul:  ...:8397/?demo
"""
import atexit
import bisect
import csv
import ctypes
import json
import math
import re
import os
import queue
import random
import socket
import struct
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import felvetel
import palya

HERE = os.path.dirname(os.path.abspath(__file__))
UI_DIR = os.path.join(HERE, "web")
LOG_DIR = os.path.join(os.path.dirname(HERE), "naplo")   # a projekt gyokereben
PORT = 8397
FAST_HZ = 30          # G-ero, pedalok, delta
SLOW_HZ = 4           # minden mas
READ_HZ = 90
G = 9.80665

# ------------------------------------------------------------------------------
# Memoria-elrendezes: SharedMemoryInterface.hpp + InternalsPlugin.hpp
# (Windows x64, #pragma pack(4)), clang-gal kiszamolva. LMU frissites utan
# ellenorizni kell (lasd: projekt doksi).
SM_NAME = "LMU_Data"
SM_SIZE = 324824
OFF_SCORING = 1632            # ScoringInfoV01 (548 bajt)
OFF_VEHS = 2192               # VehicleScoringInfoV01[104], 584 bajt
VEH_SIZE = 584
OFF_TELEM = 128464            # activeVehicles(u8), playerVehicleIdx(u8), playerHasVehicle(bool)
OFF_TINFO = 128468            # TelemInfoV01[104], 1888 bajt
TINFO_SIZE = 1888
WHEEL_OFF, WHEEL_SIZE = 848, 260
# kerekek kozelito helye az autohoz kepest (x: balra +, z: hatra +): BE, JE, BH, JH
WHEEL_LOCAL = ((0.82, -1.45), (-0.82, -1.45), (0.80, 1.30), (-0.80, 1.30))

# TelemInfoV01:  nev -> (offset, formatum)
TI = {
    "lap": (20, "<i"), "et": (12, "<d"), "lapStart": (24, "<d"),
    "gear": (352, "<i"), "rpm": (356, "<d"), "water": (364, "<d"), "oil": (372, "<d"),
    "thr": (420, "<d"), "brk": (428, "<d"), "steer": (436, "<d"),
    "fuel": (524, "<d"), "maxrpm": (532, "<d"), "overheat": (541, "<?"),
    "fuelCap": (608, "<d"), "rbb": (664, "<d"), "delta": (696, "<d"),
    "lapInvalid": (745, "<?"), "absOn": (746, "<?"), "tcOn": (747, "<?"), "limiter": (748, "<?"),
    "tc": (750, "<B"), "tcMax": (751, "<B"), "tcSlip": (752, "<B"), "tcSlipMax": (753, "<B"),
    "tcCut": (754, "<B"), "tcCutMax": (755, "<B"), "abs": (756, "<B"), "absMax": (757, "<B"),
    "map": (758, "<B"), "mapMax": (759, "<B"), "mig": (760, "<B"), "migMax": (761, "<B"),
    "arbF": (762, "<B"), "arbFMax": (763, "<B"), "arbR": (764, "<B"), "arbRMax": (765, "<B"),
    "tlSteps": (767, "<B"), "regen": (768, "<f"), "soc": (772, "<f"), "ve": (776, "<f"),
    "gapCarAhead": (780, "<f"), "gapCarBehind": (784, "<f"),
    "gapPlaceAhead": (788, "<f"), "gapPlaceBehind": (792, "<f"),
}
TI_TEXT = {"car": (32, 64), "track": (96, 64), "model": (796, 30),
           "cmpF": (620, 18), "cmpR": (638, 18)}
# TelemWheelV01
# mWear: az LMU-ban a MARADEK gumi aranya (1.0 = uj) - valos naplobol ellenorizve
TW = {"brakeT": (24, "<d"), "latV": (64, "<d"), "lonV": (72, "<d"), "press": (120, "<d"), "wear": (152, "<d"), "flat": (177, "<?"),
      "carcass": (204, "<d"), "optimal": (236, "<f")}
# ScoringInfoV01
# rF2/LMU session-kodok -> rovid nev (a felvetelek nevehez)
SESSION_NAMES = {0: "Test", 1: "P1", 2: "P2", 3: "P3", 4: "P4", 5: "Q1", 6: "Q2", 7: "Q3", 8: "Q4", 9: "Warmup",
                 10: "R1", 11: "R2", 12: "R3", 13: "R4"}

SI = {"session": (64, "<i"), "curET": (68, "<d"), "endET": (76, "<d"), "maxLaps": (84, "<i"),
      "lapDist": (88, "<d"), "numVeh": (104, "<i"), "phase": (108, "<B"), "yellow": (109, "<b"),
      "inRealtime": (115, "<?"), "cloud": (212, "<d"), "rain": (220, "<d"), "air": (228, "<d"),
      "trackT": (236, "<d"), "wetMin": (268, "<d"), "wetMax": (276, "<d"), "wetAvg": (332, "<d"),
      "timeLeft": (340, "<f"), "grip": (349, "<B"), "tlPerPen": (351, "<B"), "tlPerPoint": (352, "<B")}
# VehicleScoringInfoV01
VS = {"id": (0, "<i"), "laps": (100, "<h"), "sector": (102, "<b"), "finish": (103, "<b"),
      "lapDist": (104, "<d"), "bestS1": (128, "<d"), "bestS2": (136, "<d"), "bestLap": (144, "<d"),
      "lastS1": (152, "<d"), "lastS2": (160, "<d"), "lastLap": (168, "<d"),
      "curS1": (176, "<d"), "curS2": (184, "<d"), "stops": (192, "<h"), "penalties": (194, "<h"),
      "isPlayer": (196, "<?"), "control": (197, "<b"), "inPits": (198, "<?"), "place": (199, "<B"),
      "behindNext": (232, "<d"), "lapsBehindNext": (240, "<i"),
      "behindLeader": (244, "<d"), "lapsBehindLeader": (252, "<i"),
      "pitState": (457, "<B"), "timeIntoLap": (464, "<d"), "estLap": (472, "<d"),
      "flag": (504, "<B"), "bestLapS1": (528, "<f"), "bestLapS2": (532, "<f")}
VS_TEXT = {"driver": (4, 32), "vehicle": (36, 64), "cls": (200, 32)}


def _unpack(buf, spec, base=0):
    return {k: struct.unpack_from(f, buf, base + o)[0] for k, (o, f) in spec.items()}


def _text(buf, spec, base=0):
    return {k: buf[base + o:base + o + n].split(b"\0", 1)[0].decode("utf-8", "replace").strip()
            for k, (o, n) in spec.items()}


BAL_G = 0.5           # ennyi oldal-G felett merjuk az auto egyensulyat
PHASES = 3            # kanyarbemenet (fek), kozep, kijarat (gaz)


def slip_balance(t):
    """Az elso es a hatso kerekek atlagos csuszasi szogenek kulonbsege (fok):
    + = az eleje csuszik jobban (alulkormanyzott), - = a hatulja (tulkormanyzott). None, ha nem merheto."""
    w = t.get("wheels") or []
    if len(w) < 4 or t.get("spd", 0) < 40:
        return None
    a = []
    for x in w:
        lat, lon = x.get("latV"), x.get("lonV")
        if lat is None or lon is None or abs(lon) < 5:
            return None
        a.append(math.degrees(math.atan2(abs(lat), abs(lon))))
    if max(a) > 25:                     # porges / utkozes: nem egyensuly-adat
        return None
    return (a[0] + a[1]) / 2 - (a[2] + a[3]) / 2


def bal_phase(brk, thr):
    """Kanyarfazis a pedalokbol: 0 = bemenet (fekezes), 1 = kozep, 2 = kijarat (gaz)."""
    return 0 if brk >= 0.1 else 2 if thr >= 0.6 else 1


def k2c(v):
    """Kelvin -> Celsius (a gumi-homersekletek Kelvinben jonnek)."""
    return v - 273.15 if v > 150 else v


class LmuReader:
    """Csak olvasva nyitja meg az LMU shared memory-t (ha a jatek fut)."""

    def __init__(self):
        from ctypes import wintypes
        k = ctypes.WinDLL("kernel32", use_last_error=True)
        k.OpenFileMappingW.restype = wintypes.HANDLE
        k.OpenFileMappingW.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.LPCWSTR]
        k.MapViewOfFile.restype = ctypes.c_void_p
        k.MapViewOfFile.argtypes = [wintypes.HANDLE, wintypes.DWORD, wintypes.DWORD,
                                    wintypes.DWORD, ctypes.c_size_t]
        k.UnmapViewOfFile.argtypes = [ctypes.c_void_p]
        k.CloseHandle.argtypes = [wintypes.HANDLE]
        self.k32 = k
        self.handle = None
        self.base = None

    def open(self):
        if self.base:
            return True
        h = self.k32.OpenFileMappingW(0x0004, False, SM_NAME)   # FILE_MAP_READ
        if not h:
            return False
        p = self.k32.MapViewOfFile(h, 0x0004, 0, 0, SM_SIZE)
        if not p:
            self.k32.CloseHandle(h)
            return False
        self.handle, self.base = h, p
        return True

    def close(self):
        if self.base:
            self.k32.UnmapViewOfFile(self.base)
        if self.handle:
            self.k32.CloseHandle(self.handle)
        self.handle = self.base = None

    def raw(self, off, n):
        return ctypes.string_at(self.base + off, n)

    def telemetry(self):
        """A jatekos autojanak telemetriaja, vagy None."""
        if not self.open():
            return None
        active, idx, has = self.raw(OFF_TELEM, 3)
        if not has or idx >= 104 or active == 0:
            return None
        b = self.raw(OFF_TINFO + idx * TINFO_SIZE, TINFO_SIZE)
        t = _unpack(b, TI)
        t.update(_text(b, TI_TEXT))
        t["acc"] = struct.unpack_from("<3d", b, 208)
        t["pos"] = struct.unpack_from("<3d", b, 160)          # mPos (vilagkoordinata, m)
        vx, vy, vz = struct.unpack_from("<3d", b, 184)
        t["spd"] = math.sqrt(vx * vx + vy * vy + vz * vz) * 3.6
        t["clsId"] = b[826]
        t["dents"] = list(b[544:552])
        wheels = []
        for i in range(4):
            o = WHEEL_OFF + i * WHEEL_SIZE
            w = _unpack(b, TW, o)
            w["surf"] = [k2c(x) for x in struct.unpack_from("<3d", b, o + 128)]
            w["surface"] = b[o + 176]      # 0 szaraz, 1 vizes, 2 fu, 3 fold, 4 kavics, 5 rumble, 6 egyeb
            w["inner"] = [k2c(x) for x in struct.unpack_from("<3d", b, o + 212)]
            w["carcass"] = k2c(w["carcass"])
            w["optimal"] = k2c(w["optimal"]) if w["optimal"] > 0 else 0.0
            wheels.append(w)
        t["wheels"] = wheels
        t["yaw"] = struct.unpack_from("<d", b, 312)[0]          # mLocalRot.y (rad/s)
        t["bal"] = slip_balance(t)
        return t

    def wheel_contacts(self):
        """Minden aktiv auto negy kerekenek helye (vilag x, z) es talaja: [(auto-id, [(x, z, talaj) x4])].
        A kerekek helyzete az autohoz kepest kozelito (nyomtav ~1,6 m, tengelytav ~2,75 m)."""
        if not self.open():
            return []
        active = self.raw(OFF_TELEM, 1)[0]
        if not active:
            return []
        n = min(104, active)
        blk = self.raw(OFF_TINFO, n * TINFO_SIZE)
        out = []
        for i in range(n):
            o = i * TINFO_SIZE
            px, _, pz = struct.unpack_from("<3d", blk, o + 160)
            ori = struct.unpack_from("<9d", blk, o + 232)          # mOri[3] sorai: vilag X, Y, Z
            ws = []
            for k, (lx, lz) in enumerate(WHEEL_LOCAL):
                surf = blk[o + WHEEL_OFF + k * WHEEL_SIZE + 176]
                ws.append((px + ori[0] * lx + ori[2] * lz, pz + ori[6] * lx + ori[8] * lz, surf))
            out.append((struct.unpack_from("<i", blk, o)[0], ws))
        return out

    def scoring(self):
        """Session + osszes auto (helyezes, korok, szektorok), vagy None."""
        if not self.open():
            return None
        s = self.raw(OFF_SCORING, 548)
        info = _unpack(s, SI)
        info["track"] = _text(s, {"t": (0, 64)})["t"]
        info["sectorFlag"] = list(struct.unpack_from("<3b", s, 110))
        n = max(0, min(104, info["numVeh"]))
        vb = self.raw(OFF_VEHS, n * VEH_SIZE)
        vehs = []
        for i in range(n):
            o = i * VEH_SIZE
            v = _unpack(vb, VS, o)
            v.update(_text(vb, VS_TEXT, o))
            vx, vy, vz = struct.unpack_from("<3d", vb, o + 288)
            v["spd"] = math.sqrt(vx * vx + vy * vy + vz * vz)
            v["x"], v["y"], v["z"] = struct.unpack_from("<3d", vb, o + 264)   # mPos (vilagkoordinata, m; y = magassag)
            # mPathLateral / mTrackEdge: oldalhelyzet a jatek (AI) kozepvonalahoz kepest, es a palyaszel azon az oldalon
            v["pathLat"], v["edge"] = struct.unpack_from("<2d", vb, o + 112)
            vehs.append(v)
        info["vehs"] = vehs
        return info


# ------------------------------------------------------------------------------
class FakeReader:
    """Szimulalt 30 perces tobbosztalyos futam a ?demo modhoz (jatek nelkul)."""

    TRACK = 4650.0
    # (nev, osztaly, koridő, rajt-elony mp-ben)
    FIELD = [("Te", "GT3", 101.8, 0.0), ("K. Varga", "GT3", 101.2, 2.1), ("M. Rossi", "GT3", 102.4, -1.6),
             ("J. Smith", "GT3", 102.9, -4.0), ("L. Nagy", "GT3", 101.5, 5.2), ("P. Dubois", "GT3", 103.3, -7.5),
             ("T. Müller", "Hypercar", 92.5, -21.0), ("A. Conti", "Hypercar", 93.1, 33.0),
             ("R. Silva", "Hypercar", 92.9, 12.0), ("S. Kovács", "LMP2_ELMS", 96.8, -8.0),
             ("D. Brown", "LMP2_ELMS", 97.4, 40.0), ("F. Lenz", "GT3", 104.1, -12.0)]
    SEGS = [(0.00, 0.08, 0, -0.5), (0.08, 0.11, 0, 1.9), (0.11, 0.18, -1.7, 0.2), (0.18, 0.27, -0.5, -0.7),
            (0.27, 0.30, 0, 1.6), (0.30, 0.40, 1.95, 0), (0.40, 0.50, 0.3, -0.75), (0.50, 0.53, 0, 1.4),
            (0.53, 0.60, -1.3, 0.5), (0.60, 0.68, -1.5, -0.3), (0.68, 0.78, 0, -0.6), (0.78, 0.81, 0, 1.7),
            (0.81, 0.90, 1.6, 0.1), (0.90, 1.00, 0, -0.6)]

    # a sajat auto kanyarjai: (hely a korben, csucsponti sebesseg km/h) - ebbol fekezes/gyorsitas profil
    CORNERS = [(0.115, 92), (0.205, 168), (0.305, 84), (0.42, 132), (0.535, 108), (0.65, 152), (0.815, 88),
               (0.93, 178)]
    VMAX, DEC, ACC = 222 / 3.6, 12.0, 2.7

    def __init__(self, speed=1.0):
        self.speed = speed
        self.t0 = time.time() - 170 / speed   # mar par kor lement
        self.race_len = 1800.0
        self._laps = {}                       # korszam -> (v[], mod[], t[], koridő)
        self._starts = [0.0]                  # a sajat korok kezdo ideje

    # teszthez: FAKE_END=<mp> kornyezeti valtozo -> ennyi jatekido utan "a futam veget ert" (gamePhase 8),
    # 20 mp mulva a sajat auto beall a boxba
    END = float(os.environ.get("FAKE_END") or 0)

    def _over(self, et):
        return self.END > 0 and et >= self.END

    def _lap_profile(self, k):
        """A sajat auto k. kore: korrol korre kicsit mas fekpont, csucsponti sebesseg, gazadas, es
        kanyaronkent veletlenul: gurulas (se gaz, se fek), ABS a fekezes elejen, TC a kijaraton,
        gazelvetel a kijaraton - hogy a vezetesi szokasok elemzese jatek nelkul is kiprobalhato legyen."""
        if k in self._laps:
            return self._laps[k]
        rnd = random.Random(k * 7919 + 13)
        L = self.TRACK
        n = int(L / 2)
        ds = L / n
        cs = []
        for u, vk in self.CORNERS:
            cs.append({"s": (u * L + rnd.gauss(0, 2.5)) % L, "v": (vk + rnd.gauss(0, 3.5)) / 3.6,
                       "dec": self.DEC * (1 + rnd.gauss(0, 0.06)), "dly": max(0.0, rnd.gauss(8, 6)),
                       "coast": rnd.random() < 0.35, "abs": rnd.random() < 0.25, "tc": rnd.random() < 0.25,
                       "lift": rnd.random() < 0.15})
        v, mode, brk, thr, absf, tcf = [], [], [], [], [], []
        for i in range(n):
            s = i * ds
            best, m, ci = self.VMAX, 3, None             # 0 fek, 1 gurulas, 2 gyorsitas, 3 teljes gaz
            for j, c in enumerate(cs):
                vb = math.sqrt(c["v"] ** 2 + 2 * c["dec"] * ((c["s"] - s) % L))
                if vb < best:
                    best, m, ci = vb, 0, j
                da = (s - c["s"]) % L
                va = c["v"] if da < c["dly"] else math.sqrt(c["v"] ** 2 + 2 * self.ACC * (da - c["dly"]))
                if va < best:
                    best, m, ci = va, (1 if da < c["dly"] else 2), j
            c = cs[ci] if ci is not None else None
            b = th = 0.0
            a = tcv = False
            if m == 0:
                b = min(0.95, 0.2 + 0.75 * min(1.0, (best - c["v"]) / 20))     # trail braking
                a = c["abs"] and b > 0.8
            elif m == 1:
                th = 0.0 if c["coast"] else 0.3
            elif m == 2:
                da = (s - c["s"]) % L - c["dly"]
                th = 1.0
                if c["lift"] and 25 < da < 45:
                    th = 0.4
                tcv = c["tc"] and da < 40
            else:
                th = 1.0
            v.append(best)
            mode.append(m)
            brk.append(b)
            thr.append(th)
            absf.append(a)
            tcf.append(tcv)
        t = [0.0]
        for i in range(n):
            t.append(t[-1] + ds / v[i])
        self._laps[k] = (v, mode, t, t[-1], brk, thr, absf, tcf)
        if len(self._laps) > 40:
            self._laps.pop(min(self._laps))
        return self._laps[k]

    def _me(self, et):
        """(korszam, kor-hanyad, koridő, sebesseg m/s, uzemmod) a sajat autora."""
        while self._starts[-1] + self._lap_profile(len(self._starts) - 1)[3] <= et:
            self._starts.append(self._starts[-1] + self._lap_profile(len(self._starts) - 1)[3])
        k = bisect.bisect_right(self._starts, et) - 1
        prof = self._lap_profile(k)
        v, mode, t, lt = prof[:4]
        tin = et - self._starts[k]
        i = min(len(v) - 1, max(0, bisect.bisect_right(t, tin) - 1))
        self._extra = (prof[4][i], prof[5][i], prof[6][i], prof[7][i])     # fek, gaz, ABS, TC
        return k, i / len(v), lt, v[i], mode[i]

    def _et(self):
        return (time.time() - self.t0) * self.speed

    def close(self):
        pass

    @staticmethod
    def _shape(u):
        """Kitalalt, Portimao-szeru zart palyagorbe (m)."""
        a = 2 * math.pi * u
        k = 1.155            # hogy a kerulet ~ a TRACK hossz legyen
        return (k * (620 * math.cos(a) + 170 * math.cos(3 * a + 0.4) + 60 * math.sin(5 * a)),
                k * (360 * math.sin(a) + 110 * math.sin(2 * a + 1.0) - 50 * math.cos(4 * a)))

    @staticmethod
    def _elev(u):
        a = 2 * math.pi * u
        return 18 * math.sin(a + 0.5) + 6 * math.sin(3 * a)

    _arc = None

    @classmethod
    def _u(cls, frac):
        """Kor-hanyad (ivhossz szerint, mint a jatek lapDist-je) -> a gorbe parametere."""
        if cls._arc is None:
            N = 4000
            pts = [cls._shape(i / N) for i in range(N + 1)]
            cum = [0.0]
            for i in range(N):
                cum.append(cum[-1] + math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]))
            cls._arc = [c / cum[-1] for c in cum]
        frac %= 1.0
        i = max(0, min(len(cls._arc) - 2, bisect.bisect_right(cls._arc, frac) - 1))
        a, b = cls._arc[i], cls._arc[i + 1]
        return (i + (frac - a) / ((b - a) or 1)) / (len(cls._arc) - 1)

    def wheel_contacts(self):
        """Demo: kerekek helye es talaja (a palyaszel kozelebe ero autok rumble / fu / kavics feluletet erintenek)."""
        et = self._et()
        out = []
        for i in range(len(self.FIELD)):
            _, _, _, _, frac = self._car(i, et)
            if i == 0:
                lat = 3.0 * math.sin(2 * math.pi * frac * 5)
            else:
                lat = ((i % 5) - 2) * 1.3 + 2.2 * math.sin(2 * math.pi * frac * 7 + i)
            half = 6.0 + 2.5 * math.sin(2 * math.pi * frac * 3)
            ws = []
            for lx, lz in WHEEL_LOCAL:
                f = frac - lz / self.TRACK
                x, _, z = self._place(f, lat + lx)
                a = abs(lat + lx)
                if i % 4 == 1 and 0.60 < frac < 0.62:
                    x, z, surf = x + 35, z + 25, 4          # kicsuszas a kavicsagyba
                elif a < half - 1.2:
                    surf = 0
                elif a < half + 0.3:
                    surf = 5 if math.sin(2 * math.pi * f * 9) > 0.2 else 0
                else:
                    surf = 2 if (f * 7) % 1 < 0.5 else 4
                ws.append((x, z, surf))
            out.append((i, ws))
        return out

    def _place(self, frac, off):
        """Pont a palyan (ivhossz szerinti kor-hanyad) `off` m oldaleltolassal (bal = +) es magassaggal."""
        u = self._u(frac)
        ax, az = self._shape(u)
        bx, bz = self._shape(u + 0.0005)
        tx, tz = bx - ax, bz - az
        ln = math.hypot(tx, tz) or 1
        return ax - tz / ln * off, self._elev(u), az + tx / ln * off

    def _prof(self, frac):
        lat = lon = 0.0
        for a, b, la, lo in self.SEGS:
            if a <= frac < b:
                w = math.sin(math.pi * (frac - a) / (b - a)) ** 0.6
                lat, lon = la * w, lo * w
        return lat, lon

    def _car(self, i, et):
        name, cls, lt, off = self.FIELD[i]
        if i == 0:
            laps, frac, lt_now, _, _ = self._me(max(0.0, et))
            return name, cls, lt_now, laps, frac
        # kis korido-ingadozas korrol korre
        prog = (et + off) / lt
        laps = int(prog)
        frac = prog - laps
        lt_now = lt * (1 + 0.004 * math.sin(laps * 1.7 + i))
        return name, cls, lt_now, laps, frac

    def telemetry(self):
        et = self._et()
        name, cls, lt, laps, frac = self._car(0, et)
        lat, lon = self._prof(frac)
        lat += (math.sin(et * 23) * 0.04)
        lon += (math.cos(et * 19) * 0.04)
        _, _, _, v_ms, mode = self._me(et)
        spd = v_ms * 3.6
        brake, thr, abs_on, tc_on = self._extra
        lon = {0: brake * self.DEC / G, 1: 0.1, 2: -self.ACC / G * thr, 3: -0.05}[mode] + math.cos(et * 19) * 0.04
        # auto-egyensuly (demo): kanyaronkent mas jelleg; fekezve tolja az eleje, gazra kicsit a hatulja
        arb_r = 1 + 2 * ((laps // 4) % 2)              # demo: 4 koronkent valtozik a hatso stabilizator
        char = 0.7 * math.sin(frac * 2 * math.pi * 3 + 0.6) + 0.25 - 0.12 * (arb_r - 1)
        bal = (char + (0.5 * brake if brake > 0.1 else 0.0) - (0.9 * thr if thr > 0.6 else 0.0)) * min(1.0, abs(lat) / 1.2)
        bal += 0.15 * math.sin(et * 7.3) + 0.1 * math.sin(laps * 2.1)
        fuel = 100 - 2.92 * (et / lt) - 0.0
        ve = 1.0 - 0.0381 * (et / lt)
        wear = [0.0062 * (et / lt) * k for k in (1.0, 0.95, 1.12, 1.0)]
        px, py, pz = self._place(frac, 3.0 * math.sin(2 * math.pi * frac * 5))   # sajat versenyiv
        # minden 3. korben a 0.45-0.47 szakaszon a sajat auto kicsuszik (fu): az a kor nem szamit
        off = laps % 3 == 2 and 0.45 < frac < 0.47
        if off:
            px, pz = px + 18, pz + 12
        tw = []
        for k in range(4):
            base = 86 + 6 * math.sin(et / 9 + k) + (4 if k == 2 else 0)
            tw.append({"brakeT": 420 + 250 * brake + 30 * math.sin(et / 3 + k), "press": 171.5 + k * 0.6,
                       "wear": 1 - wear[k], "flat": False, "carcass": base - 4 + min(0, (et - 30) / 4),
                       "optimal": 88.0, "surf": [base + 4, base + 1, base - 2], "inner": [base] * 3,
                       "surface": 2 if off else 0})
        return {
            "lap": laps + 1, "et": et, "lapStart": et - frac * lt, "gear": max(2, min(6, round(spd / 42))),
            "rpm": 5200 + 2300 * abs(math.sin(et * 1.3)), "water": 88.0, "oil": 102.0,
            "thr": thr, "brk": brake, "steer": lat / 2,
            "fuel": fuel, "maxrpm": 7800.0, "overheat": False, "fuelCap": 100.0, "rbb": 0.455,
            "delta": 0.35 * math.sin(frac * math.pi * 2 + laps) - 0.05,
            "lapInvalid": False, "absOn": abs_on, "tcOn": tc_on, "limiter": False,
            "tc": 5, "tcMax": 11, "tcSlip": 4, "tcSlipMax": 11, "tcCut": 3, "tcCutMax": 11,
            "abs": 6, "absMax": 11, "map": 2, "mapMax": 5, "mig": 3, "migMax": 7,
            "arbF": 18, "arbFMax": 30, "arbR": arb_r, "arbRMax": 30, "tlSteps": 3, "regen": 0.0, "soc": 0.0,
            "ve": ve, "gapCarAhead": 1.8, "gapCarBehind": 0.9,
            "gapPlaceAhead": 1.4 + 0.1 * math.sin(et / 40), "gapPlaceBehind": 0.8 + 0.3 * math.sin(et / 33),
            "car": "TF Sport #33 Corvette Z06 GT3.R", "track": "Portimão", "model": "Corvette Z06 GT3.R",
            "cmpF": "Medium", "cmpR": "Medium", "acc": (lat * G, 0.0, lon * G), "spd": spd,
            "clsId": 6, "dents": [0, 0, 1, 0, 0, 0, 0, 0], "wheels": tw, "pos": (px, py, pz),
            "bal": bal if spd > 40 else None, "yaw": 0.0,
        }

    def scoring(self):
        et = self._et()
        vehs = []
        progs = []
        for i in range(len(self.FIELD)):
            name, cls, lt, laps, frac = self._car(i, et)
            progs.append(laps + frac)
            bl = self.FIELD[i][2] * 0.996
            vehs.append({
                "id": i, "laps": laps, "sector": 1 if frac < 0.36 else (2 if frac < 0.71 else 0),
                "finish": 0, "lapDist": frac * self.TRACK,
                "bestS1": bl * 0.355, "bestS2": bl * 0.71, "bestLap": bl,
                "lastS1": lt * 0.357, "lastS2": lt * 0.712, "lastLap": lt,
                "curS1": lt * 0.357 if frac >= 0.36 else 0.0, "curS2": lt * 0.712 if frac >= 0.71 else 0.0,
                "stops": 0, "penalties": 0, "isPlayer": i == 0, "control": 0 if i == 0 else 1,
                "inPits": False, "place": 0, "behindNext": 0.0, "lapsBehindNext": 0, "behindLeader": 0.0,
                "lapsBehindLeader": 0, "pitState": 0, "timeIntoLap": frac * lt, "estLap": lt,
                "flag": 0, "bestLapS1": bl * 0.355, "bestLapS2": bl * 0.71,
                "driver": name, "vehicle": f"{cls} #{10 + i * 7}", "cls": cls, "spd": self.TRACK / lt,
                "x": 0.0, "y": 0.0, "z": 0.0})
            # mindenki mas versenyivet hasznal (oldaleltolas a palya szelessegen belul)
            lx, ly, lz = self._place(frac, ((i % 5) - 2) * 1.3 + 2.2 * math.sin(2 * math.pi * frac * 7 + i))
            if i == 0 and self._over(et - 20):
                vehs[-1]["inPits"], vehs[-1]["pitState"] = True, 5     # teszt: a futam vege utan beall
            if i % 4 == 1 and 0.60 < frac < 0.62:
                lx, lz = lx + 35, lz + 25            # kicsuszas
            vehs[-1]["x"], vehs[-1]["y"], vehs[-1]["z"] = lx, ly, lz
            # a jatek "kozepvonalahoz" kepesti oldalhelyzet es a palyaszel azon az oldalon (mint az LMU-ban;
            # itt szandekosan ellentetes elojellel, hogy az elojel-felismerest is tesztelje)
            lat = ((i % 5) - 2) * 1.3 + 2.2 * math.sin(2 * math.pi * frac * 7 + i)
            half = 6.0 + 2.5 * math.sin(2 * math.pi * frac * 3)
            vehs[-1]["pathLat"], vehs[-1]["edge"] = -lat, -half if lat >= 0 else half
            # box utca a celegyenes mellett: minden 5. auto minden 2. korben azon jon, limiterrel,
            # es (mint a valodi tavoli autoknal) az mInPits/pitState sem jelzi
            if i % 5 == 3 and laps % 2 == 0 and (frac > 0.97 or frac < 0.03):
                uu = self._u(frac)
                ax, az = self._shape(uu)
                bx, bz = self._shape(uu + 0.001)
                nx, nz = -(bz - az), bx - ax
                nl = math.hypot(nx, nz) or 1
                vehs[-1]["x"], vehs[-1]["z"] = ax + nx / nl * 22, az + nz / nl * 22
                vehs[-1]["spd"] = 22.0
        for place, i in enumerate(sorted(range(len(vehs)), key=lambda k: -progs[k]), 1):
            vehs[i]["place"] = place
        return {"session": 10, "curET": et, "endET": self.race_len, "maxLaps": 2147483647,
                "lapDist": self.TRACK, "numVeh": len(vehs), "phase": 8 if self._over(et) else 5, "yellow": 0, "inRealtime": True,
                "cloud": 0.4, "rain": 0.0, "air": 21.5, "trackT": 31.0 - et / 600, "wetMin": 0.0,
                "wetMax": 0.0, "wetAvg": 0.0, "timeLeft": max(0.0, self.race_len - et), "grip": 2,
                "tlPerPen": 12, "tlPerPoint": 3, "track": "Portimão",
                "sectorFlag": [11, 2 if (et % 240) < 25 else 11, 11], "vehs": vehs}


# ------------------------------------------------------------------------------
# mSectorFlag LMU-ban (a sajat zaszlo_debug naplonk alapjan, 2026-12-05): 11 = normal,
# futam kozben 1 (gyakori) es 3 (ritka) = helyi sarga; 2 csak session elott/utan fordul elo.
SECTOR_YELLOW = (1, 3)
NUM_RE = re.compile(r"#\s?(\d{1,3})")


def car_number(vehicle):
    m = NUM_RE.search(vehicle or "")
    return m.group(1) if m else ""


def class_rank(name):
    """Kisebb = gyorsabb osztaly (tobbosztalyos forgalomhoz)."""
    n = (name or "").lower()
    if "hyper" in n or "lmh" in n or "lmdh" in n:
        return 0
    if "lmp2" in n:
        return 2
    if "lmp3" in n:
        return 3
    if "gte" in n:
        return 4
    if "gt3" in n:
        return 5
    return 9


def class_tag(name):
    r = class_rank(name)
    return {0: "HY", 2: "P2", 3: "P3", 4: "GTE", 5: "GT3"}.get(r, (name or "?")[:4].upper())


def ve_pct(v):
    """A VE erteket szazalekra hozza (0-1 tort vagy mar szazalek)."""
    if v is None:
        return None
    return v * 100 if v <= 1.5 else v


def wrap(x, period):
    if period <= 0:
        return x
    return (x + period / 2) % period - period / 2


def avg(xs):
    xs = [x for x in xs if x is not None]
    return sum(xs) / len(xs) if xs else None


class RaceModel:
    """Korkovetes, strategia, korlista es CSV-naplo."""

    def __init__(self):
        self.reset(None)

    def reset(self, key):
        self.key = key
        self.strategy_cache = None
        self.laps = []
        self.snap = None          # allapot az aktualis kor elejen
        self.flags = {}           # a kor kozben gyujtott jelzesek
        self.bal = [[0.0, 0] for _ in range(PHASES)]   # a kor egyensulya fazisonkent (osszeg, db)
        self.pending = []         # [(esedekes, rekord)] - korido a scoringbol kesve jon
        self.last_tlap = None
        self.csv_path = None
        self.gap_hist = {}
        self.laps_version = 0

    # --- a gyors ciklusbol hivva (90 Hz)
    def on_telemetry(self, t, sc_me, phase):
        f = self.flags
        if t["lapInvalid"]:
            f["invalid"] = True
        if phase == 6:
            f["yellow"] = True
        if sc_me and sc_me.get("inPits"):
            f["pit"] = True
        bal = t.get("bal")
        acc = t.get("acc")
        if bal is not None and acc and abs(acc[0]) >= BAL_G * G:
            ph = self.bal[bal_phase(t.get("brk", 0.0), t.get("thr", 0.0))]
            ph[0] += bal
            ph[1] += 1
        if self.last_tlap is None:
            self.last_tlap = t["lap"]
            self.snap = None      # kor kozben kapcsolodtunk: ez a kor nem teljes
            return
        if t["lap"] == self.last_tlap:
            return
        new_snap = self.make_snap(t)
        if t["lap"] > self.last_tlap and self.snap is not None:
            rec = self.lap_record(self.snap, new_snap, t)
            self.pending.append((time.time() + 1.5, rec))
        elif t["lap"] > self.last_tlap:
            self.pending.append((time.time() + 1.5, {"partial": True, **self.settings(t)}))
        self.last_tlap = t["lap"]
        self.snap = new_snap
        self.flags = {"pit": bool(sc_me and sc_me.get("inPits"))}
        self.bal = [[0.0, 0] for _ in range(PHASES)]

    @staticmethod
    def make_snap(t):
        return {"fuel": t["fuel"], "ve": ve_pct(t["ve"]), "wear": [w["wear"] for w in t["wheels"]],
                "et": t["et"]}

    @staticmethod
    def settings(t):
        return {"bb": round((1 - t["rbb"]) * 100, 1) if 0 < t["rbb"] < 1 else None,
                "tc": t["tc"], "tcSlip": t.get("tcSlip"), "tcCut": t.get("tcCut"), "abs": t["abs"],
                "map": t["map"], "mig": t["mig"], "arbF": t.get("arbF"), "arbR": t.get("arbR")}

    def lap_record(self, a, b, t):
        rec = {"meas": round(b["et"] - a["et"], 3),   # a telemetriabol mert koridő (tartalek)
               "fuel_used": a["fuel"] - b["fuel"], "fuel_left": b["fuel"],
               "ve_used": (a["ve"] - b["ve"]) if a["ve"] is not None else None, "ve_left": b["ve"],
               "wear_used": [(wa - wb) * 100 for wa, wb in zip(a["wear"], b["wear"])],
               "wear_left": [w * 100 for w in b["wear"]],
               "press": [round(w["press"], 1) for w in t["wheels"]],
               "carcass": [round(w["carcass"], 1) for w in t["wheels"]],
               "bal": [round(s / c, 2) if c >= 30 else None for s, c in self.bal],
               **self.settings(t), **self.flags}
        if all(w["press"] == 0 for w in t["wheels"]):
            rec["pit"] = True           # garazs / ujraindulas: nincs ervenyes adat
        if rec["fuel_used"] < -0.5 or (rec["ve_used"] or 0) < -1:
            rec["refuel"] = True        # tankolas volt a korben
            rec["pit"] = True
        return rec

    # --- a lassu ciklusbol (4 Hz): korido, helyezes, CSV
    def finalize(self, me, sc):
        now = time.time()
        done = [p for p in self.pending if p[0] <= now]
        self.pending = [p for p in self.pending if p[0] > now]
        for _, rec in done:
            rec.update({
                "n": me["laps"], "time": me["lastLap"] if me["lastLap"] > 0 else None,
                "s1": me["lastS1"] if me["lastS1"] > 0 else None,
                "s2": (me["lastS2"] - me["lastS1"]) if me["lastS2"] > 0 and me["lastS1"] > 0 else None,
                "pos": me["place"], "trackT": round(sc["trackT"], 1), "air": round(sc["air"], 1),
                "wet": round(sc["wetAvg"] * 100), "rain": round(sc["rain"] * 100),
                "clock": time.strftime("%H:%M:%S"),
            })
            if rec["time"] and rec["s1"] and rec["s2"]:
                rec["s3"] = rec["time"] - rec["s1"] - rec["s2"]
            if rec.get("time") is None:
                # ervenytelen kornel a jatek nem ad koridőt: a sajat meresunk (ervenytelennek jelolve)
                rec["invalid"] = True
                if rec.get("meas") and rec["meas"] > 10:
                    rec["time"], rec["timeMeas"] = rec["meas"], True
            self.laps.append(rec)
            self.laps_version += 1
            self.write_csv(rec, sc)

    CSV_COLS = [("kor", "n"), ("ido", "clock"), ("korido", "time"), ("s1", "s1"), ("s2", "s2"),
                ("s3", "s3"), ("helyezes", "pos"), ("uzemanyag_fogyas_l", "fuel_used"),
                ("uzemanyag_maradt_l", "fuel_left"), ("ve_fogyas_pct", "ve_used"),
                ("ve_maradt_pct", "ve_left"), ("BB", "bb"), ("TC", "tc"), ("TC_slip", "tcSlip"),
                ("TC_cut", "tcCut"), ("ABS", "abs"), ("map", "map"), ("migracio", "mig"),
                ("stab_elol", "arbF"), ("stab_hatul", "arbR"), ("palya_C", "trackT"), ("levego_C", "air"),
                ("nedvesseg_pct", "wet"), ("eso_pct", "rain"), ("box", "pit"), ("ervenytelen", "invalid"),
                ("sarga", "yellow")]
    WHEEL_COLS = ["BE", "JE", "BH", "JH"]

    no_csv = False

    def write_csv(self, rec, sc):
        if rec.get("partial") or self.no_csv:
            return
        try:
            if not self.csv_path:
                os.makedirs(LOG_DIR, exist_ok=True)
                safe = "".join(c if c.isalnum() else "_" for c in (self.key or "session"))[:80]
                self.csv_path = os.path.join(LOG_DIR, time.strftime("%Y-%m-%d_%H-%M_") + safe + ".csv")
            new = not os.path.exists(self.csv_path)
            with open(self.csv_path, "a", newline="", encoding="utf-8-sig") as f:
                w = csv.writer(f, delimiter=";")
                head = [c for c, _ in self.CSV_COLS]
                head += [f"kopas_{x}_pct" for x in self.WHEEL_COLS] + [f"gumi_maradt_{x}_pct" for x in self.WHEEL_COLS]
                head += [f"nyomas_{x}_kPa" for x in self.WHEEL_COLS] + [f"karkasz_{x}_C" for x in self.WHEEL_COLS]
                head += ["egyensuly_bemenet_fok", "egyensuly_kozep_fok", "egyensuly_kijarat_fok"]
                if new:
                    w.writerow(head)
                row = [self.fmt(rec.get(k)) for _, k in self.CSV_COLS]
                for key in ("wear_used", "wear_left", "press", "carcass"):
                    row += [self.fmt(x) for x in rec.get(key, [None] * 4)]
                row += [self.fmt(x) for x in (rec.get("bal") or [None] * 3)]
                w.writerow(row)
        except OSError:
            pass

    @staticmethod
    def fmt(v):
        """Magyar Excelhez: tizedesvesszo."""
        if v is None:
            return ""
        if isinstance(v, bool):
            return "igen" if v else ""
        if isinstance(v, float):
            return f"{v:.3f}".rstrip("0").rstrip(".").replace(".", ",")
        return str(v)

    # --- strategia
    def clean_laps(self):
        ok = [r for r in self.laps if not r.get("partial") and not r.get("pit") and not r.get("yellow")
              and r.get("time") and r.get("fuel_used", 0) > 0]
        if not ok:
            return []
        best = min(r["time"] for r in ok)
        return [r for r in ok if r["time"] < best * 1.07][-5:]

    def strategy(self, t, sc, me):
        cl = self.clean_laps()
        fpl = avg([r["fuel_used"] for r in cl])
        vpl = avg([r["ve_used"] for r in cl if r.get("ve_used") is not None])
        lap_t = avg([r["time"] for r in cl]) or (me["estLap"] if me["estLap"] > 0 else None) \
            or (me["bestLap"] if me["bestLap"] > 0 else None)
        L = sc["lapDist"]
        frac = min(1.0, max(0.0, me["lapDist"] / L)) if L > 0 else 0.0
        estimated = False
        # az elso korokban a folyamatban levo korbol becsul
        if fpl is None and self.snap and frac > 0.35:
            used = self.snap["fuel"] - t["fuel"]
            if used > 0:
                fpl, estimated = used / frac, True
            if self.snap["ve"] is not None and ve_pct(t["ve"]) is not None:
                vu = self.snap["ve"] - ve_pct(t["ve"])
                if vu > 0:
                    vpl = vu / frac
        # hatralevo korok (a mostani kor maradekaval egyutt)
        lap_race = 0 < sc["maxLaps"] < 10000
        timed = not lap_race and (sc["timeLeft"] > 0 or sc["endET"] > 0)
        time_left = sc["timeLeft"] if sc["timeLeft"] > 0 else max(0.0, sc["endET"] - sc["curET"])
        laps_to_go = None
        if timed and lap_t and time_left > 0:
            rest = time_left - (1 - frac) * lap_t
            laps_to_go = (1 - frac) + (math.ceil(rest / lap_t) if rest > 0 else 0)
        elif lap_race:
            laps_to_go = max(0.0, sc["maxLaps"] - me["laps"] - frac)
        fuel, ve = t["fuel"], ve_pct(t["ve"])
        r = {"fpl": fpl, "vpl": vpl, "lapT": lap_t, "estimated": estimated, "clean": len(cl),
             "lapsToGo": laps_to_go, "timeLeft": time_left if timed else None,
             "fuel": fuel, "fuelCap": t["fuelCap"], "ve": ve,
             "fuelLaps": fuel / fpl if fpl else None, "veLaps": ve / vpl if (vpl and ve is not None) else None}
        lims = [x for x in (r["fuelLaps"], r["veLaps"]) if x is not None]
        r["limitLaps"] = min(lims) if lims else None
        r["limitBy"] = None if not lims else ("ve" if r["veLaps"] is not None and r["veLaps"] == r["limitLaps"] else "fuel")
        r["pitBy"] = me["laps"] + frac + r["limitLaps"] if r["limitLaps"] is not None else None
        if laps_to_go is not None:
            if fpl:
                r["fuelNeed"] = laps_to_go * fpl
                r["fuelMargin"] = fuel - r["fuelNeed"]
                r["fuelSave"] = fuel / laps_to_go if laps_to_go > 0 else None
            if vpl and ve is not None:
                r["veNeed"] = laps_to_go * vpl
                r["veMargin"] = ve - r["veNeed"]
                r["veSave"] = ve / laps_to_go if laps_to_go > 0 else None
            # kiallasok (6 oras futamhoz): hany teli tank/VE kell meg
            per_stint = []
            if fpl and t["fuelCap"] > 0:
                per_stint.append(t["fuelCap"] / fpl)
            if vpl:
                per_stint.append(100 / vpl)
            if per_stint and r["limitLaps"] is not None:
                rest = laps_to_go - r["limitLaps"]
                r["stops"] = 0 if rest <= 0 else math.ceil(rest / (min(per_stint) * 0.98))
                r["stintLaps"] = min(per_stint)
                # egy kiallasnal ennyit kell tankolni, hogy beerjen (ha 1 kiallas eleg)
                if r["stops"] == 1:
                    if fpl:
                        r["addFuel"] = min(t["fuelCap"], max(0.0, rest * fpl + 0.5 * fpl))
                    if vpl:
                        r["addVe"] = min(100.0, max(0.0, rest * vpl + 0.5 * vpl))
        # gumikopas: atlag %/kor a tiszta korokbol
        wl = [r_["wear_used"] for r_ in cl if "wear_used" in r_]
        r["wearPerLap"] = [avg([x[i] for x in wl]) for i in range(4)] if wl else None
        hist = [{"n": x.get("n"), "f": x.get("fuel_used"), "v": x.get("ve_used"), "t": x.get("time"),
                 "pit": bool(x.get("pit")), "inv": bool(x.get("invalid"))}
                for x in self.laps if not x.get("partial")][-20:]
        r["hist"] = hist
        return r


# ------------------------------------------------------------------------------
class Telemetry:
    """Olvaso szal + SSE szoras a bongeszoknek + gomb API."""

    def __init__(self, on_status=None, reader=None, demo=False):
        self.reader = reader or LmuReader()
        self.model = RaceModel()
        self.model.no_csv = demo
        self._demo = None
        self.demo_lock = threading.Lock()
        self.lock = threading.Lock()
        self.clients = []
        self.on_status = on_status or (lambda ok, text: None)
        self.press_cb = None              # fn(gomb) -> None; a MIDI app adja
        self.buttons_cb = lambda: {"available": False, "items": []}
        self.state = None
        self.server = None
        self.url = None
        self.last_slow = None
        self.last_laps_sent = -1
        self.track = palya.TrackMap(persist=not demo)
        self.track_sent = -1
        self.speed_sent = (-1, 0.0)
        self.corners_sent = (-1, 0.0)
        self.surf_sent = (None, -1, 0.0)            # (palya, verzio, ido)
        self.last_surf_read = 0.0
        self.flag_raw = None
        # a legutobbi uzenet tipusonkent, a nezoi (lekerdezeses) szervernek: t -> (sorszam, json)
        self.latest = {}
        self.seq = 0
        # session-felvetel (a demot csak teszthez, REC_DEMO=1 kornyezeti valtozoval)
        self.rec = felvetel.Recorder(enabled=not demo or bool(os.environ.get("REC_DEMO")))
        atexit.register(self.rec.close)
        # session vege: a jatek jelzi (gamePhase 8), majd az auto beall a boxba / megall / letelik a levezeto kor
        self.over_t = None
        self.still_since = None
        self.ended = False
        self.end_info = None

    def summary(self):
        """Az utolso allas roviden (a menu / session vege kartyara)."""
        if not self.model.key:
            return None
        try:
            sl = json.loads(self.latest["slow"][1]) if "slow" in self.latest else {}
        except (ValueError, KeyError):
            sl = {}
        laps = [r for r in self.model.laps if r.get("time")]
        valid = [r["time"] for r in laps if not r.get("invalid") and not r.get("pit")]
        return {"pos": sl.get("pos"), "count": sl.get("count"), "clsPos": sl.get("clsPos"), "clsCount": sl.get("clsCount"),
                "cls": sl.get("clsTag") or sl.get("cls"), "lap": sl.get("lap"), "laps": len(laps),
                "best": min(valid) if valid else sl.get("bestLap"), "last": laps[-1]["time"] if laps else None,
                "track": sl.get("track"), "car": sl.get("car"), "session": self._session_name(),
                "rec": os.path.basename(self.rec.path) if self.rec.path else None}

    def _session_name(self):
        code = self.model.key.split("|")[-1] if self.model.key else ""
        return SESSION_NAMES.get(int(code), code) if code.isdigit() else code

    def state_message(self):
        m = {"t": "state", "s": self.state or "off"}
        if self.state == "ended":
            m["sum"] = self.end_info
        elif self.state == "pause":
            m["sum"] = self.summary()
        return m

    def watch_end(self, t, me, sc, now):
        """A session vegenek felismerese: gamePhase 8 utan, amikor az auto beall a boxba, megall, vagy
        letelt 4 perc (levezeto kor). Ekkor a felvetel lezarul, a tablet osszefoglalot kap."""
        if sc["phase"] != 8 or self.ended:
            if sc["phase"] != 8:
                self.over_t = self.still_since = None
            return
        if self.over_t is None:
            self.over_t = now
        self.still_since = (self.still_since or now) if t["spd"] < 2 else None
        in_pits = bool(me and (me.get("inPits") or (me.get("pitState") or 0) >= 4))
        if in_pits or (self.still_since and now - self.still_since > 5) or now - self.over_t > 240:
            self.ended = True
            self.end_info = self.summary()
            self.rec.finish()

    # --- olvasas
    def loop(self):
        lat = lon = 0.0
        last_et, last_change = None, 0.0
        last_fast = last_slow = 0.0
        last_live = time.perf_counter()
        sc, me = None, None
        prev_t = time.perf_counter()
        while True:
            time.sleep(1 / READ_HZ)
            now = time.perf_counter()
            dt, prev_t = now - prev_t, now
            try:
                t = self.reader.telemetry()
                if t is not None and now - last_slow >= 1 / SLOW_HZ:
                    sc = self.reader.scoring()
                    me = next((v for v in sc["vehs"] if v["isPlayer"]), None) if sc else None
            except OSError:
                self.reader.close()
                t = None
            if t is not None:
                if t["et"] != last_et:
                    last_et, last_change = t["et"], now
                live = now - last_change < 1.0
            else:
                live = False
            if live:
                last_live = now
            state = "live" if live else ("pause" if t is not None else "off")
            if self.ended:
                # uj session (masik palya/auto/session, vagy ujrainditott futam) -> vege az "ended" allapotnak
                fresh = live and sc and (f"{sc['track']}|{t['car']}|{sc['session']}" != self.model.key or sc["phase"] < 8
                                         and self.model.last_tlap is not None and t["lap"] < self.model.last_tlap)
                if fresh:
                    self.ended, self.over_t, self.still_since, self.end_info = False, None, None, None
                else:
                    state = "ended"
            if state != self.state:
                self.state = state
                self.on_status(state == "live", {"live": "élő adat", "pause": "szünet / menü",
                                                 "off": "nincs játék", "ended": "session vége"}[state])
            if state != "live":
                if not live and now - last_live > 20:
                    self.rec.suspend()               # hosszabb menu: a felvetel lezarul (visszateresnel folytatodik)
                if now - last_fast > 0.5:
                    last_fast = now
                    self.broadcast(self.state_message())
                continue
            if sc:
                key = f"{sc['track']}|{t['car']}|{sc['session']}"
                if key != self.model.key or (self.model.last_tlap is not None and t["lap"] < self.model.last_tlap):
                    self.model.reset(key)
                    init = [("track", dumps(self.track.message()))] if self.track.key else []
                    self.rec.key = None                       # ujrakezdett session is uj felvetel
                    self.rec.session(key, f"{sc['track']} {t['car']} {SESSION_NAMES.get(sc['session'], sc['session'])}", init)
                self.model.on_telemetry(t, me, sc["phase"])
                self.watch_end(t, me, sc, now)
                try:
                    self.track.feed_player(t, bool(me and me["inPits"]))
                except Exception as e:   # a terkep hibaja ne allitsa le az adatfolyamot
                    self.broadcast({"t": "err", "msg": "terkep: " + str(e)})
            if self.track.key and now - self.last_surf_read >= 0.05:   # talaj (fu / kavics / razoko) ~20 Hz
                self.last_surf_read = now
                try:
                    self.track.feed_surface(self.reader.wheel_contacts(), now)
                except Exception as e:
                    self.broadcast({"t": "err", "msg": "talaj: " + str(e)})
            a = min(1.0, dt / 0.07)                      # ~70 ms simitas
            lat += a * (t["acc"][0] / G - lat)           # + = bal kanyar
            lon += a * (t["acc"][2] / G - lon)           # + = fekezes
            if now - last_fast >= 1 / FAST_HZ:
                last_fast = now
                self.broadcast({
                    "t": "tel", "lat": round(lat, 3), "lon": round(lon, 3),
                    "spd": round(t["spd"], 1), "gear": t["gear"], "rpm": round(t["rpm"]),
                    "maxrpm": round(t["maxrpm"]), "thr": round(t["thr"], 3), "brk": round(t["brk"], 3),
                    "bb": round((1 - t["rbb"]) * 100, 1), "delta": round(t["delta"], 3),
                    "lapT": round(t["et"] - t["lapStart"], 2), "tcOn": t["tcOn"], "absOn": t["absOn"],
                    "car": t["car"], "track": t["track"],
                    "bin": self.track.proj_b if self.track.key else None,     # sajat szakasz a 3D nezethez
                    "s": round(self.track.own_s, 1) if self.track.key and getattr(self.track, "own_s", None) is not None else None,
                    "off": round(self.track.own_off, 2) if self.track.key and getattr(self.track, "own_off", None) is not None else None,
                })
            if sc and me and now - last_slow >= 1 / SLOW_HZ:
                last_slow = now
                try:
                    self.model.finalize(me, sc)
                    msg = self.slow_message(t, sc, me)
                    self.last_slow = msg
                    self.broadcast(msg)
                    try:
                        self.track.ensure(sc["track"], sc["lapDist"])
                        self.track.feed(sc["vehs"])
                        if self.track.version != self.track_sent:
                            self.track_sent = self.track.version
                            self.broadcast(self.track.message())
                        sv, st = self.speed_sent
                        if self.track.key and self.track.spd_ver != sv and now - st >= 0.5:
                            self.speed_sent = (self.track.spd_ver, now)
                            self.broadcast(self.track.speed_message())
                        while self.track.key and self.track.anal.new_traces:   # kor vege: a kor teljes gorbeje
                            self.broadcast(self.track.anal.new_traces.pop(0))
                        sk, sv, st = self.surf_sent
                        sver = (self.track.surf_ver, self.track.version)
                        if self.track.key and (sk != self.track.key or (sver != sv and now - st >= 10)):
                            self.surf_sent = (self.track.key, sver, now)
                            self.broadcast(self.track.surf_message())
                        cv, ct = self.corners_sent
                        if self.track.key and self.track.anal.ver != cv and now - ct >= 1.0:
                            self.corners_sent = (self.track.anal.ver, now)
                            self.broadcast(self.track.corners_message())
                    except Exception as e:
                        self.broadcast({"t": "err", "msg": "terkep: " + str(e)})
                    self.log_flags(sc)
                    if self.model.laps_version != self.last_laps_sent:
                        self.last_laps_sent = self.model.laps_version
                        self.broadcast(self.laps_message())
                except Exception as e:  # egy rossz keret ne allitsa le a szalat
                    self.broadcast({"t": "err", "msg": str(e)})

    def log_flags(self, sc):
        """A szektorzaszlok nyers erteket naplozza valtozaskor (kalibralashoz)."""
        raw = (tuple(sc["sectorFlag"]), sc["yellow"], sc["phase"])
        if raw == self.flag_raw or self.model.no_csv:
            return
        self.flag_raw = raw
        try:
            os.makedirs(LOG_DIR, exist_ok=True)
            with open(os.path.join(LOG_DIR, "zaszlo_debug.txt"), "a", encoding="utf-8") as f:
                f.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')}  {sc['track']}  sectorFlag={list(raw[0])}"
                        f"  yellowFlagState={raw[1]}  gamePhase={raw[2]}\n")
        except OSError:
            pass

    def laps_message(self):
        m = self.model
        return {"t": "laps", "laps": [r for r in m.laps if not r.get("partial")],
                "file": os.path.basename(m.csv_path) if m.csv_path else None}

    def slow_message(self, t, sc, me):
        m = self.model
        vehs = sc["vehs"]
        my_cls = me["cls"]
        same = [v for v in vehs if v["cls"] == my_cls]
        cls_pos = 1 + sum(1 for v in same if 0 < v["place"] < me["place"])
        # --- szektorok
        def best_of(vals):
            vals = [x for x in vals if x and x > 0]
            return min(vals) if vals else None
        own_s3 = [r.get("s3") for r in m.laps if r.get("s3") and not r.get("invalid")]
        if me["bestLap"] > 0 and me["bestLapS2"] > 0:
            own_s3.append(me["bestLap"] - me["bestLapS2"])
        sectors = {
            "cur": [me["curS1"] if me["curS1"] > 0 and me["sector"] != 1 else None,
                    (me["curS2"] - me["curS1"]) if me["curS2"] > 0 and me["sector"] == 0 else None],
            "last": [me["lastS1"] if me["lastS1"] > 0 else None,
                     me["lastS2"] - me["lastS1"] if me["lastS2"] > 0 and me["lastS1"] > 0 else None,
                     me["lastLap"] - me["lastS2"] if me["lastLap"] > 0 and me["lastS2"] > 0 else None],
            "best": [me["bestS1"] if me["bestS1"] > 0 else None,
                     me["bestS2"] - me["bestS1"] if me["bestS2"] > 0 and me["bestS1"] > 0 else None,
                     best_of(own_s3)],
            "cls": [best_of([v["bestS1"] for v in same]),
                    best_of([v["bestS2"] - v["bestS1"] for v in same if v["bestS2"] > 0 and v["bestS1"] > 0]),
                    best_of([v["bestLap"] - v["bestLapS2"] for v in same if v["bestLap"] > 0 and v["bestLapS2"] > 0])],
            "curSector": {1: 1, 2: 2, 0: 3}.get(me["sector"], 1),
        }
        # --- relativ (palyan elottem / mogottem)
        L = sc["lapDist"]
        est = me["estLap"] if me["estLap"] > 0 else (me["bestLap"] if me["bestLap"] > 0 else 120.0)
        my_rank = class_rank(my_cls)
        rel, alerts = [], []
        for v in vehs:
            if v["isPlayer"] or v["finish"] >= 2 or v["control"] < 0:
                continue
            dt_ = wrap(v["timeIntoLap"] - me["timeIntoLap"], est)
            dd = wrap(v["lapDist"] - me["lapDist"], L) if L > 0 else 0
            lapdiff = 0
            if L > 0:
                lapdiff = round(((v["laps"] + v["lapDist"] / L) - (me["laps"] + me["lapDist"] / L)) - dd / L)
            item = {"place": v["place"], "name": v["driver"], "cls": class_tag(v["cls"]),
                    "rank": class_rank(v["cls"]), "gap": round(dt_, 1), "lapdiff": lapdiff,
                    "pit": v["inPits"], "same": v["cls"] == my_cls}
            rel.append(item)
            if dt_ < 0 and -dt_ < 6 and item["rank"] < my_rank and not v["inPits"]:
                alerts.append({"cls": item["cls"], "gap": round(-dt_, 1), "name": v["driver"]})
        ahead = sorted([r for r in rel if r["gap"] >= 0], key=lambda r: r["gap"])[:4]
        behind = sorted([r for r in rel if r["gap"] < 0], key=lambda r: -r["gap"])[:4]
        alerts.sort(key=lambda a_: a_["gap"])
        # --- idokulonbseg trend (koronkent)
        gh = m.gap_hist
        lapno = me["laps"]
        if gh.get("lap") != lapno:
            gh["prev"] = gh.get("cur")
            gh["lap"] = lapno
            gh["cur"] = (t["gapPlaceAhead"], t["gapPlaceBehind"])
        trend = None
        if gh.get("prev"):
            trend = [round(t["gapPlaceAhead"] - gh["prev"][0], 2), round(t["gapPlaceBehind"] - gh["prev"][1], 2)]
        # --- zaszlok
        flags = {"phase": sc["phase"], "fcy": sc["phase"] == 6, "yellowState": sc["yellow"],
                 "sectorYellow": [sc["phase"] == 5 and f in SECTOR_YELLOW for f in sc["sectorFlag"]],
                 "blue": me["flag"] == 6,
                 "sectorRaw": sc["sectorFlag"],
                 "pitState": me["pitState"], "inPits": me["inPits"]}
        per_point = sc["tlPerPoint"] or 1
        wheels = []
        for w, wpl in zip(t["wheels"], (m.strategy_cache or {}).get("wearPerLap") or [None] * 4):
            wheels.append({"surf": [round(x, 1) for x in w["surf"]], "carcass": round(w["carcass"], 1),
                           "press": round(w["press"], 1), "wear": round(w["wear"] * 100, 1),
                           "brake": round(w["brakeT"], 0), "opt": round(w["optimal"], 1),
                           "flat": w["flat"], "wpl": wpl})
        cars = []
        for v in vehs:
            if v["control"] < 0 or v["finish"] >= 2 and v["inPits"]:
                continue
            fl = (1 if v["isPlayer"] else 0) | (2 if v["inPits"] else 0) | (4 if v["cls"] == my_cls else 0)
            cars.append([v["id"], round(v["lapDist"], 1), round(v["spd"], 1), round(v["x"], 1), round(v["z"], 1),
                         v["place"], class_tag(v["cls"]), car_number(v["vehicle"]), fl])
        strat = m.strategy(t, sc, me)
        m.strategy_cache = strat
        return {
            "t": "slow",
            "car": t["car"], "model": t["model"], "track": sc["track"], "cls": my_cls,
            "clsTag": class_tag(my_cls), "session": sc["session"], "lap": me["laps"] + 1,
            "pos": me["place"], "clsPos": cls_pos, "clsCount": len(same), "count": len(vehs),
            "stops": me["stops"], "penalties": me["penalties"],
            "lastLap": me["lastLap"] if me["lastLap"] > 0 else None,
            "bestLap": me["bestLap"] if me["bestLap"] > 0 else None,
            "sectors": sectors, "ahead": ahead, "behind": behind, "alerts": alerts[:2],
            "gapAhead": t["gapPlaceAhead"], "gapBehind": t["gapPlaceBehind"], "gapTrend": trend,
            "flags": flags,
            "tl": {"points": t["tlSteps"] / per_point, "perPenalty": (sc["tlPerPen"] or 0) / per_point},
            "elec": {"tc": [t["tc"], t["tcMax"]], "slip": [t["tcSlip"], t["tcSlipMax"]],
                     "cut": [t["tcCut"], t["tcCutMax"]], "abs": [t["abs"], t["absMax"]],
                     "map": [t["map"], t["mapMax"]], "mig": [t["mig"], t["migMax"]],
                     "arbF": [t["arbF"], t["arbFMax"]], "arbR": [t["arbR"], t["arbRMax"]],
                     "bb": round((1 - t["rbb"]) * 100, 1), "limiter": t["limiter"]},
            "wheels": wheels, "cmp": [t["cmpF"], t["cmpR"]],
            "engine": {"water": round(t["water"], 1), "oil": round(t["oil"], 1), "overheat": t["overheat"],
                       "dents": t["dents"]},
            "weather": {"air": round(sc["air"], 1), "track": round(sc["trackT"], 1),
                        "rain": round(sc["rain"] * 100), "cloud": round(sc["cloud"] * 100),
                        "wetAvg": round(sc["wetAvg"] * 100), "wetMin": round(sc["wetMin"] * 100),
                        "wetMax": round(sc["wetMax"] * 100), "grip": sc["grip"]},
            "strat": strat, "cars": cars,
        }

    def snapshot(self, since):
        """A `since` sorszam ota valtozott uzenetek (tipusonkent a legujabb)."""
        with self.lock:
            msgs = sorted((seq, m) for seq, m in self.latest.values() if seq > since)
            return self.seq, [m for _, m in msgs]

    def tablet_count(self):
        with self.lock:
            return len(self.clients)

    def demo(self):
        """Kulon, szimulalt peldany a ?demo-hoz (elso keresre indul)."""
        with self.demo_lock:
            if self._demo is None:
                self._demo = Telemetry(reader=FakeReader(), demo=True)
                threading.Thread(target=self._demo.loop, daemon=True).start()
            return self._demo

    def broadcast(self, obj):
        msg = dumps(obj)
        with self.lock:
            self.seq += 1
            self.latest[obj.get("t")] = (self.seq, msg)
            if self.state == "live":
                self.rec.add(obj.get("t"), msg, obj=obj)
            for q in self.clients:
                if q.qsize() < 40:   # lassu kliens: inkabb eldobjuk
                    q.put(msg)

    # --- webszerver
    def start(self, port=PORT):
        tel = self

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
                if path == "/stream":
                    return self.stream()
                if path == "/api/buttons":
                    return self.send_json(tel.buttons_cb())
                if path in ("/api/traces", "/api/trace"):
                    return self.traces(path)
                if path == "/api/recs":
                    return self.send_json({"recs": felvetel.listing(tel.rec.path if tel.rec.f else None, tel.rec.t)})
                name = "index.html" if path == "/" else path.lstrip("/")
                full = os.path.normpath(os.path.join(UI_DIR, name))
                if not full.startswith(UI_DIR) or not os.path.isfile(full):
                    self.send_error(404)
                    return
                with open(full, "rb") as f:
                    body = f.read()
                types = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
                         ".js": "application/javascript; charset=utf-8", ".svg": "image/svg+xml"}
                self.send_response(200)
                self.send_header("Content-Type", types.get(os.path.splitext(full)[1], "application/octet-stream"))
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(body)

            def do_POST(self):
                if self.path == "/api/map-reset":       # csak a helyi halozatrol (a nezoi szerveren nincs)
                    tel.track.relearn()
                    return self.send_json({"ok": True})
                if self.path != "/api/press":
                    return self.send_error(404)
                try:
                    n = int(self.headers.get("Content-Length", 0))
                    body = json.loads(self.rfile.read(min(n, 1000)).decode("utf-8") or "{}")
                    btn = int(body["gomb"])
                except (ValueError, KeyError, TypeError):
                    return self.send_json({"ok": False, "error": "hibás kérés"}, 400)
                cfg = tel.buttons_cb()
                allowed = {b for it in cfg.get("items", []) for b in it.get("gombok", [])}
                if not cfg.get("available") or not tel.press_cb:
                    return self.send_json({"ok": False, "error": "A gombokhoz a MIDI appot kell futtatni."}, 503)
                if btn not in allowed:
                    return self.send_json({"ok": False, "error": "ismeretlen gomb"}, 400)
                ok = tel.press_cb(btn)
                return self.send_json({"ok": bool(ok) if ok is not None else True})

            def traces(self, path):
                """Korgorbek: lista vagy egy kor; elo sessionbol, vagy ?rec=<felvetel> eseten a felvetelbol."""
                qs = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
                rec = qs.get("rec", [None])[0]
                anal = tel.track.anal if tel.track.key else None
                if path == "/api/traces":
                    if rec:
                        return self.send_json({"traces": felvetel.trace_list(rec), "corners": felvetel.corners_of(rec)})
                    cs = tel.track.corners_message().get("corners", []) if anal else []
                    return self.send_json({"traces": anal.trace_list() if anal else [],
                                           "corners": [{k: x.get(k) for k in ("k", "apex", "from", "to")} for x in cs]})
                try:
                    tid = int(qs.get("id", ["0"])[0])
                except ValueError:
                    return self.send_error(400)
                js = felvetel.trace_json(rec, tid) if rec else (anal.trace_json(tid) if anal else None)
                if js is None:
                    return self.send_error(404)
                body = js.encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(body)

            def playback(self, qs):
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream; charset=utf-8")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Connection", "keep-alive")
                self.end_headers()

                def write(js):
                    self.wfile.write(f"data: {js}\n\n".encode("utf-8"))
                    self.wfile.flush()
                try:
                    num = lambda k, d: float(qs.get(k, [d])[0])
                    felvetel.play(write, qs["rec"][0], num("t", 0), num("speed", 1), qs.get("paused", ["0"])[0] == "1")
                except (BrokenPipeError, ConnectionError, OSError, ValueError):
                    pass

            def stream(self):
                qs = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
                if "rec" in qs:
                    return self.playback(qs)
                src = tel.demo() if "demo" in self.path else tel
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream; charset=utf-8")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Connection", "keep-alive")
                self.end_headers()
                q = queue.Queue()
                q.put(dumps(src.state_message()))
                if src.last_slow and src.state == "live":
                    q.put(dumps(src.last_slow))
                q.put(dumps(src.laps_message()))
                if src.track.key:
                    q.put(dumps(src.track.message()))
                    q.put(dumps(src.track.speed_message()))
                    q.put(dumps(src.track.corners_message()))
                    q.put(dumps(src.track.surf_message()))
                with src.lock:
                    src.clients.append(q)
                try:
                    while True:
                        try:
                            chunk = f"data: {q.get(timeout=5)}\n\n"
                        except queue.Empty:
                            chunk = ": ping\n\n"
                        self.wfile.write(chunk.encode("utf-8"))
                        self.wfile.flush()
                except (BrokenPipeError, ConnectionError, OSError):
                    pass
                finally:
                    with src.lock:
                        if q in src.clients:
                            src.clients.remove(q)

        self.server = ThreadingHTTPServer(("0.0.0.0", port), Handler)
        self.server.daemon_threads = True
        self.url = f"http://{lan_ip()}:{port}/"
        threading.Thread(target=self.loop, daemon=True).start()
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        return self.url


def _clean(o):
    """NaN/Inf -> None, hogy a bongeszo JSON.parse-a ne alljon meg."""
    if isinstance(o, float):
        return o if math.isfinite(o) else None
    if isinstance(o, dict):
        return {k: _clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [_clean(v) for v in o]
    return o


def dumps(obj):
    return json.dumps(_clean(obj), ensure_ascii=False, default=str)


def lan_ip():
    """A gep helyi halozati IP-je (csomagot nem kuld)."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("10.255.255.255", 1))
            return s.getsockname()[0]
    except OSError:
        pass
    try:
        return socket.gethostbyname(socket.gethostname())
    except OSError:
        return "127.0.0.1"


if __name__ == "__main__":
    # hibakereseshez: csak kijelzo, gombok nelkul (rendes inditas: LMU_Tablet.pyw)
    tel = Telemetry(on_status=lambda ok, text: print(time.strftime("%H:%M:%S"), "LMU:", text))
    print("Kijelzo: " + tel.start() + "   (Ctrl+C: kilepes)")
    try:
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        pass
