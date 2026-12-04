"""Kiirja, mit kuld a MIDI kontroller. Kilepes: Ctrl+C."""
import queue
import sys

import midi_in

try:
    sys.stdout.reconfigure(errors="replace")
except Exception:
    pass

names = midi_in.list_inputs()
if not names:
    print("Nem talalhato MIDI bemenet. Be van dugva a kontroller?")
    sys.exit(1)

print("MIDI bemenetek:")
for i, name in enumerate(names):
    print(f"  {i}: {name}")

dev = midi_in.find_input("MPK")
if dev is None:
    dev = 0
print(f"\nFigyelt eszkoz: {names[dev]}")
print("Tekerd a tekeroket (lassan jobbra, aztan balra). Kilepes: Ctrl+C\n")

port = midi_in.MidiIn(dev)
try:
    while True:
        try:
            status, d1, d2 = port.messages.get(timeout=0.2)
        except queue.Empty:
            continue
        kind = status & 0xF0
        ch = (status & 0x0F) + 1
        if kind == 0xB0:
            print(f"CC     csatorna={ch:2d}  szam={d1:3d}  ertek={d2:3d}")
        elif kind == 0x90:
            print(f"NoteOn csatorna={ch:2d}  hang={d1:3d}  ero={d2:3d}")
        elif kind == 0x80:
            print(f"NoteOff csatorna={ch:2d} hang={d1:3d}")
        else:
            print(f"Egyeb  status=0x{status:02X}  {d1:3d}  {d2:3d}")
except KeyboardInterrupt:
    pass
finally:
    port.close()
