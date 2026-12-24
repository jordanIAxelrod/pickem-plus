// Tiebreakers on My Picks, estimated from the spread and over/under: the
// scores of two games, and the week's highest- and lowest-scoring teams.
(function (Y) {
  const { $, $$ } = Y;
  const norm = (s) => String(s || "").replace(/@/g, "").replace(/\s+/g, " ").trim().toLowerCase();

  // Points each side is expected to score; null without a spread and a total.
  Y.impliedScore = (g) => {
    const total = Number(g?.odds?.overUnder);
    const s = Y.fmtSpreadFor(g, g?.home?.abbr);
    const line = s === "PK" ? 0 : s == null ? NaN : Number(s);
    if (!(total > 0) || Number.isNaN(line)) return null;
    return { home: (total - line) / 2, away: (total + line) / 2 };
  };
  // Whole-number scores that never turn the favorite into a loser or a tie.
  function roundScore({ home, away }) {
    const hi = Math.round(Math.max(home, away));
    let lo = Math.ceil(Math.min(home, away) - 0.5);
    if (lo >= hi && home !== away) lo = hi - 1;
    return home >= away ? { home: hi, away: lo } : { home: lo, away: hi };
  }

  // Every tiebreaker that can still be changed:
  // [{ key, input, saved, value }], value null when there's no line yet.
  Y.tiebreakers = (root, rows, games) => {
    const abbrOf = {};
    for (const r of rows) for (const t of [r.home, r.away]) if (t.abbr) abbrOf[norm(t.name)] = t;
    // "New York (NYG)", "Detroit", or the name used in the picks table.
    const teamOf = (label) => {
      const n = norm(label);
      const abbr =
        Y.normAbbr(n.match(/\(([a-z]{2,3})\)/)?.[1]) || abbrOf[n]?.abbr || Y.YAHOO_ID_TO_ESPN[Y.SLUG_TO_YAHOO_ID[n.replace(/[.']/g, "").replace(/ /g, "-")]] || Y.normAbbr(n);
      return abbr || null;
    };
    const gameWith = (abbr) => games.find((g) => g.home.abbr === abbr || g.away.abbr === abbr);
    const out = [];

    for (const tr of $$("#tiebreaker-1 tbody tr", root)) {
      const home = teamOf($("td.home", tr)?.textContent);
      const away = teamOf($("td.away", tr)?.textContent);
      const g = home && gameWith(home);
      const est = g?.state === "pre" ? Y.impliedScore(g) : null;
      // Both teams have to match, or the scores could go in the wrong boxes.
      const score = est && g.home.abbr === home && g.away.abbr === away ? roundScore(est) : null;
      for (const side of ["away", "home"]) {
        const input = $(`td.${side}-score input[type="text"], td.${side}-score input[type="number"]`, tr);
        if (!input || input.disabled || !input.name) continue;
        out.push({ key: `tb:${input.name}`, input, saved: input.value.trim(), value: score ? String(score[side]) : null });
      }
    }

    // Needs a total for most games, or "the most points" is just a guess
    // among the few games that have one.
    const est = games.map((g) => [g, Y.impliedScore(g)]).filter(([, e]) => e);
    const teams = est.flatMap(([g, e]) => [[g.home.abbr, e.home], [g.away.abbr, e.away]]).sort((a, b) => b[1] - a[1]);
    const enough = est.length >= games.length * 0.75;
    for (const tr of $$("#tiebreaker-2 tbody tr", root)) {
      const input = $("select", tr);
      if (!input || input.disabled || !input.name) continue;
      const q = $("td.q", tr)?.textContent || "";
      const want = !enough ? null : /most/i.test(q) ? teams[0]?.[0] : /fewest|least/i.test(q) ? teams[teams.length - 1]?.[0] : null;
      const opt = want && [...input.options].find((o, i) => i > 0 && teamOf(o.textContent) === want);
      out.push({ key: `tb:${input.name}`, input, saved: input.selectedIndex > 0 ? input.value : "", value: opt ? opt.value : null });
    }
    return out;
  };

  // Set one on the page so Yahoo's script notices.
  Y.setTiebreaker = (input, value) => {
    input.value = value;
    for (const t of ["input", "change", "blur", "focusout"]) input.dispatchEvent(new Event(t, { bubbles: true }));
  };
})(window.YPE);
