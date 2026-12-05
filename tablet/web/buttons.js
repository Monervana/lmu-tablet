"use strict";
// Gombok ful: a MIDI padek es tekerok funkcioi erintogombkent (vJoy gombnyomas a PC-n).

App.register({
  vals: [],
  available: false,

  async init() {
    if (App.VIEW || App.REC) return;   // nezoi modban / visszajatszaskor nincs Gombok ful
    let cfg = { available: false, items: [] };
    try { cfg = await (await fetch("/api/buttons")).json(); } catch (e) { /* - */ }
    this.available = cfg.available || App.DEMO;
    $("#b-note").textContent = App.DEMO ? T("Demó mód: a gombok csak felvillannak, nem nyomnak semmit.")
      : cfg.available ? "" : T("A vJoy nem elérhető a PC-n") + (cfg.error ? `: ${TX(cfg.error)}` : "") +
        T(" – nézd meg az LMU Tablet ablakát a PC-n (vJoy újra).");
    const pads = cfg.items.filter((x) => x.kind === "pad");
    const knobs = cfg.items.filter((x) => x.kind === "knob");
    $("#b-pads").replaceChildren(...pads.map((it, i) => this.button(it.nev, it.gombok[0], (i + Math.floor(i / 4)) % 2 ? " red" : "")));
    $("#b-knobs").replaceChildren(...knobs.map((it) => {
      const row = el("div", "glass kbtn-row");
      const val = el("div", "kval");
      const b = el("b", "", "–");
      val.append(el("span", "lbl", it.nev), b);
      this.vals.push({ key: this.keyFor(it.nev), b });
      row.append(this.button("−", it.gombok[0]), val, this.button("+", it.gombok[1]));
      return row;
    }));
  },

  keyFor(name) {
    const n = name.toLowerCase();
    if (n.includes("bias") || n === "bb") return "bb";
    if (n.includes("migr")) return "mig";
    if (n.includes("slip")) return "slip";
    if (n.includes("cut")) return "cut";
    if (n.includes("tc")) return "tc";
    if (n.includes("abs")) return "abs";
    if (n.includes("map") || n.includes("motor")) return "map";
    return null;
  },

  button(text, gomb, extra = "") {
    const b = el("button", "tbtn" + extra);
    b.append(el("span", "", text));
    b.disabled = !this.available;
    b.addEventListener("click", () => this.press(b, gomb));
    return b;
  },

  async press(b, gomb) {
    const flash = (cls) => { b.classList.remove("hit", "err"); void b.offsetWidth; b.classList.add("hit"); if (cls) b.classList.add(cls); setTimeout(() => b.classList.remove("hit", "err"), 120); };
    if (navigator.vibrate) navigator.vibrate(15);
    if (App.DEMO) { flash(); return; }
    try {
      const r = await fetch("/api/press", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ gomb }) });
      const j = await r.json();
      if (j.ok) flash(); else { flash("err"); App.toast(TX(j.error) || T("Nem sikerült")); }
    } catch (e) { flash("err"); App.toast(T("Nincs kapcsolat a PC-vel")); }
  },

  onSlow(m) {
    if (App.VIEW) return;
    const e = m.elec || {};
    for (const v of this.vals) {
      if (!v.key) continue;
      if (v.key === "bb") v.b.textContent = e.bb > 0 && e.bb < 100 ? e.bb.toFixed(1) : "–";
      else { const [x, max] = e[v.key] || [0, 0]; v.b.textContent = max > 0 ? `${x} / ${max}` : "–"; }
    }
  },
});
