"use strict";
// Felvetelek: a Naplo fulon a korabbi sessionok listaja; visszajatszaskor (?rec=...) a lejatszosav alul.

(() => {
  const fmtDur = (s) => {
    if (s == null || !isFinite(s)) return "–";
    s = Math.max(0, Math.round(s));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
  };
  const fmtLap = (s) => (s == null ? "–" : `${Math.floor(s / 60)}:${(s % 60).toFixed(3).padStart(6, "0")}`);
  let dur = 0, dragging = false, lapsKey = "";

  // ------------------------------------------------------------ lista (Naplo ful)
  async function loadList() {
    const body = $("#recs-table tbody");
    let recs = [];
    try { recs = (await (await fetch("/api/recs", { cache: "no-store" })).json()).recs || []; }
    catch (e) { body.replaceChildren(row1(T("Nincs kapcsolat a PC-vel"))); return; }
    if (!recs.length) { body.replaceChildren(row1(T("Még nincs felvétel. A következő sessionöd magától felvételre kerül."))); return; }
    body.replaceChildren(...recs.map((r) => {
      const tr = el("tr", r.name === App.REC ? "cur" : "");
      const td = (x, cls) => { const c = el("td", cls || "", x); tr.append(c); return c; };
      td(r.started || "–");
      const n = td(r.label || r.name); n.title = r.name;
      if (r.recording) n.append(el("span", "rec-on", " ● " + T("felvétel folyik")));
      td(fmtDur(r.dur)); td(String(r.laps ?? "–")); td(fmtLap(r.best));
      td((r.size / 1048576).toFixed(1) + " MB");
      const c = td("");
      const b = el("button", "mbtn small", "▶ " + T("Visszajátszás"));
      b.addEventListener("click", () => { location.href = "/?rec=" + encodeURIComponent(r.name); });
      c.append(b);
      return tr;
    }));
  }
  function row1(text) {
    const tr = el("tr"), c = el("td", "", text);
    c.colSpan = 7; c.style.textAlign = "left"; c.style.color = "var(--muted)";
    tr.append(c);
    return tr;
  }

  // ------------------------------------------------------------ lejatszosav
  function setTime(pos) {
    $("#rb-time").textContent = `${fmtDur(pos)} / ${fmtDur(dur)}`;
    if (!dragging) $("#rb-slider").value = String(pos);
  }
  function setPlayIcon() {
    $("#rb-play").textContent = App.pb.paused ? "▶" : "❚❚";
  }
  function drawLaps(laps) {
    const key = JSON.stringify(laps) + dur;
    if (key === lapsKey || !dur) return;
    lapsKey = key;
    const box = $("#rb-laps");
    const step = Math.max(1, Math.ceil(laps.length / 12));       // sok kornel nem irjuk ki mindet
    box.replaceChildren(...laps.flatMap(([t, n], i) => {
      const x = (t / dur * 100).toFixed(2) + "%";
      const tick = el("i"); tick.style.left = x;
      if (i % step) return [tick];
      const lbl = el("b", "", String(n ?? i + 1)); lbl.style.left = x;
      return [tick, lbl];
    }));
  }

  App.register({
    init() {
      if (App.VIEW) { const c = $("#recs-card"); if (c) c.remove(); }
      else {
        $("#recs-refresh").addEventListener("click", loadList);
        loadList();
      }
      if (!App.REC) return;
      $("#recbar").hidden = false;
      $("#rb-live").addEventListener("click", () => { location.href = "/"; });
      $("#rb-play").addEventListener("click", () => {
        const end = App.pb.pos != null && App.pb.pos >= dur - 0.5;
        App.pbSet({ paused: !App.pb.paused, t: end && App.pb.paused ? 0 : (App.pb.pos ?? 0) });
        setPlayIcon();
      });
      $("#rb-speed").addEventListener("change", (e) => App.pbSet({ speed: +e.target.value, t: App.pb.pos ?? 0 }));
      const sl = $("#rb-slider");
      sl.addEventListener("input", () => { dragging = true; $("#rb-time").textContent = `${fmtDur(+sl.value)} / ${fmtDur(dur)}`; });
      sl.addEventListener("change", () => { dragging = false; App.pbSet({ t: +sl.value }); });
      setPlayIcon();
    },
    onShow(tab) { if (tab === "log" && !App.VIEW) loadList(); },
    onRec(m) {
      if (m.error) { App.toast(TX(m.error)); return; }
      if (m.dur != null) {
        dur = m.dur;
        $("#rb-slider").max = String(dur);
        $("#rb-label").textContent = [m.label, m.started].filter(Boolean).join(" · ");
        drawLaps(m.laps || []);
      }
      if (m.paused != null) { App.pb.paused = m.paused; setPlayIcon(); }
      if (m.pos != null) setTime(m.pos);
      if (m.end && !App.pb.paused) { App.pb.paused = true; App.pb.t = dur; setPlayIcon(); }
    },
  });
})();
