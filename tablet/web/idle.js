"use strict";
// Allapotkartya az "elo" fulek folott, ha nincs elo adat: varakozas az LMU-ra / menu (utolso allassal) /
// session vege (osszefoglaloval). Az Elemzes, Gorbek, Naplo es Gombok fulek szabadon hasznalhatok maradnak.

(() => {
  const LIVE_TABS = new Set(["race", "map", "v3d", "strat", "tyres", "g"]);
  let state = { s: null };
  let seenLive = false;
  let dismissed = null;          // erre az allapotra a felhasznalo elrejtette ("utolso allas megtekintese")
  let lastRec = undefined;       // a legutobbi felvetel (a varakozo kartyahoz)

  const fmtLap = (s) => (s == null ? "–" : `${Math.floor(s / 60)}:${(s % 60).toFixed(3).padStart(6, "0")}`);
  const key = () => state.s + "|" + (state.sum ? state.sum.rec + state.sum.lap : "");

  function btn(label, onClick, cls = "") {
    const b = el("button", "mbtn " + cls, label);
    b.addEventListener("click", onClick);
    return b;
  }
  const go = (tab) => () => { App.show(tab); };
  const replay = (name) => () => { location.href = "/?rec=" + encodeURIComponent(name); };

  async function fetchLastRec() {
    if (App.VIEW || lastRec !== undefined) return;
    lastRec = null;
    try {
      const r = (await (await fetch("/api/recs", { cache: "no-store" })).json()).recs || [];
      lastRec = r.find((x) => !x.recording) || null;
      render();
    } catch (e) { /* - */ }
  }

  function summaryRows(sum) {
    const rows = [];
    if (sum.pos) rows.push([T("Helyezés"), `P${sum.pos}${sum.count ? " / " + sum.count : ""}`]);
    if (sum.clsPos && sum.cls) rows.push([T("Osztályban") + " (" + sum.cls + ")", `P${sum.clsPos}${sum.clsCount ? " / " + sum.clsCount : ""}`]);
    rows.push([T("Legjobb kör"), fmtLap(sum.best)]);
    if (sum.laps) rows.push([T("Befejezett körök"), String(sum.laps)]);
    const box = el("div", "idle-sum");
    for (const [a, b] of rows) box.append(el("span", "", a), el("b", "", b));
    return box;
  }

  function render() {
    const box = $("#idle");
    const show = !App.REC && !App.DEMO && state.s && state.s !== "live" && LIVE_TABS.has(App.tab) && dismissed !== key();
    box.hidden = !show;
    if (!show) return;
    const card = el("div", "idle-card glass");
    const s = state.s, sum = state.sum;
    const acts = el("div", "idle-acts");
    if (s === "ended") {
      card.append(el("div", "idle-icon", "🏁"), el("h2", "", T("Session vége")));
      if (sum) {
        card.append(el("div", "idle-sub", [sum.track, sum.session].filter(Boolean).join(" · ")), summaryRows(sum));
        if (sum.rec && !App.VIEW) card.append(el("div", "idle-hint", T("A felvétel elmentve – bármikor visszanézheted.")));
      }
      if (!App.VIEW) {
        acts.append(btn(T("Elemzés"), go("an"), "on"), btn(T("Görbék"), go("tr")));
        if (sum && sum.rec) acts.append(btn("▶ " + T("Visszajátszás"), replay(sum.rec)));
      }
    } else if (s === "pause" && sum) {
      card.append(el("div", "idle-icon", "⏸"), el("h2", "", T("Szünet – a játék menüben vagy garázsban van")));
      card.append(el("div", "idle-sub", T("Utolsó állás")), summaryRows(sum));
      card.append(el("div", "idle-hint", T("Amint visszamész a pályára, a kijelző magától folytatja.")));
      if (!App.VIEW) acts.append(btn(T("Elemzés"), go("an")), btn(T("Görbék"), go("tr")));
    } else {
      const noGame = s === "off";
      card.append(el("div", "idle-spin"),
        el("h2", "", App.VIEW ? T("A pilóta még nincs pályán") : noGame ? T("Várakozás az LMU-ra…") : T("Az LMU fut – várakozás a sessionre…")));
      if (!App.VIEW) {
        card.append(el("div", "idle-hint", noGame
          ? T("Indítsd el a Le Mans Ultimate-et, és menj ki a pályára – a kijelző magától éled.")
          : T("Menj ki a pályára (edzés, időmérő vagy futam) – a kijelző magától éled.")));
        if (lastRec) {
          const r = el("div", "idle-sub", T("Legutóbbi felvétel") + ": " + [lastRec.started, lastRec.label].filter(Boolean).join(" · "));
          card.append(r);
          acts.append(btn("▶ " + T("Visszajátszás"), replay(lastRec.name), "on"));
        }
        acts.append(btn(T("Felvételek"), go("log")), btn(T("Demó kipróbálása"), () => { location.href = "/?demo"; }));
      } else {
        card.append(el("div", "idle-hint", T("A kijelző magától éled, amint a pilóta kimegy a pályára.")));
      }
    }
    if (s !== "off" && !(s === "pause" && !sum)) {
      acts.append(btn(T("Utolsó állás megtekintése"), () => { dismissed = key(); render(); }));
    }
    if (acts.childNodes.length) card.append(acts);
    // csak valtozaskor cserelunk: az allapot-uzenet 0,5 mp-enkent jon, az ujraepites a porgo jelet is ujrainditana
    const sig = card.outerHTML;
    if (sig === box._sig && box.firstChild) return;
    box._sig = sig;
    box.replaceChildren(card);
  }

  App.register({
    init() {
      if (!App.REC && !App.DEMO) fetchLastRec();
      render();
    },
    onShow() { render(); },
    onState(m) {
      const changed = m.s !== state.s;
      state = m;
      if (m.s === "live") seenLive = true;
      if (changed) { dismissed = null; if (m.s !== "live") lastRec = undefined, fetchLastRec(); }
      render();
    },
    onLive(on) { if (on && state.s !== "live") { state = { s: "live" }; render(); } },
  });
})();
