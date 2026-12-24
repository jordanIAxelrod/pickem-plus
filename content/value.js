// "Value picks" on My Picks: games where far more people picked a team than
// its real chance of winning. Sometimes the crowd is even against the
// favorite, which is free value. Otherwise going the other way costs points on
// average, but it's how you gain on a league that all has the same picks.
(function (Y) {
  const { el, $, $$ } = Y;
  const MIN_CHANCE = 0.35; // no long shots
  const MIN_GAP = 0.12; // crowd share must differ from the odds by this much
  const SHOW = 2;
  let shares = null; // abbr -> share of people who picked them (0..1)

  function readShares(root) {
    const out = {};
    for (const a of $$('a[href*="/nfl/teams/"]', root)) {
      const slug = (a.getAttribute("href").match(/teams\/([^/]+)/) || [])[1];
      const abbr = Y.YAHOO_ID_TO_ESPN[Y.SLUG_TO_YAHOO_ID[slug]];
      const box = a.closest("dl, tr");
      const cell = box && $("dd.percent, td.number", box);
      const m = cell?.textContent.match(/(\d+)\s*%/);
      if (abbr && m) out[abbr] = Number(m[1]) / 100;
    }
    return out;
  }

  async function loadShares() {
    // Yahoo-wide numbers for the week shown.
    try {
      const res = await fetch(`/pickem/pickdistribution?week=${Y.page.week}`, { credentials: "same-origin" });
      if (!res.ok) return {};
      return readShares(new DOMParser().parseFromString(await res.text(), "text/html"));
    } catch {
      return {};
    }
  }

  // Your place in the league, if the season report has been opened before.
  async function standing() {
    const s = await Y.seasonStanding?.();
    if (!s || s.of < 2) return "Worth it when you need to catch up. If you're ahead, stick with the favorites.";
    return s.rank === 1
      ? s.lead
        ? `You're first this season by ${s.lead} point${s.lead === 1 ? "" : "s"}, so sticking with the favorites protects your lead.`
        : "You're tied for first this season."
      : `You're ${s.back} point${s.back === 1 ? "" : "s"} behind first (#${s.rank} of ${s.of}), so a swing like this can help.`;
  }

  function candidates(rows) {
    const out = [];
    for (const r of rows) {
      const g = Y.gameForYahooGid(r.gid);
      if (r.locked || !g || g.state !== "pre" || !g.odds?.details) continue;
      const h = shares[g.home.abbr], a = shares[g.away.abbr];
      // The two shares must belong to the same game.
      if (h == null || a == null || Math.abs(h + a - 1) > 0.03) continue;
      const pHome = Y.homeWinProb(g);
      const under = pHome - h > 0 ? { t: r.home, o: r.away, p: pHome, s: h } : { t: r.away, o: r.home, p: 1 - pHome, s: a };
      const gap = under.p - under.s;
      if (under.p < MIN_CHANCE || gap < MIN_GAP || !under.t.radio) continue;
      out.push({ r, ...under, gap });
    }
    // Biggest crowd mistake first.
    out.sort((x, y) => y.gap - x.gap || y.p - x.p);
    const free = out.filter((c) => c.p > 0.5);
    return [...free.slice(0, SHOW), ...out.filter((c) => c.p <= 0.5).slice(0, SHOW)];
  }

  Y.showValuePicks = async () => {
    if (!Y.week || !Y.page.week || !Y.parsePicksTable().some((r) => !r.locked)) return;
    shares = await loadShares();
    const picks = candidates(Y.parsePicksTable());
    if (!picks.length) return;
    const where = await standing();
    const pct = (x) => `${Math.round(x * 100)}%`;
    const box = $("#ype-value") || el("section", { id: "ype-value" });
    if (!box.isConnected) ($("#ype-summary") || $("#ysf-picks-table")).before(box);

    const draw = () => {
      const now = Object.fromEntries(Y.parsePicksTable().map((r) => [r.gid, r]));
      Y.fill(
        box,
        el("div", { class: "head" }, el("strong", {}, "Value picks"), el("span", { class: "ype-muted" }, where)),
        picks.map(({ r, t, o, p, s }) => {
          const cur = now[r.gid] || r;
          const chosen = cur.pickedId === t.id;
          const free = p > 0.5;
          const cost = (cur.confValue || 1) * (1 - 2 * p);
          return el(
            "div",
            { class: "row" },
            el(
              "div",
              { class: "txt" },
              el("b", {}, `${t.name} over ${o.name}`),
              el("div", { class: "ype-muted" }, free
                ? `Only ${pct(s)} of people picked ${t.name}, but they're the favorite with a ${pct(p)} chance. This one costs you nothing.`
                : `${pct(1 - s)} of people picked ${o.name}, but the line gives ${t.name} a ${pct(p)} chance. Costs about ${cost.toFixed(1)} point${cost.toFixed(1) === "1.0" ? "" : "s"} on average.`)
            ),
            chosen
              ? el("span", { class: "ype-chip fav" }, "Your pick")
              : el("button", { type: "button", onclick: () => { Y.fillPicks([{ gid: r.gid, teamId: t.id }]); Y.enhanceMyPicks(); draw(); } }, `Pick ${t.abbr}`)
          );
        }),
        el("div", { class: "ype-muted small" }, "Picking one only fills the form. Press Yahoo's Save to keep it.")
      );
    };
    draw();
    // Follow changes made in the table itself.
    $("#ysf-picks-table").addEventListener("change", () => setTimeout(draw));
  };
})(window.YPE);
