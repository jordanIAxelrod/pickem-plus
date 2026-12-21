// "My Picks" page: spreads column, live scores, points-lost summary,
// and a parser the Claude panel uses to read and fill the pick form.
(function (Y) {
  const { el, $, $$ } = Y;

  // Read every matchup row of #ysf-picks-table into a plain object.
  Y.parsePicksTable = () => {
    const table = $("#ysf-picks-table");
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
          result = st === "win" ? "win" : st === "lose" ? "loss" : "push";
        } else if (statusCell?.classList.contains("yspNflPickWin") || /\bCorrect\b/.test(resultText)) result = "win";
        else if (statusCell?.classList.contains("yspNflPickLoss") || /Incorrect/.test(resultText)) result = "loss";
        else if (/Push/.test(resultText)) result = "push";
        const confCell = confIdx >= 0 ? $$(":scope > td", tr)[confIdx] : $("td.confidence, td.conf", tr);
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
      else if (r.result === "push") continue;
      else if (r.pickedId) {
        const g = Y.gameForYahooGid(r.gid);
        if (g?.state === "in") live += weight(r);
        else pending += weight(r);
      }
    }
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

  Y.enhanceMyPicks = () => {
    const rows = Y.parsePicksTable();
    if (!rows.length) return;
    $("#ysf-picks-table").classList.add("ype-table");
    addSpreadColumn(rows);
    addLiveStatus(rows);
    summary(rows);
  };
})(window.YPE);
