// Season report on Yahoo's Weekly Performance page: points lost by week,
// how often confident picks hit, and how you compare with just picking every
// favorite. Built from the league's Group Picks pages and ESPN's results.
(function (Y) {
  const { el, $, $$ } = Y;
  const VERSION = 2;
  const key = () => `season:${Y.page.groupId}:${Y.page.season}`;
  const member = (a) => (a.getAttribute("href") || "").match(/\/pickem\/\d+\/(\d+)(?:[/?#]|$)/)?.[1];

  const winnerOf = (g) => (g.home.score > g.away.score ? g.home.abbr : g.home.score < g.away.score ? g.away.abbr : null); // null: tie, lost for everyone

  function readGroup(doc, games) {
    const byAbbr = {};
    for (const g of games) byAbbr[g.home.abbr] = byAbbr[g.away.abbr] = g;
    const memberRows = (t) => $$("tr", t).filter((tr) => tr.querySelector("td") && $$("a", tr).some(member));
    const table = $$("table", doc).map((t) => [t, memberRows(t)]).sort((a, b) => b[1].length - a[1].length)[0];
    if (!table?.[1].length) return null;
    const pickIn = (td) => {
      const text = td.textContent.replace(/\s+/g, " ").trim();
      const abbr = Y.normAbbr(text.match(/^([A-Za-z]{2,3})\b/)?.[1]);
      return abbr && byAbbr[abbr] ? { abbr, conf: Number(text.match(/\((\d{1,2})\)/)?.[1]) || 0 } : null;
    };
    const members = {};
    let confidence = false;
    for (const tr of table[1]) {
      const link = $$("a", tr).find(member);
      const picks = [...tr.cells].filter((td) => !td.contains(link)).map(pickIn).filter(Boolean);
      confidence ||= picks.some((p) => p.conf);
      members[member(link)] = { name: link.textContent.trim(), picks };
    }
    // Yahoo lists the favorites and spreads it used above the members.
    const row = (label) => [...table[0].rows].find((tr) => tr.cells[0]?.textContent.trim().toLowerCase() === label);
    const fav = row("favored"), spr = row("spread");
    const favorites = fav
      ? [...fav.cells].slice(1).map((c, i) => ({ abbr: Y.normAbbr(c.textContent), size: Number(spr?.cells[i + 1]?.textContent) || 0 })).filter((f) => f.abbr && byAbbr[f.abbr])
      : [];
    return { members, favorites, confidence, byAbbr, me: findMe(doc, table[0]) };
  }

  // Your own pick set: the "Your Picks" link, or the only pick set linked
  // from the page's menus (outside the league table).
  function findMe(doc, table) {
    const links = $$("a", doc).filter((a) => member(a) && !table?.contains(a) && !a.closest("#ype-season") && a.getAttribute("href").includes(`/pickem/${Y.page.groupId}/`));
    const yours = links.find((a) => /your picks|my picks/i.test(`${a.textContent} ${a.parentElement?.textContent || ""}`));
    if (yours) return member(yours);
    const ids = new Set(links.map(member));
    return ids.size === 1 ? [...ids][0] : null;
  }
  Y.findMe = findMe;

  // Compact totals for one finished week.
  function score({ members, favorites, confidence, byAbbr }, n) {
    const tally = (picks) => {
      const t = { won: 0, lost: Y.missedPoints(picks.map((p) => p.conf), n, n - picks.length, confidence), hit: 0, of: 0, topHit: 0, topOf: 0 };
      for (const p of picks) {
        const ok = winnerOf(byAbbr[p.abbr]) === p.abbr;
        const pts = confidence ? p.conf : 1;
        t[ok ? "won" : "lost"] += pts;
        t.of++;
        if (ok) t.hit++;
        if (confidence && p.conf > (n * 2) / 3) {
          t.topOf++;
          if (ok) t.topHit++;
        }
      }
      return t;
    };
    const out = { members: {}, spread: null, confidence, max: confidence ? (n * (n + 1)) / 2 : n };
    for (const [id, m] of Object.entries(members)) if (m.picks.length) out.members[id] = { name: m.name, ...tally(m.picks) };
    // Only fair when every game has a favorite.
    if (favorites.length === n) out.spread = tally([...favorites].sort((a, b) => b.size - a.size).map((f, i) => ({ abbr: f.abbr, conf: n - i })));
    return out;
  }

  async function loadWeekScore(week) {
    const wk = await Y.sendBg({ type: "espn:week", season: Y.page.season, week, fetchMissingOdds: false });
    if (!wk.ok) throw new Error("ESPN didn't answer");
    if (!wk.games.length || wk.games.some((g) => g.state !== "post")) return { unfinished: true };
    const res = await fetch(`/pickem/${Y.page.groupId}/grouppicks?week=${week}`, { credentials: "same-origin" });
    const g = readGroup(new DOMParser().parseFromString(await res.text(), "text/html"), wk.games);
    if (!g) throw new Error("Yahoo didn't show the group's picks");
    if (g.favorites.length !== wk.games.length || !g.favorites.some((f) => f.size)) {
      // Yahoo didn't list every spread: use the closing lines.
      const lines = await Y.sendBg({ type: "espn:week", season: Y.page.season, week, fetchMissingOdds: true });
      g.favorites = (lines.ok ? lines.games : []).filter((x) => x.odds?.details).map((x) => {
        const size = Number(Y.fmtSpreadFor(x, x.home.abbr)) || 0; // PK: home team
        return { abbr: size > 0 ? x.away.abbr : x.home.abbr, size: Math.abs(size) };
      });
    }
    return { me: g.me, data: score(g, wk.games.length) };
  }

  // Season totals per member, best first.
  // Everything a member didn't win in a finished week was lost: wrong and
  // missed picks, ties, and picks saved without a confidence number. Yahoo's
  // own points are used when its table has been read.
  function totals(weeks, official = {}) {
    const all = {};
    const add = (id, name, t, w) => {
      const m = (all[id] ||= { id, name, won: 0, lost: 0, hit: 0, of: 0, topHit: 0, topOf: 0, best: 0, weeks: {} });
      if (name) m.name = name;
      for (const k of ["won", "lost", "hit", "of", "topHit", "topOf"]) m[k] += t[k];
      m.weeks[w] = t;
    };
    for (const [w, d] of Object.entries(weeks)) {
      const wonBy = (id) => official[w]?.[id] ?? d.members[id].won;
      const top = Math.max(0, ...Object.keys(d.members).map(wonBy));
      for (const [id, raw] of Object.entries(d.members)) {
        const m = { ...raw, won: wonBy(id), lost: Math.max(0, d.max - wonBy(id)) };
        add(id, m.name, m, w);
        if (top && m.won === top) all[id].best++;
      }
    }
    // A whole week skipped mid-season is lost too. Weeks before joining or
    // after leaving aren't.
    for (const m of Object.values(all)) {
      const played = Object.keys(m.weeks).map(Number);
      for (const [w, d] of Object.entries(weeks)) {
        if (m.weeks[w] || w < Math.min(...played) || w > Math.max(...played)) continue;
        m.weeks[w] = { won: 0, lost: d.max, hit: 0, of: 0, topHit: 0, topOf: 0 };
        m.lost += d.max;
      }
    }
    return Object.values(all).sort((a, b) => b.won - a.won);
  }
  // The favorites-only player, over weeks where Yahoo's spreads were listed.
  function spreadTotals(weeks) {
    const s = { won: 0, lost: 0, hit: 0, of: 0, topHit: 0, topOf: 0, weeks: {} };
    for (const [w, d] of Object.entries(weeks)) {
      if (!d.spread) continue;
      for (const k of ["won", "lost", "hit", "of", "topHit", "topOf"]) s[k] += d.spread[k];
      s.weeks[w] = d.spread;
    }
    return Object.keys(s.weeks).length ? s : null;
  }

  Y.seasonStanding = async () => {
    const c = (await chrome.storage.local.get([key()]))[key()];
    if (!c?.me || c.version !== VERSION) return null;
    // Yahoo's official totals when the page showed them.
    const pts = c.yahoo?.totals || Object.fromEntries(totals(c.weeks, c.yahoo?.points).map((m) => [m.id, m.won]));
    if (pts[c.me] == null) return null;
    const all = Object.values(pts);
    const others = Object.entries(pts).filter(([id]) => id !== c.me).map(([, v]) => v);
    return { rank: all.filter((v) => v > pts[c.me]).length + 1, of: all.length, back: Math.max(...all) - pts[c.me], lead: pts[c.me] - Math.max(0, ...others) };
  };

  const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : "–");

  // Inline, to win over the dark theme's own inline colors.
  const markWin = (n) => {
    n.classList.add("ype-week-win");
    if (Y.settings.theme) n.style.setProperty("background-color", "rgba(63, 185, 80, 0.28)", "important");
  };

  // Yahoo's own table: tidy it up, and read the official totals and winners.
  function readYahooTable() {
    const table = $$("table").find((t) => !t.closest("#ype-season") && /total\s*pts/i.test(t.rows[0]?.textContent || "") && $$("a", t).some(member));
    if (!table) return null;
    const head = [...table.rows[0].cells];
    const rows = [...table.rows].slice(1).filter((tr) => $$("a", tr).some(member) && tr.cells.length === head.length);
    if (!rows.length) return null;
    const totalAt = head.findIndex((c) => /total\s*pts/i.test(c.textContent));
    const num = (td) => Number(td.textContent.trim()) || 0;
    const info = { totals: {}, wins: {}, points: {} };
    const ids = rows.map((tr) => member($$("a", tr).find(member)));
    rows.forEach((tr, i) => (info.totals[ids[i]] = num(tr.cells[totalAt])));

    table.classList.add("ype-perf");
    table.parentElement.classList.add("ype-perf-wrap");
    head.forEach((th, c) => {
      if (!/^\s*(wk\s*\d+|p\d)\s*$/i.test(th.textContent)) return;
      const cells = rows.map((tr) => tr.cells[c]);
      // Weeks nobody has played yet only make the table too wide.
      const empty = cells.every((td) => !num(td));
      [th, ...cells].forEach((td) => td.classList.toggle("ype-hide", empty));
      if (empty) return;
      const week = th.textContent.match(/wk\s*(\d+)/i)?.[1];
      if (week) info.points[week] = Object.fromEntries(cells.map((td, i) => [ids[i], num(td)]));
      // Yahoo bolds the week's winner (it has already applied tiebreakers).
      const bold = (td) => num(td) && [td, ...td.querySelectorAll("*")].some((n) => Number(getComputedStyle(n).fontWeight) >= 600);
      const won = cells.map((td, i) => [td, ids[i]]).filter(([td]) => bold(td));
      if (won.length === cells.length) return; // everything is bold: no marking
      for (const [td, id] of won) {
        markWin(td);
        info.wins[id] = (info.wins[id] || 0) + 1;
      }
    });
    const label = $$("body *").find((n) => !n.closest("#ype-season, script, style") && [...n.childNodes].some((c) => c.nodeType === 3 && /week\s+winner/i.test(c.textContent)));
    const small = (n) => !n.textContent.trim() && n.offsetWidth > 4 && n.offsetWidth < 60 && n.offsetHeight > 4 && n.offsetHeight < 60;
    // Yahoo's box holds hidden text ("Bold"); the search is a fallback.
    let swatch = $(".weekly-winner-icon strong");
    for (let up = label, i = 0; up && !swatch && i < 4; up = up.parentElement, i++)
      swatch = $$("*", up).find((n) => small(n) && !n.closest("table.ype-perf tbody, #ype-season, #ype-scores"));
    if (swatch) markWin(swatch);
    return info;
  }

  function draw(box, cache, busy, failed) {
    const weeks = cache.weeks;
    const nums = Object.keys(weeks).map(Number).sort((a, b) => a - b);
    const spread = spreadTotals(weeks);
    const conf = Object.values(weeks).some((w) => w.confidence);
    const wins = cache.yahoo && Object.keys(cache.yahoo.wins).length ? cache.yahoo.wins : null;
    const list = totals(weeks, cache.yahoo?.points).map((m) => ({ ...m, best: wins ? wins[m.id] || 0 : m.best }));
    const me = list.find((m) => m.id === cache.me);
    // Fewest points lost per week played, so members who joined late compare fairly.
    const perWeek = (m) => m.lost / Object.keys(m.weeks).length;
    list.sort((a, b) => perWeek(a) - perWeek(b));
    const every = spread ? [...list, { ...spread, id: "spread", name: "Every favorite", best: null }] : list;
    const cls = (m) => (m.id === "spread" ? "spread" : m.id === cache.me ? "me" : "");
    const th = (t, title, c) => el("th", { scope: "col", title, class: c || "" }, t);
    const name = (m) => el("th", { scope: "row" }, m.name);

    // Compare like with like: only weeks where both have picks.
    let line = null;
    if (me && spread) {
      const both = nums.filter((w) => me.weeks[w] && spread.weeks[w]);
      const diff = both.reduce((t, w) => t + me.weeks[w].won - spread.weeks[w].won, 0);
      if (both.length)
        line = `Over ${both.length} week${both.length > 1 ? "s" : ""}, ${diff === 0 ? "you've matched" : `you're ${Math.abs(diff)} point${Math.abs(diff) === 1 ? "" : "s"} ${diff > 0 ? "ahead of" : "behind"}`} picking every favorite.`;
    }
    const max = Math.max(1, ...every.flatMap((m) => Object.values(m.weeks).map((t) => t.lost)));
    const opened = box.querySelector("details")?.open;
    Y.fill(
      box,
      el("div", { class: "head" }, el("strong", {}, "Season report"), line ? el("span", {}, line) : null),
      busy ? el("div", { class: "ype-muted" }, busy) : null,
      failed.length ? el("div", { class: "warn" }, `Couldn't load week ${failed.join(", ")}. Reload the page to try again.`) : null,
      nums.length
        ? el("div", { class: "scroll" },
            el("table", {},
              el("thead", {}, el("tr", {}, th("Team"), th("Lost per week", "Average points lost on wrong and missed picks"), th("Total lost"), th("Correct picks", "Of the picks made"), conf ? th("High confidence", "How often picks in the top third of confidence points were right") : null, th("Weeks won"))),
              el("tbody", {}, every.map((m) =>
                el("tr", { class: cls(m) }, name(m), el("td", {}, perWeek(m).toFixed(1)), el("td", {}, String(m.lost)), el("td", {}, pct(m.hit, m.of)), conf ? el("td", {}, pct(m.topHit, m.topOf)) : null, el("td", {}, m.best == null ? "–" : String(m.best)))
              ))
            ))
        : null,
      nums.length
        ? el("details", { open: opened },
            el("summary", {}, "Points lost by week"),
            el("div", { class: "scroll" },
              el("table", {},
                el("thead", {}, el("tr", {}, th("Team"), nums.map((w) => th(`W${w}`, `Week ${w}`, "wk")))),
                el("tbody", {}, every.map((m) =>
                  el("tr", { class: cls(m) }, name(m), nums.map((w) => {
                    const t = m.weeks[w];
                    const td = el("td", { class: "wk", title: t ? `Week ${w}: won ${t.won}, lost ${t.lost}` : `Week ${w}: no picks` }, t ? String(t.lost) : "–");
                    if (t) td.style.setProperty("background", `rgba(248, 81, 73, ${((t.lost / max) ** 2 * 0.6).toFixed(2)})`, "important");
                    return td;
                  }))
                ))
              )))
        : null,
      nums.length ? el("div", { class: "ype-muted small" }, "Finished weeks only. Missed picks and tied games count as lost.") : null
    );
  }

  // Your team id as remembered from My Picks.
  const meKey = () => `me:${Y.page.groupId}`;
  const savedTeam = async () => (await chrome.storage.local.get([meKey()]))[meKey()] || null;
  Y.rememberTeam = () => {
    // Only your own page has the pick form.
    if (Y.page.groupId && Y.page.teamId && $("#ysf-picks form")) chrome.storage.local.set({ [meKey()]: Y.page.teamId });
  };

  Y.showSeasonReport = async () => {
    const main = $("#yspmain") || document.body;
    if (!Y.page.groupId || $("#ype-season")) return;
    const box = el("section", { id: "ype-season" });
    const yahoo = readYahooTable();
    const first = [...main.children].find((c) => c.matches("table") || c.querySelector("table"));
    if ($("#ype-scores")) $("#ype-scores").after(box);
    else if (first) first.before(box);
    else main.append(box);

    let cache = (await chrome.storage.local.get([key()]))[key()];
    if (cache?.version !== VERSION) cache = { version: VERSION, me: null, weeks: {} };
    cache.me ||= findMe(document, $("table.ype-perf")) || (await savedTeam());
    if (yahoo) {
      cache.yahoo = yahoo;
      await chrome.storage.local.set({ [key()]: cache });
    }
    const cur = await Y.sendBg({ type: "espn:week", season: Y.page.season, week: null });
    const last = cur.ok && cur.seasonType === 2 && cur.week ? cur.week : 18;
    const failed = [];
    for (let w = 1; w <= last; w++) {
      if (cache.weeks[w]) continue;
      draw(box, cache, `Loading week ${w} of ${last}…`, failed);
      try {
        const r = await loadWeekScore(w);
        if (r.me) cache.me = r.me;
        if (r.unfinished) continue;
        cache.weeks[w] = r.data; // finished weeks never change, so keep them
        await chrome.storage.local.set({ [key()]: cache });
      } catch {
        failed.push(w);
      }
    }
    draw(box, cache, Object.keys(cache.weeks).length || failed.length ? null : "No finished weeks yet.", failed);
  };
})(window.YPE);
