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
        if (td === nameCell) continue;
        const p = cellPick(td);
        if (!p.abbr) continue;
        if (p.conf) anyConf = true;
        const g = Y.gamesByAbbr?.[p.abbr];
        if (g) picks[g.id] = { side: g.home.abbr === p.abbr ? "home" : "away", conf: p.conf || 1, td, abbr: p.abbr };
        else {
          const r = cellResult(td);
          if (r === "loss") fallbackLost += p.conf || 1;
          if (r === "win") fallbackWon += p.conf || 1;
        }
      }
      return { tr, nameCell, id: memberHref(link)[1], picks, fallbackLost, fallbackWon, originalIndex: Number(tr.dataset.ypeIdx) };
    });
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
      const out = r.toWin === 0 && r.asPicked === 0;
      Y.fill(
        badge,
        el("span", { class: "ype-rank" }),
        hasPicks ? el("span", { class: "n", title: "Points lost on incorrect picks" }, `${r.lost + m.fallbackLost} lost`) : el("span", { class: "n none" }, "no picks"),
        el(
          "span",
          {
            class: `w${out ? " out" : ""}`,
            title: `Chance to win the week\nAs picked now: ${pct(r.asPicked)}\nPlaying to win (switching games that haven't started): ${pct(r.toWin)}`,
          },
          out ? "eliminated" : `Win ${pct(r.toWin)}`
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
    const lines = r.switches.map((s) => {
      const g = games[s.gameId];
      const team = s.side === "home" ? g.home : g.away;
      const other = s.side === "home" ? g.away : g.home;
      return s.had ? `Switch to ${team.abbr} over ${other.abbr}${s.conf > 1 ? ` (${s.conf} pts)` : ""}` : `Pick ${team.abbr} over ${other.abbr}`;
    });
    Y.fill(
      box,
      el("div", { class: "t" }, "Your chance to win the week"),
      el("div", { class: "big" }, pct(r.toWin)),
      el("div", { class: "ype-muted" }, "if everyone plays to win"),
      el("div", { class: "ype-muted" }, `${pct(r.asPicked)} if nobody changes picks`),
      lines.length
        ? el("div", { class: "moves" }, el("div", { class: "t" }, "Best move"), lines.map((l) => el("div", { class: "mv" }, l)))
        : el("div", { class: "ype-muted moves" }, r.toWin === 0 ? "No path to first this week." : "Your current picks are already your best shot.")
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
