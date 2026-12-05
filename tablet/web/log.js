"use strict";
// Naplo ful: a session korei (a PC-n CSV-be is mentodnek: naplo\ mappa).

App.register({
  onLaps(m) {
    const laps = m.laps || [];
    $("#l-file").textContent = m.file ? T("mentve: naplo\\") + m.file : T("a körök a naplo\\ mappába mentődnek");
    const valid = laps.filter((r) => r.time && !r.invalid && !r.pit);
    const best = valid.length ? Math.min(...valid.map((r) => r.time)) : null;
    const bs = [0, 1, 2].map((i) => {
      const v = valid.map((r) => r["s" + (i + 1)]).filter((x) => x > 0);
      return v.length ? Math.min(...v) : null;
    });
    const n = (v, d) => (v == null || !isFinite(v) ? "–" : v.toFixed(d));
    const rows = laps.slice().reverse().map((r) => {
      const tr = el("tr", (best && r.time === best ? "bestlap " : "") + (r.invalid ? "inv" : ""));
      const td = (t, cls) => { const c = el("td", cls || "", t); tr.append(c); return c; };
      const c0 = td(String(r.n ?? ""));
      if (r.pit) c0.append(el("span", "tagx pit", T("BOX")));
      if (r.invalid) c0.append(el("span", "tagx inv", T("ÉRV.")));
      if (r.yellow) c0.append(el("span", "tagx y", T("SÁRGA")));
      td(Fmt.lap(r.time), "lt");
      [r.s1, r.s2, r.s3].forEach((s, i) => td(n(s, 2), s && bs[i] && Math.abs(s - bs[i]) < 0.0005 ? "s-p" : ""));
      td(r.pos ? "P" + r.pos : "–");
      td(n(r.fuel_used, 2));
      td(n(r.ve_used, 2));
      (r.wear_left || [null, null, null, null]).forEach((w) => td(n(w, 1)));
      td(n(r.bb, 1)); td(r.tc ?? "–"); td(r.abs ?? "–");
      td(r.trackT != null ? r.trackT.toFixed(0) + "°" : "–");
      td(r.clock || "");
      return tr;
    });
    $("#l-table tbody").replaceChildren(...rows);
    if (!rows.length) {
      const tr = el("tr"); const c = el("td", "", T("Még nincs befejezett kör ebben a sessionben."));
      c.colSpan = 17; c.style.textAlign = "left"; c.style.color = "var(--muted)"; tr.append(c);
      $("#l-table tbody").append(tr);
    }
  },
});
