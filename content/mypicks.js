// "My Picks" page: spreads column, live scores, points-lost summary,
// and a parser the Claude panel uses to read and fill the pick form.
(function (Y) {
  const { el, $, $$ } = Y;

  // Read every matchup row of #ysf-picks-table into a plain object.
  // `root` can be a picks page for another week that was loaded separately.
  Y.parsePicksTable = (root = document) => {
    const table = $("#ysf-picks-table", root);
    if (!table) return [];
    // Confidence leagues show a "Confidence Points" column; find it by header text.
    const headCells = $$("thead tr:last-child > th, thead tr:last-child > td", table);
    const confIdx = headCells.findIndex((th) => /confidence/i.test(th.textContent));
    return $$("tbody tr.matchup, tbody tr", table)
      .filter((tr, i, a) => a.indexOf(tr) === i)
      .map((tr) => {
        const radios = $$('input[type="radio"]', tr);
        const favCell = $("td.favorite", tr);
        const dogCell = $("td.underdog", tr);
        if (!favCell || !dogCell) return null;
        const gid =
          radios[0]?.name.replace(/^p/, "") ||
          ($('[id^="info-gid-"]', tr)?.id || "").replace("info-gid-", "") ||
          (tr.innerHTML.match(/game_id=(\d{11})/) || [])[1];
        if (!gid) return null;
        const fav = radios.find((r) => r.id.startsWith("pf")) || radios[0] || null;
        const dog = radios.find((r) => r.id.startsWith("pu")) || radios[1] || null;
        const favHome = !!favCell.querySelector("em")?.textContent.includes("@");
        const team = (radio, cell) => {
          const href = cell.querySelector('a[href*="/nfl/teams/"]')?.getAttribute("href") || "";
          const slug = (href.match(/teams\/([^/]+)/) || [])[1];
          const id = radio?.value || String(Y.SLUG_TO_YAHOO_ID[slug] || "");
          return {
            id,
            abbr: Y.YAHOO_ID_TO_ESPN[Number(id)] || null,
            name: (cell.querySelector("a")?.textContent || cell.textContent || "").replace("@", "").trim(),
            radio,
          };
        };
        const f = team(fav, favCell);
        const d = team(dog, dogCell);
        const confSelect = $("select", tr);
        const pointsCell = $("td.stat.score, td.score", tr);
        const statusCell = $("td.l, td.status", tr);
        const resultText = statusCell?.textContent || "";
        const picked = radios.find((r) => r.checked) || null;
        // Decide the result from the final score when ESPN has it; Yahoo marks
        // results differently on different pages (text, classes or icons).
        let result = null;
        const g = Y.gameForYahooGid(gid);
        const pickedAbbr = picked ? Y.YAHOO_ID_TO_ESPN[Number(picked.value)] : null;
        if (g && g.state === "post" && pickedAbbr) {
          const st = Y.teamStatus(pickedAbbr);
          result = st === "win" ? "win" : "loss"; // a tied game counts as lost
        } else if (statusCell?.classList.contains("yspNflPickWin") || /\bCorrect\b/.test(resultText)) result = "win";
        else if (statusCell?.classList.contains("yspNflPickLoss") || /Incorrect/.test(resultText)) result = "loss";
        else if (/Push/.test(resultText)) result = "loss";
        const confCell = confIdx >= 0 ? $$(":scope > td", tr)[confIdx] : $("td.conf-score, td.confidence, td.conf", tr);
        const confInput = confCell?.querySelector("input:not([type=radio]), select");
        const confValue = confSelect
          ? Number(confSelect.value) || null
          : Number(confInput?.value) || Number((confCell?.textContent || "").match(/\d+/)?.[0]) || null;
        return {
          tr,
          gid,
          home: favHome ? f : d,
          away: favHome ? d : f,
          favorite: f,
          underdog: d,
          locked: !radios.length || radios.every((r) => r.disabled),
          pickedId: picked?.value || null,
          confSelect,
          confCell,
          confInput,
          confValue,
          isConfidence: confIdx >= 0 || !!confSelect,
          points: pointsCell ? Number(pointsCell.textContent.trim()) : NaN,
          pointsCell,
          statusCell,
          result,
        };
      })
      .filter(Boolean);
  };

  Y.detectConfidence = (rows) => {
    const sel = rows.find((r) => r.confSelect)?.confSelect;
    if (!sel && !rows.some((r) => r.isConfidence)) return null;
    const values = sel
      ? [...sel.options].map((o) => Number(o.value)).filter((n) => n > 0)
      : rows.map((_, i) => i + 1);
    // Values already used by locked games can't be reassigned.
    const lockedUsed = rows.filter((r) => r.locked && r.confValue).map((r) => r.confValue);
    return { values: values.filter((v) => !lockedUsed.includes(v)) };
  };

  function addSpreadColumn(rows) {
    const table = $("#ysf-picks-table");
    if (!table) return;
    if (!$("th.ype-spread", table)) {
      const vsTh = $("thead th.vs", table);
      vsTh?.after(el("th", { class: "ype-spread", scope: "col" }, "Line"));
      const foot = $("tfoot td[colspan]", table);
      if (foot) foot.colSpan = Number(foot.colSpan) + 1;
    }
    for (const r of rows) {
      const g = Y.gameForYahooGid(r.gid);
      let cell = $("td.ype-spread", r.tr);
      if (!cell) {
        cell = el("td", { class: "ype-spread" });
        $("td.vs", r.tr)?.after(cell);
      }
      if (!g?.odds?.details) {
        Y.fill(cell, el("span", { class: "ype-muted" }, "—"));
        continue;
      }
      const favAbbr = r.favorite.abbr;
      const dogAbbr = r.underdog.abbr;
      Y.fill(cell,
        el(
          "div",
          { class: "ype-line" },
          el("span", { class: "ype-chip fav" }, `${favAbbr} ${Y.fmtSpreadFor(g, favAbbr)}`),
          el("span", { class: "ype-chip dog" }, `${dogAbbr} ${Y.fmtSpreadFor(g, dogAbbr)}`)
        ),
        g.odds.overUnder ? el("div", { class: "ype-ou" }, `O/U ${g.odds.overUnder}`) : null
      );
      cell.title = `${g.odds.details}${g.odds.provider ? " (" + g.odds.provider + ")" : ""}`;
    }
  }

  function addLiveStatus(rows) {
    for (const r of rows) {
      const g = Y.gameForYahooGid(r.gid);
      r.tr.classList.remove("ype-row-winning", "ype-row-losing");
      $(".ype-live", r.tr)?.remove();
      if (!g || g.state !== "in") continue;
      r.statusCell?.prepend(
        el(
          "div",
          { class: "ype-live" },
          el("span", { class: "ype-live-dot" }),
          `${g.away.abbr} ${g.away.score} – ${g.home.abbr} ${g.home.score} · ${g.detail}`
        )
      );
      const pickAbbr = Y.YAHOO_ID_TO_ESPN[Number(r.pickedId)];
      const st = pickAbbr && Y.teamStatus(pickAbbr);
      if (st === "win") r.tr.classList.add("ype-row-winning");
      if (st === "lose") r.tr.classList.add("ype-row-losing");
    }
  }

  function summary(rows) {
    const weight = (r) => r.confValue || 1;
    let earned = 0, lost = 0, pending = 0, live = 0;
    for (const r of rows) {
      if (r.result === "win") earned += r.confValue || (Number.isFinite(r.points) && r.points > 0 ? r.points : 1);
      else if (r.result === "loss") lost += weight(r);
      else if (r.pickedId) {
        const g = Y.gameForYahooGid(r.gid);
        if (g?.state === "in") live += weight(r);
        else pending += weight(r);
      }
    }
    // Games that locked with no pick at all.
    const made = rows.filter((r) => r.pickedId || r.result);
    const missed = made.length ? rows.filter((r) => !r.pickedId && !r.result && !r.confValue && (Y.gameForYahooGid(r.gid)?.state || "pre") !== "pre").length : 0;
    lost += Y.missedPoints(made.map((r) => r.confValue), rows.length, missed, made.some((r) => r.confValue));
    let box = $("#ype-summary");
    if (!box) {
      box = el("div", { id: "ype-summary" });
      $("#ysf-picks-table")?.before(box);
    }
    const stat = (label, val, cls) => el("div", { class: `ype-stat ${cls}` }, el("div", { class: "v" }, String(val)), el("div", { class: "l" }, label));
    Y.fill(box,
      stat("Points lost", lost, "lost"),
      stat("Points won", earned, "won"),
      stat("In play", live, "live"),
      stat("Still to play", pending, "pending")
    );
  }

  // ------------------------------------------------- Filling the pick form
  const fire = (n, ...types) => types.forEach((t) => n.dispatchEvent(new Event(t, { bubbles: true })));
  const setConf = (input, v) => {
    input.value = String(v);
    fire(input, "input", "change");
  };

  // Fill the form with picks [{ gid, teamId, conf }]. Never saves. Returns how
  // many were filled and which confidence values have to be set by hand.
  Y.fillPicks = (picks) => {
    if (!Y.filling) Y.markEdited(picks.map((p) => p.gid));
    const byGid = Object.fromEntries(Y.parsePicksTable().map((r) => [r.gid, r]));
    const wanted = [];
    let filled = 0;
    for (const p of picks) {
      const r = byGid[p.gid];
      if (!r || r.locked) continue;
      const team = [r.home, r.away].find((t) => t.radio && t.radio.value === p.teamId);
      if (!team) continue;
      if (!team.radio.checked) team.radio.click();
      fire(team.radio, "change");
      if (p.conf) {
        const input = r.confSelect || r.confInput;
        if (input) setConf(input, p.conf);
        wanted.push({ input, conf: p.conf, name: team.name });
      }
      r.tr.classList.add("ype-filled");
      filled++;
    }
    // Checked at the end: the page may move values around as they're set.
    const manual = wanted.filter((w) => !w.input || Number(w.input.value) !== w.conf).map((w) => `${w.name}: ${w.conf}`);
    return { filled, manual };
  };

  // The safest pick for one game: the favorite by the line.
  Y.spreadPick = (r, g) => {
    const s = Y.fmtSpreadFor(g, r.home.abbr);
    const line = s === "PK" ? 0 : s == null ? NaN : Number(s); // home team's line
    // No line, or a pick'em: go with the team Yahoo lists as the favorite.
    const team = line < 0 ? r.home : line > 0 ? r.away : r.favorite;
    return { gid: r.gid, teamId: team.id, size: Math.abs(line) || 0, noLine: Number.isNaN(line) };
  };

  // Favorites by the line, most confidence on the biggest spreads. Unless
  // `all`, games you already picked (and their confidence values) are kept.
  function spreadPicks(rows, all) {
    const open = rows.filter((r) => !r.locked && (Y.gameForYahooGid(r.gid)?.state ?? "pre") === "pre");
    const todo = open.filter((r) => all || !r.pickedId);
    const ranked = todo
      .map((r) => Y.spreadPick(r, Y.gameForYahooGid(r.gid)))
      .sort((a, b) => b.size - a.size);
    const conf = Y.detectConfidence(rows);
    if (conf) {
      const doing = new Set(todo);
      const kept = new Set(rows.filter((r) => !doing.has(r) && r.pickedId).map((r) => r.confValue));
      const free = conf.values.filter((v) => !kept.has(v)).sort((a, b) => b - a);
      ranked.forEach((p, i) => (p.conf = free[i]));
    }
    return ranked;
  }

  let undo = null; // puts the form back as it was before the last fill
  function fillFromSpreads(all) {
    const rows = Y.parsePicksTable();
    const picks = spreadPicks(rows, all);
    const ties = Y.tiebreakers(document, rows, Y.week.games).filter((t) => t.value != null && (all || !t.saved));
    if (picks.length || ties.length) {
      const before = picks.map((p) => {
        const r = rows.find((x) => x.gid === p.gid);
        const input = r.confSelect || r.confInput;
        return { tr: r.tr, radios: [r.home.radio, r.away.radio].filter(Boolean).map((n) => [n, n.checked]), input, value: input?.value };
      });
      undo = () => {
        Y.filling = true;
        for (const t of ties) Y.setTiebreaker(t.input, t.saved);
        for (const b of before) {
          for (const [n, on] of b.radios) n.checked = on;
          b.radios.forEach(([n]) => fire(n, "change"));
          if (b.input) setConf(b.input, b.value);
          b.tr.classList.remove("ype-filled");
        }
        Y.filling = false;
      };
    }
    Y.filling = true; // so autopilot doesn't take these for your own edits
    const res = picks.length ? Y.fillPicks(picks) : { filled: 0, manual: [] };
    for (const t of ties) Y.setTiebreaker(t.input, t.value);
    Y.filling = false;
    if (picks.length || ties.length) Y.rememberSafest?.(picks, ties);
    prefillBar({ ...res, ties: ties.length, noLine: picks.filter((p) => p.noLine).length, conf: picks.some((p) => p.conf) });
    Y.enhanceMyPicks();
  }

  function prefillBar({ filled, manual, noLine, conf, ties = 0 }) {
    let bar = $("#ype-prefill");
    if (!bar) {
      bar = el("div", { id: "ype-prefill" });
      ($("#ype-summary") || $("#ysf-picks-table")).before(bar);
    }
    const n = [filled && `${filled} pick${filled === 1 ? "" : "s"}`, ties && `${ties} tiebreaker answer${ties === 1 ? "" : "s"}`].filter(Boolean).join(" and ");
    Y.fill(
      bar,
      el(
        "div",
        { class: "msg" },
        n
          ? [el("strong", {}, `Filled ${n} from the spread. Not saved yet. `), `${filled ? `Favorites${conf ? ", with the most points on the biggest spreads" : ""}. ` : ""}Review, then press Yahoo's Save.`]
          : "Your current picks were left as they are.",
        noLine ? el("div", { class: "ype-muted" }, `${noLine} without a line yet: used Yahoo's favorite.`) : null,
        manual.length ? el("div", { class: "warn" }, `Set these confidence points yourself: ${manual.join(", ")}`) : null
      ),
      n
        ? el("button", { type: "button", onclick: () => { undo?.(); undo = null; prefillBar({ filled: 0, manual: [] }); Y.enhanceMyPicks(); } }, "Undo")
        : null,
      el("button", { type: "button", title: "Replaces every open pick, including ones you already made", onclick: () => fillFromSpreads(true) }, "Use spreads for all games")
    );
  }

  // Runs once per page load: fills only open games that have no pick.
  Y.prefillFromSpreads = () => {
    if (!Y.week || !Y.parsePicksTable().some((r) => !r.locked)) return;
    if (Y.settings.prefillSpread) fillFromSpreads(false);
    else prefillBar({ filled: 0, manual: [] });
  };

  Y.enhanceMyPicks = () => {
    const rows = Y.parsePicksTable();
    if (!rows.length) return;
    $("#ysf-picks-table").classList.add("ype-table");
    addSpreadColumn(rows);
    addLiveStatus(rows);
    summary(rows);
  };
})(window.YPE);
