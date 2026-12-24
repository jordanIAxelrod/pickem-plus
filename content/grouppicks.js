// "Group Picks" page: points lost, win chance ("playing to win"), your best
// move, a What-if scenario picker, and re-ranking.
(function (Y) {
  const { el, $, $$ } = Y;
  const MEMBER_LINK = /\/pickem\/\d+\/(\d+)/;
  const memberHref = (a) => (a.getAttribute("href") || "").match(MEMBER_LINK);

  const state = { sortMode: null, forced: {} };

  function findTable() {
    let best = null, bestRows = 0;
    for (const t of $$("table")) {
      if (t.closest("#ype-scores, #ype-claude, #ype-whatif")) continue;
      const rows = memberRows(t);
      if (rows.length > bestRows) {
        best = t;
        bestRows = rows.length;
      }
    }
    return best;
  }
  const memberRows = (t) => $$("tr", t).filter((r) => r.querySelector("td") && $$("a", r).some(memberHref));

  const LOSS_RX = /incorrect|loss|lose|wrong|miss/i;
  const WIN_RX = /correct|win/i;
  const cellResult = (td) => {
    const cls = [td.className, ...$$("[class]", td).map((n) => n.className)].join(" ");
    return LOSS_RX.test(cls) ? "loss" : WIN_RX.test(cls) ? "win" : null;
  };

  // Pull a team abbreviation and an optional confidence number from a cell.
  function cellPick(td) {
    const text = td.textContent.replace(/\s+/g, " ").trim();
    const m = text.match(/\b([A-Za-z]{2,3})\b/);
    const abbr = m ? Y.normAbbr(m[1]) : null;
    const num = text.match(/\((\d{1,2})\)|\b(\d{1,2})\b/);
    return { abbr, conf: abbr && num ? Number(num[1] || num[2]) : null };
  }

  // The "Your Picks: <team>" link in the page header tells us which row is you.
  function myTeamId(table) {
    for (const a of $$("a")) {
      if (table.contains(a)) continue;
      const m = memberHref(a);
      if (m && /your picks/i.test(a.parentElement?.textContent || "")) return m[1];
    }
    return Y.page.teamId;
  }

  function parse(table) {
    let anyConf = false;
    const members = memberRows(table).map((tr, i) => {
      if (tr.dataset.ypeIdx == null) tr.dataset.ypeIdx = String(i);
      const link = $$("a", tr).find(memberHref);
      const nameCell = link.closest("td");
      const picks = {};
      let fallbackLost = 0, fallbackWon = 0;
      for (const td of $$("td", tr)) {
        // Skip the team name and our own In play / Max cells (their chips
        // would otherwise read as picks on the next refresh).
        if (td === nameCell || td.classList.contains("ype-rem-col")) continue;
        const p = cellPick(td);
        if (!p.abbr) continue;
        if (p.conf) anyConf = true;
        const g = Y.gamesByAbbr?.[p.abbr];
        if (g) picks[g.id] = { side: g.home.abbr === p.abbr ? "home" : "away", conf: p.conf || 1, noConf: !p.conf, td, abbr: p.abbr };
        else {
          const r = cellResult(td);
          if (r === "loss") fallbackLost += p.conf || 1;
          if (r === "win") fallbackWon += p.conf || 1;
        }
      }
      return { tr, nameCell, id: memberHref(link)[1], picks, fallbackLost, fallbackWon, originalIndex: Number(tr.dataset.ypeIdx) };
    });
    // Games that locked without a pick are points lost too.
    // So are the numbers left over by picks saved without one.
    const locked = Y.week.games.filter((g) => g.state !== "pre");
    for (const m of members) {
      const made = Object.values(m.picks);
      if (anyConf) for (const p of made) if (p.noConf) p.conf = 0;
      const wasted = locked.filter((g) => !m.picks[g.id] || (anyConf && m.picks[g.id].noConf)).length;
      if (made.length) m.fallbackLost += Y.missedPoints(made.map((p) => p.conf), Y.week.games.length, wasted, anyConf);
    }
    return { members, confidence: anyConf };
  }

  const pct = (x) => (x >= 0.995 ? ">99%" : x > 0 && x < 0.005 ? "<1%" : `${Math.round(x * 100)}%`);

  function tintCells(members) {
    const games = Object.fromEntries(Y.week.games.map((g) => [g.id, g]));
    for (const m of members) {
      for (const [gid, pk] of Object.entries(m.picks)) {
        const g = games[gid];
        const td = pk.td;
        td.classList.remove("ype-cell-win", "ype-cell-loss", "ype-cell-winning", "ype-cell-losing", "ype-cell-forced");
        const f = state.forced[gid];
        if (f) td.classList.add(f === pk.side ? "ype-cell-win" : "ype-cell-loss", "ype-cell-forced");
        else if (g.state !== "pre") {
          const st = Y.teamStatus(pk.abbr);
          const live = g.state === "in";
          if (st === "win") td.classList.add(live ? "ype-cell-winning" : "ype-cell-win");
          if (st === "lose") td.classList.add(live ? "ype-cell-losing" : "ype-cell-loss");
          if (st === "tie" && !live) td.classList.add("ype-cell-loss"); // final ties count as lost
        }
      }
    }
  }

  function badges(members, results, mine) {
    for (const m of members) {
      const r = results.get(m.id);
      let badge = $(".ype-lost-badge", m.nameCell);
      if (!badge) {
        badge = el("span", { class: "ype-lost-badge" });
        m.nameCell.append(badge);
      }
      const hasPicks = Object.keys(m.picks).length > 0;
      // Out only if no line of play wins: as picked, against the board, or
      // against how rivals are likely to play.
      const out = r.asPicked === 0 && r.bestVsBoard === 0 && r.toWin === 0 && r.moveWin === 0;
      // Can still win, but only if rivals don't play it right.
      const needsHelp = !out && r.toWin === 0;
      Y.fill(
        badge,
        el("span", { class: "ype-rank" }),
        hasPicks ? el("span", { class: "n", title: "Points lost on wrong and missed picks" }, `${r.lost + m.fallbackLost} lost`) : el("span", { class: "n none" }, "no picks"),
        el(
          "span",
          {
            class: `w${out || needsHelp ? " out" : ""}`,
            title:
              `Chance to win the week\n` +
              `If everyone plays to win: ${pct(r.toWin)}\n` +
              `If nobody changes picks: ${pct(r.asPicked)}\n` +
              `"Playing to win" means switching picks on games that haven't started, or using unused points, whenever that raises your chance.`,
          },
          out ? "eliminated" : needsHelp ? "needs help" : `Win ${pct(r.toWin)}`
        )
      );
      m.tr.classList.toggle("ype-me", m.id === mine);
    }
  }

  function bestMoveCard(members, results, mine) {
    const box = $("#ype-bestmove");
    if (!box) return;
    const me = members.find((m) => m.id === mine);
    const r = me && results.get(me.id);
    if (!r) return Y.fill(box);
    const games = Object.fromEntries(Y.week.games.map((g) => [g.id, g]));
    // Only suggest a move that actually raises your chance.
    const helps = r.moveWin > r.keepWin + 0.005;
    const lines = (helps ? r.switches : []).map((s) => {
      const g = games[s.gameId];
      const team = s.side === "home" ? g.home : g.away;
      const other = s.side === "home" ? g.away : g.home;
      const pts = s.conf > 1 ? ` (${s.conf} pts)` : "";
      return s.had ? `Switch to ${team.abbr} over ${other.abbr}${pts}` : `Pick ${team.abbr} over ${other.abbr}${pts}`;
    });
    Y.fill(
      box,
      el("div", { class: "t" }, "Your chance to win the week"),
      el("div", { class: "big" }, pct(r.toWin)),
      el("div", { class: "ype-muted" }, "if everyone plays to win"),
      el("div", { class: "ype-muted" }, `${pct(r.asPicked)} if nobody changes picks`),
      lines.length
        ? el(
            "div",
            { class: "moves" },
            el("div", { class: "t" }, "Best move"),
            lines.map((l) => el("div", { class: "mv" }, l)),
            el("div", { class: "ype-muted" }, `${pct(r.keepWin)} → ${pct(r.moveWin)} against how rivals are likely to play`)
          )
        : el(
            "div",
            { class: "ype-muted moves" },
            r.asPicked === 0 && r.bestVsBoard === 0 && r.toWin === 0 && r.moveWin === 0
              ? "No path to first this week."
              : r.toWin === 0
                ? "Your best shot is to keep your picks and hope rivals don't play it right."
                : "Your current picks are already your best shot."
          )
    );
  }

  // ---------------------------------------------------------------- What-if
  function whatIf(table) {
    let box = $("#ype-whatif");
    if (!box) {
      box = el("section", { id: "ype-whatif" });
      table.before(box);
    }
    const games = Y.week.games.filter((g) => g.state !== "post").sort((a, b) => new Date(a.date) - new Date(b.date));
    const anyForced = Object.keys(state.forced).length > 0;
    const side = (g, s) => {
      const t = g[s];
      const ph = Y.homeWinProb(g);
      const p = s === "home" ? ph : 1 - ph;
      const on = state.forced[g.id] === s;
      return el(
        "button",
        {
          class: `ype-wi-team${on ? " on" : ""}${state.forced[g.id] && !on ? " off" : ""}`,
          title: on ? "Click to clear" : `What if ${t.name} win?`,
          onclick: () => {
            if (on) delete state.forced[g.id];
            else state.forced[g.id] = s;
            Y.enhanceGroupPicks();
          },
        },
        el("img", { src: t.logo, alt: "" }),
        el("span", { class: "abbr" }, t.abbr),
        g.state === "in" ? el("span", { class: "sc" }, String(t.score)) : null,
        el("span", { class: "p" }, pct(p))
      );
    };
    Y.fill(
      box,
      el(
        "div",
        { class: "ype-wi-main" },
        el(
          "div",
          { class: "ype-wi-head" },
          el("h3", {}, "What if…"),
          el("span", { class: "ype-muted" }, games.length ? "Click a team to make it win. Lost points, ranks and win chances update." : "Every game is final."),
          anyForced ? el("button", { class: "ype-seg", onclick: () => { state.forced = {}; Y.enhanceGroupPicks(); } }, "Reset") : null
        ),
        games.length
          ? el(
              "div",
              { class: "ype-wi-games" },
              games.map((g) =>
                el(
                  "div",
                  { class: `ype-wi-game ${g.state}` },
                  el("div", { class: "st" }, g.state === "in" ? g.detail : new Date(g.date).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })),
                  side(g, "away"),
                  side(g, "home")
                )
              )
            )
          : null
      ),
      el("div", { id: "ype-bestmove" })
    );
    box.classList.toggle("scenario", anyForced);
  }

  // ------------------------------------------------------ Points remaining
  // "In play" and "Max" columns, shown once the Sunday late window (4 PM ET)
  // is reached: every game that kicks off earlier is final (or decided in the
  // What-if). In play lists each team's undecided picks with their confidence
  // points; Max is the most the team can still finish with.
  const ET = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", hourCycle: "h23" });
  function isEarly(g) {
    const parts = Object.fromEntries(ET.formatToParts(new Date(g.date)).map((p) => [p.type, p.value]));
    return ["Thu", "Fri", "Sat"].includes(parts.weekday) || (parts.weekday === "Sun" && Number(parts.hour) < 16);
  }

  function remainingColumns(table, members, results, confidence) {
    $("#ype-remaining")?.remove(); // earlier versions showed a separate card
    const games = Y.week.games;
    // Every game that isn't final is listed, What-if games included (their
    // picks are marked as winning or losing).
    const settled = (g) => g.state === "post" || !!state.forced[g.id];
    const left = games.filter((g) => g.state !== "post");
    const show = left.length > 0 && games.filter(isEarly).every(settled);
    table.classList.toggle("ype-has-rem", show);
    if (!show) {
      restoreHeader(table);
      $$(".ype-rem-col", table).forEach((c) => c.remove());
      return;
    }
    const leftIds = new Set(left.map((g) => g.id));
    const allConf = confidence ? games.map((_, i) => i + 1) : null;
    const byRow = new Map();
    for (const m of members) {
      if (!Object.keys(m.picks).length) continue;
      const r = results.get(m.id);
      const live = Object.entries(m.picks)
        .filter(([gid]) => leftIds.has(gid))
        .map(([gid, pk]) => {
          const g = games.find((x) => x.id === gid);
          const f = state.forced[gid];
          return { abbr: pk.abbr, conf: confidence ? pk.conf : 1, g, what: f ? (f === pk.side ? "win" : "lose") : "" };
        })
        .sort((x, y) => y.conf - x.conf);
      // Games with no pick showing (not made yet, or hidden by Yahoo until
      // kickoff) that can still be picked: count the largest unused values.
      const open = left.filter((g) => !m.picks[g.id] && g.state === "pre");
      const unpicked = open.length;
      let hidden = 0;
      if (unpicked) {
        if (confidence) {
          const used = new Set(Object.values(m.picks).map((p) => p.conf));
          hidden = allConf.filter((v) => !used.has(v)).sort((x, y) => y - x).slice(0, unpicked).reduce((t, v) => t + v, 0);
        } else hidden = unpicked;
      }
      // Points still to come: open picks, plus What-if winners on games that
      // haven't started (What-if results on games underway are already in
      // the team's points).
      const counts = (p) => (p.what ? p.what === "win" && p.g.state === "pre" : true);
      const inPlay = live.filter(counts).reduce((t, p) => t + p.conf, 0) + hidden;
      byRow.set(m.tr, { live, open, unpicked, hidden, inPlay, max: r.won + m.fallbackWon + inPlay });
    }

    const chip = (p) =>
      el(
        "span",
        {
          class: `ype-rem-pick ${p.g.state} ${p.what}`,
          title: `${p.g.away.abbr} @ ${p.g.home.abbr}${p.g.state === "in" ? " (in progress)" : ""}${p.what ? ` (What-if: ${p.what === "win" ? "wins" : "loses"})` : ""}`,
        },
        el("b", {}, p.abbr),
        confidence ? el("span", {}, String(p.conf)) : null
      );
    // Two cells at the end of every row: header cells on the "Points"
    // header row, data on member rows, blanks elsewhere so columns line up.
    for (const tr of $$("tr", table)) {
      let cells = $$(":scope > .ype-rem-col", tr);
      if (cells.length !== 2) {
        cells.forEach((c) => c.remove());
        const isHead = !byRow.has(tr) && !members.some((m) => m.tr === tr) && /points/i.test(tr.lastElementChild?.textContent || "");
        const tag = isHead || tr.parentElement.tagName === "THEAD" ? "th" : "td";
        cells = [el(tag, { class: "ype-rem-col inplay" }), el(tag, { class: "ype-rem-col max" })];
        tr.append(...cells);
        if (isHead) tr.classList.add("ype-rem-head");
      }
      const x = byRow.get(tr);
      if (!x) continue;
      Y.fill(
        cells[0],
        el(
          "div",
          { class: "ype-rem-picks" },
          x.live.map(chip),
          x.open.map((g, k) =>
            el(
              "span",
              {
                class: "ype-rem-pick unknown",
                title: `${g.away.abbr} @ ${g.home.abbr}: pick not showing yet (Yahoo hides it until kickoff). ${confidence ? "Counted at their largest unused value." : ""}`,
              },
              el("b", {}, `${g.away.abbr}/${g.home.abbr}`),
              confidence ? el("span", {}, k === 0 && x.open.length > 1 ? `${x.hidden} total` : x.open.length > 1 ? "" : String(x.hidden)) : null
            )
          ),
          !x.live.length && !x.open.length ? el("span", { class: "ype-muted" }, "-") : null
        )
      );
      cells[1].textContent = String(x.max);
    }
    labelHeader(table, members);
  }

  // Put "Points / In play / Max" over the columns they belong to, matched by
  // on-screen position: Yahoo's header row can have a different number of
  // cells from the team rows, so appending labels can land a column off.
  function restoreHeader(table) {
    for (const c of $$("[data-ype-orig]", table)) {
      c.textContent = c.dataset.ypeOrig;
      delete c.dataset.ypeOrig;
    }
    for (const c of $$("th.ype-rem-col", table)) c.textContent = "";
  }
  function labelHeader(table, members) {
    restoreHeader(table);
    const head = $("tr.ype-rem-head", table);
    const row = members.map((m) => m.tr).find((tr) => tr.querySelector(":scope > .ype-rem-col"));
    if (!head || !row) return;
    const inplay = row.querySelector(":scope > .ype-rem-col.inplay");
    const targets = [
      [inplay.previousElementSibling, "Points"],
      [inplay, "In play"],
      [row.querySelector(":scope > .ype-rem-col.max"), "Max"],
    ];
    const hcells = [...head.cells];
    const over = (c) => {
      const r = c.getBoundingClientRect();
      const x = r.left + r.width / 2;
      return hcells.find((h) => {
        const hr = h.getBoundingClientRect();
        return hr.width && x >= hr.left && x < hr.right;
      });
    };
    const set = (h, text) => {
      if (!h.classList.contains("ype-rem-col") && h.dataset.ypeOrig == null) h.dataset.ypeOrig = h.textContent;
      h.textContent = text;
    };
    const used = new Set();
    for (const [cell, text] of targets) {
      const h = cell && over(cell);
      if (!h || used.has(h)) continue;
      used.add(h);
      set(h, text);
      if (text === "Max") h.title = "Most points this team can still finish with";
    }
    // Yahoo's own "Points" label, if it isn't over the points column.
    for (const h of hcells) if (!used.has(h) && !h.classList.contains("ype-rem-col") && /^\s*points\s*$/i.test(h.textContent)) set(h, "");
  }

  // ---------------------------------------------------------------- main
  Y.enhanceGroupPicks = () => {
    const table = findTable();
    if (!table || !Y.week?.games?.length) return;
    table.classList.add("ype-table", "ype-group-table");
    const { members, confidence } = parse(table);
    if (!members.length) return;

    const mine = myTeamId(table);
    const sim = Y.simulateWeek({ members, games: Y.week.games, forced: state.forced, confidence });
    const results = new Map(sim.map((r) => [r.id, r]));

    whatIf(table);
    tintCells(members);
    badges(members, results, mine);
    bestMoveCard(members, results, mine);
    remainingColumns(table, members, results, confidence);

    if (!$("#ype-group-tools")) {
      table.before(
        el(
          "div",
          { id: "ype-group-tools" },
          el("span", { class: "ype-muted" }, "Rank by"),
          el("button", { class: "ype-seg", "data-mode": "lost", onclick: () => setMode("lost") }, "Fewest points lost"),
          el("button", { class: "ype-seg", "data-mode": "win", onclick: () => setMode("win") }, "Win chance"),
          el("button", { class: "ype-seg", "data-mode": "default", onclick: () => setMode("default") }, "Yahoo default")
        )
      );
    }
    if (state.sortMode == null) state.sortMode = Y.settings.rankByLost ? "lost" : "default";
    applySort(members, results);
  };

  function setMode(m) {
    state.sortMode = m;
    Y.enhanceGroupPicks();
  }

  function applySort(members, results) {
    const mode = state.sortMode;
    $$("#ype-group-tools .ype-seg").forEach((b) => b.classList.toggle("on", b.dataset.mode === mode));
    const hasPicks = (m) => Object.keys(m.picks).length > 0;
    const lost = (m) => (hasPicks(m) ? results.get(m.id).lost + m.fallbackLost : Infinity);
    const won = (m) => results.get(m.id).won + m.fallbackWon;
    const win = (m) => results.get(m.id).toWin;
    const cmp = {
      lost: (a, b) => lost(a) - lost(b) || won(b) - won(a) || a.originalIndex - b.originalIndex,
      win: (a, b) => win(b) - win(a) || lost(a) - lost(b) || a.originalIndex - b.originalIndex,
      default: (a, b) => a.originalIndex - b.originalIndex,
    }[mode];
    const sorted = [...members].sort((a, b) => cmp(a, b) || 0);
    const parent = members[0].tr.parentElement;
    const tail = $$(":scope > tr", parent).filter(
      (r) => !members.some((m) => m.tr === r) && members.some((m) => m.tr.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING)
    );
    let rank = 0, prev = null;
    const key = mode === "win" ? win : lost;
    sorted.forEach((m, i) => {
      parent.append(m.tr);
      const rankEl = $(".ype-lost-badge .ype-rank", m.tr);
      if (mode !== "default" && hasPicks(m)) {
        const k = key(m);
        if (prev == null || k !== prev) rank = i + 1;
        prev = k;
        rankEl.textContent = `#${rank}`;
      } else rankEl.textContent = "";
    });
    tail.forEach((r) => parent.append(r));
  }
})(window.YPE);
