"use strict";
// Auto-egyensuly (alul- / tulkormanyzottsag) megjelenitese es beallitasi javaslatok.
// Ertek: az elso es a hatso kerekek atlagos csuszasi szogenek kulonbsege (fok), + = alulkormanyzott (AK),
// - = tulkormanyzott (TK). Fazisok: 0 = kanyarbemenet (fekezve), 1 = kozep, 2 = kijarat (gazon).

const Bal = (() => {
  const MILD = 0.4, STRONG = 1.0;
  const SET = [["bb", "BB"], ["tc", "TC"], ["tcSlip", "TC slip"], ["tcCut", "TC cut"], ["abs", "ABS"],
    ["map", "Map"], ["mig", "Mig."], ["arbF", "Stab. E"], ["arbR", "Stab. H"]];
  const PH = () => [T("Bem."), T("Köz."), T("Kij.")];
  const PHL = () => [T("kanyarbemenetnél"), T("a kanyar közepén"), T("kijáratnál")];
  // "kijaratnal tulkormanyzott" / "oversteer on exit"
  const phk = (i, k) => T("{hol} {mi}", { hol: PHL()[i], mi: T(k === "us" ? "alulkormányzott" : "túlkormányzott") });
  const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);
  const kind = (v) => (v == null ? null : v >= MILD ? "us" : v <= -MILD ? "os" : "ne");
  const deg = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(1) + "°";
  const fmtT = (s) => (s == null ? "–" : `${Math.floor(s / 60)}:${(s % 60).toFixed(3).padStart(6, "0")}`);

  function short(v) {
    const k = kind(v);
    return k === "us" ? `${T("AK")} ${deg(v)}` : k === "os" ? `${T("TK")} ${deg(v)}` : "≈ " + deg(v);
  }
  function chip(v) {
    if (v == null) return `<span class="bc none">–</span>`;
    return `<span class="bc ${kind(v)}${Math.abs(v) >= STRONG ? " strong" : ""}" title="${deg(v)}">${short(v)}</span>`;
  }
  function color(v) {
    const k = kind(v);
    return k === "us" ? "rgba(50,120,230,.92)" : k === "os" ? "rgba(230,130,20,.95)" : "rgba(40,46,60,.92)";
  }
  function dominant(b) {
    if (!b) return null;
    let best = null;
    b.forEach((v, i) => { if (v != null && (!best || Math.abs(v) > Math.abs(best.v))) best = { v, i }; });
    return best;
  }
  function describe(b) {
    const parts = [];
    b.forEach((v, i) => {
      const k = kind(v);
      if (k === "us" || k === "os") parts.push(`${phk(i, k)}${Math.abs(v) >= STRONG ? " (" + T("erősen") + ")" : ""}`);
    });
    if (parts.length) return parts.join(", ");
    return b.some((v) => v != null) ? T("kiegyensúlyozott") : T("nincs elég adat");
  }

  // ------------------------------------------------------------ korok, beallitas-csoportok
  const usable = (r) => r && !r.partial && !r.pit && r.time;
  const key = (r) => SET.map(([k]) => r[k] ?? "").join("|");
  function groups(laps) {
    const out = [];
    for (const r of laps) {
      if (!usable(r)) continue;
      const g = out[out.length - 1];
      if (g && g.key === key(r)) g.laps.push(r);
      else out.push({ key: key(r), laps: [r], set: r });
    }
    return out;
  }
  function avgBal(rs) {
    const v = [0, 1, 2].map((i) => {
      const xs = rs.map((r) => r.bal && r.bal[i]).filter((x) => x != null);
      return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
    });
    return { v, n: rs.filter((r) => r.bal && r.bal.some((x) => x != null)).length };
  }
  // a javaslatokhoz: a mostani beallitas korei, ha legalabb 2 van; kulonben az osszes
  function phases(laps) {
    const gs = groups(laps);
    if (!gs.length) return { v: [null, null, null], n: 0 };
    const last = gs[gs.length - 1], a = avgBal(last.laps);
    if (a.n >= 2 || gs.length === 1) return a;
    return avgBal(gs.flatMap((g) => g.laps));
  }

  // ------------------------------------------------------------ javaslatok
  const li = (t, cls) => `<li${cls ? ` class="${cls}"` : ""}>${t}</li>`;
  function suggest(laps, corners) {
    const ph = phases(laps);
    if (!ph.n) return "";
    const cur = groups(laps).slice(-1)[0];
    const s = cur ? cur.set : {};
    const num = (v, d = 0) => (v == null ? null : +v.toFixed(d));
    const bb = num(s.bb, 1), af = s.arbF, ar = s.arbR, tc = s.tc;
    let html = "";
    const worst = (i, sign) => corners.filter((c) => c.bal && c.bal[i] != null && sign * c.bal[i] >= MILD)
      .sort((a, b) => sign * (b.bal[i] - a.bal[i])).slice(0, 3).map((c) => T("K") + c.k);
    ph.v.forEach((v, i) => {
      const k = kind(v);
      if (k !== "us" && k !== "os") return;
      const where = worst(i, k === "us" ? 1 : -1);
      const head = `${cap(phk(i, k))} ${chip(v)}` +
        (where.length ? ` <small>${T("leginkább")}: ${where.join(", ")}</small>` : "");
      const items = [];
      const car = (t) => items.push(li(`<b>${T("Autóban")}:</b> ${t}`, "car"));
      const gar = (t) => items.push(li(`<b>${T("Garázsban")}:</b> ${t}`, "gar"));
      const drv = (t) => items.push(li(`<b>${T("Vezetés")}:</b> ${t}`, "drv"));
      if (i === 0 && k === "us") {
        if (bb != null) car(T("fékerő-elosztás hátrébb: BB {a}% → {b}%", { a: bb, b: (bb - 0.5).toFixed(1) }));
        if (af != null) car(T("ha nem elég: első stabilizátor puhábbra ({a} → {b})", { a: af, b: af - 1 }));
        gar(T("puhább első rugó / stabilizátor, vagy kevesebb diff-zár lassításra (coast)"));
        drv(T("engedd fel fokozatosan a féket egészen a csúcsig (trail braking), ne fordulj be teljes fékkel"));
      } else if (i === 0) {
        if (bb != null) car(T("fékerő-elosztás előrébb: BB {a}% → {b}%", { a: bb, b: (bb + 0.5).toFixed(1) }));
        gar(T("több diff-zár lassításra (coast / preload), vagy puhább hátsó stabilizátor"));
        drv(T("a kemény fékezés maradjon egyenesben, a kormányt csak a fék oldásával told"));
      } else if (i === 1 && k === "us") {
        if (af != null) car(T("első stabilizátor puhábbra ({a} → {b})", { a: af, b: af - 1 }));
        if (ar != null) car(T("vagy hátsó stabilizátor keményebbre ({a} → {b})", { a: ar, b: ar + 1 }));
        gar(T("több első szárny, vagy alacsonyabb első / magasabb hátsó hasmagasság"));
        drv(T("ne told túl a kormányt: kicsit lassabb csúcs, korábbi gáz"));
      } else if (i === 1) {
        if (ar != null) car(T("hátsó stabilizátor puhábbra ({a} → {b})", { a: ar, b: ar - 1 }));
        if (af != null) car(T("vagy első stabilizátor keményebbre ({a} → {b})", { a: af, b: af + 1 }));
        gar(T("több hátsó szárny, vagy alacsonyabb hátsó hasmagasság"));
        drv(T("simább kormánymozdulatok, a gázt ne vedd el hirtelen a kanyarban"));
      } else if (k === "us") {
        if (af != null) car(T("első stabilizátor puhábbra ({a} → {b})", { a: af, b: af - 1 }));
        gar(T("kevesebb diff-zár gázra (power), több első szárny"));
        drv(T("a teljes gázzal várj, amíg kiegyenesedik a kormány"));
      } else {
        if (tc != null) car(T("kipörgésgátló egy fokkal erősebbre: TC {a} → {b}", { a: tc, b: tc + 1 }));
        if (ar != null) car(T("vagy hátsó stabilizátor puhábbra ({a} → {b})", { a: ar, b: ar - 1 }));
        gar(T("puhább hátsó rugó, több hátsó szárny, kevesebb diff-zár gázra"));
        drv(T("fokozatosabb gázadás, több kormány-visszavétel a kijáraton"));
      }
      html += `<div class="bal-tip"><div class="bal-tip-h">${head}</div><ul>${items.join("")}</ul></div>`;
    });
    if (!html) html = `<div class="bal-tip ok"><div class="bal-tip-h">✓ ${T("Az autó kiegyensúlyozott – nincs egyértelmű alul- vagy túlkormányzottság.")}</div></div>`;
    return `<div class="lbl bal-ttl">${T("BEÁLLÍTÁSI JAVASLATOK")} <small>${T("{n} kör alapján", { n: ph.n })}</small></div>${html}` +
      `<div class="bal-foot">${T("Egyszerre egy dolgot változtass, és menj legalább 2–3 kört. A stabilizátornál általában a nagyobb szám a keményebb.")}</div>`;
  }

  // ------------------------------------------------------------ beallitas-valtozatok
  function median(xs) {
    if (!xs.length) return null;
    const a = xs.slice().sort((x, y) => x - y), m = a.length >> 1;
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }
  function variants(laps) {
    const gs = groups(laps);
    if (!gs.length) return "";
    const stats = gs.map((g) => {
      const v = g.laps.filter((r) => !r.invalid).map((r) => r.time);
      return { best: v.length ? Math.min(...v) : null, med: median(v), bal: avgBal(g.laps).v };
    });
    const bests = stats.map((x) => x.best).filter((x) => x != null);
    const top = bests.length ? Math.min(...bests) : null;
    const rows = gs.map((g, i) => {
      const st = stats[i];
      let what;
      if (i === 0) what = `<span class="muted">${T("kiinduló")}</span> ` + SET.filter(([k]) => g.set[k] != null)
        .map(([k, l]) => `${l} ${g.set[k]}`).join(" · ");
      else {
        const p = gs[i - 1].set;
        what = SET.filter(([k]) => (g.set[k] ?? null) !== (p[k] ?? null))
          .map(([k, l]) => `<b>${l}</b> ${p[k] ?? "–"} → <b>${g.set[k] ?? "–"}</b>`).join(" · ");
      }
      const n0 = g.laps[0].n, n1 = g.laps[g.laps.length - 1].n;
      return `<tr class="${st.best != null && st.best === top && gs.length > 1 ? "top" : ""}">
        <td class="what">${what}</td><td>${n0 === n1 ? n0 : `${n0}–${n1}`}</td>
        <td class="lt">${st.best != null && st.best === top && gs.length > 1 ? "★ " : ""}${fmtT(st.best)}</td><td>${fmtT(st.med)}</td>
        <td class="bcs">${st.bal.map(chip).join("")}</td></tr>`;
    }).reverse();
    return `<div class="lbl bal-ttl">${T("BEÁLLÍTÁS-VÁLTOZATOK EBBEN A SESSIONBEN")}</div>
      <div class="log-wrap"><table class="laps bal-table"><thead><tr><th>${T("Beállítás")}</th><th>${T("Körök")}</th>
      <th>${T("Legjobb")}</th><th>${T("Medián")}</th><th>${T("Egyensúly")} <small>${PH().join(" · ")}</small></th></tr></thead>
      <tbody>${rows.join("")}</tbody></table></div>` +
      (gs.length === 1 ? `<div class="bal-foot">${T("Ha az autóban átállítasz valamit (BB, TC, stabilizátor…), itt külön sorban látod, mit hozott.")}</div>` : "");
  }

  return { PH, short, chip, color, dominant, describe, phases, suggest, variants };
})();
