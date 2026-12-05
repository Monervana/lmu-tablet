// LMU Tablet / MIDI kontroller indito a kiadott csomaghoz.
// A mellette levo python\pythonw.exe-vel (beagyazott Python) inditja a .pyw-t, konzolablak nelkul.
// Forditas (a GitHub-os epites csinalja):  csc /target:winexe /define:TABLET launcher.cs
using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

static class Launcher
{
#if TABLET
    const string Script = "LMU_Tablet.pyw";
#else
    const string Script = "MIDI_kontroller.pyw";
#endif

    [STAThread]
    static int Main()
    {
        string dir = AppDomain.CurrentDomain.BaseDirectory;
        string py = Path.Combine(Path.Combine(dir, "python"), "pythonw.exe");
        string script = Path.Combine(dir, Script);
        if (!File.Exists(py) || !File.Exists(script))
        {
            MessageBox.Show(
                "Hi\u00e1nyzik a python\\pythonw.exe vagy a " + Script + " a program mapp\u00e1j\u00e1b\u00f3l.\n" +
                "Csomagold ki \u00fajra a teljes zip-et (ne a zip-b\u0151l futtasd).\n\n" +
                "python\\pythonw.exe or " + Script + " is missing. Extract the whole zip again " +
                "(don't run it from inside the zip).",
                "LMU Tablet", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
        var psi = new ProcessStartInfo(py, "\"" + script + "\"");
        psi.WorkingDirectory = dir;
        psi.UseShellExecute = false;
        Process.Start(psi);
        return 0;
    }
}
