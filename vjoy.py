"""vJoy virtualis joystick gombjainak kezelese (vJoyInterface.dll, ctypes)."""
import ctypes
import os

_STATUS = {0: "sajat", 1: "szabad", 2: "foglalt (mas program hasznalja)",
           3: "nincs ilyen eszkoz", 4: "ismeretlen"}


class VJoy:
    def __init__(self, dll_path, device_id=1):
        if not os.path.exists(dll_path):
            raise FileNotFoundError(
                f"Nem talalhato a vJoy: {dll_path}\n"
                "Telepitsd a vJoy-t, vagy javitsd az utvonalat a beallitasok.ini-ben."
            )
        self._dll = ctypes.WinDLL(dll_path)
        self._id = device_id
        self._dll.SetBtn.argtypes = [ctypes.c_int, ctypes.c_uint, ctypes.c_ubyte]
        if not self._dll.vJoyEnabled():
            raise OSError("A vJoy telepitve van, de nincs engedelyezve (Configure vJoy).")
        status = self._dll.GetVJDStatus(device_id)
        if status not in (0, 1):
            raise OSError(
                f"A vJoy {device_id}. eszkoz allapota: {_STATUS.get(status, status)}"
            )
        if not self._dll.AcquireVJD(device_id):
            dll_ver, drv_ver = ctypes.c_ushort(), ctypes.c_ushort()
            match = self._dll.DriverMatch(ctypes.byref(dll_ver), ctypes.byref(drv_ver))
            raise OSError(
                f"A vJoy {device_id}. eszkozt nem sikerult lefoglalni.\n"
                f"  Allapot elotte: {_STATUS.get(status, status)}\n"
                f"  DLL verzio: {dll_ver.value:X}, driver verzio: {drv_ver.value:X}, "
                f"egyezik: {'igen' if match else 'NEM'}\n"
                f"  Gombok szama az eszkozon: {self._dll.GetVJDButtonNumber(device_id)}"
            )

    def button_count(self):
        return self._dll.GetVJDButtonNumber(self._id)

    def set_button(self, number, pressed):
        self._dll.SetBtn(1 if pressed else 0, self._id, number)

    def close(self):
        self._dll.RelinquishVJD(self._id)
