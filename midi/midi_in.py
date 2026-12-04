"""MIDI bemenet Windows alatt, kulso csomag nelkul (winmm.dll, ctypes)."""
import ctypes
import ctypes.wintypes as wt
import queue

_winmm = ctypes.WinDLL("winmm")
_DWORD_PTR = ctypes.c_size_t
_CALLBACK_FUNCTION = 0x00030000
_MIM_DATA = 0x3C3


class _MIDIINCAPSW(ctypes.Structure):
    _fields_ = [
        ("wMid", wt.WORD),
        ("wPid", wt.WORD),
        ("vDriverVersion", wt.UINT),
        ("szPname", wt.WCHAR * 32),
        ("dwSupport", wt.DWORD),
    ]


_MidiInProc = ctypes.WINFUNCTYPE(
    None, wt.HANDLE, wt.UINT, _DWORD_PTR, _DWORD_PTR, _DWORD_PTR
)

_winmm.midiInGetNumDevs.restype = wt.UINT
_winmm.midiInGetDevCapsW.argtypes = [_DWORD_PTR, ctypes.POINTER(_MIDIINCAPSW), wt.UINT]
_winmm.midiInOpen.argtypes = [
    ctypes.POINTER(wt.HANDLE), wt.UINT, _MidiInProc, _DWORD_PTR, wt.DWORD
]
_winmm.midiInStart.argtypes = [wt.HANDLE]
_winmm.midiInStop.argtypes = [wt.HANDLE]
_winmm.midiInClose.argtypes = [wt.HANDLE]


def list_inputs():
    """Visszaadja a MIDI bemenetek neveit (index = eszkozazonosito)."""
    names = []
    for i in range(_winmm.midiInGetNumDevs()):
        caps = _MIDIINCAPSW()
        if _winmm.midiInGetDevCapsW(i, ctypes.byref(caps), ctypes.sizeof(caps)) == 0:
            names.append(caps.szPname)
        else:
            names.append("?")
    return names


def find_input(name_part):
    """Az elso eszkoz indexe, aminek a neveben szerepel a szoveg; kulonben None."""
    for i, name in enumerate(list_inputs()):
        if name_part.lower() in name.lower():
            return i
    return None


class MidiIn:
    """Megnyit egy MIDI bemenetet; az uzenetek a .messages sorba kerulnek
    (status, data1, data2) harmasokkent."""

    def __init__(self, device_id):
        self.messages = queue.Queue()
        self._handle = wt.HANDLE()
        self._proc = _MidiInProc(self._callback)  # referencia megtartasa
        err = _winmm.midiInOpen(
            ctypes.byref(self._handle), device_id, self._proc, 0, _CALLBACK_FUNCTION
        )
        if err:
            raise OSError(
                f"A MIDI eszkoz megnyitasa nem sikerult (hibakod {err}). "
                "Lehet, hogy egy masik program hasznalja."
            )
        _winmm.midiInStart(self._handle)

    def _callback(self, handle, msg, instance, param1, param2):
        if msg == _MIM_DATA:
            self.messages.put(
                (param1 & 0xFF, (param1 >> 8) & 0xFF, (param1 >> 16) & 0xFF)
            )

    def close(self):
        if self._handle:
            _winmm.midiInStop(self._handle)
            _winmm.midiInClose(self._handle)
            self._handle = wt.HANDLE()
