"""SimRacing MIDI kontroller inditasa (a program a midi\ mappaban van).

Dupla kattintas: MIDI (AKAI MPK Mini) tekerok/padek -> vJoy gombok.
"""
import os
import runpy
import sys

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "midi")
sys.path.insert(0, HERE)
os.chdir(HERE)
runpy.run_path(os.path.join(HERE, "main.py"), run_name="__main__")
