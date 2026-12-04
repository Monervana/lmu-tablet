"""LMU Tablet inditasa (a program a tablet\ mappaban van).

Dupla kattintas: verseny-kijelzo a tabletre (http://<PC IP>:8397/) + erintogombok
(vJoy). A PC-n egy kis allapotablak nyilik; bezarasakor a program kilep.
"""
import os
import runpy
import sys

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "tablet")
sys.path.insert(0, HERE)
os.chdir(HERE)
runpy.run_path(os.path.join(HERE, "main.py"), run_name="__main__")
