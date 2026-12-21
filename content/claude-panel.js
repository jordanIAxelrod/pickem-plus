// "Make my picks with Claude" button + side panel.
(function (Y) {
  const { el, $, $$ } = Y;
  const RISKS = [
    ["safe", "Safe", "Chalk. Ride the favorites."],
    ["balanced", "Balanced", "Best expected points."],
    ["bold", "Bold", "A few value upsets."],
    ["yolo", "YOLO", "Swing for the fences."],
  ];
  let lastResult = null;

  const TEAMS = {
    ARI: "Arizona Cardinals", ATL: "Atlanta Falcons", BAL: "Baltimore Ravens", BUF: "Buffalo Bills", CAR: "Carolina Panthers",
    CHI: "Chicago Bears", CIN: "Cincinnati Bengals", CLE: "Cleveland Browns", DAL: "Dallas Cowboys", DEN: "Denver Broncos",
    DET: "Detroit Lions", GB: "Green Bay Packers", HOU: "Houston Texans", IND: "Indianapolis Colts", JAX: "Jacksonville Jaguars",
    KC: "Kansas City Chiefs", LAC: "Los Angeles Chargers", LAR: "Los Angeles Rams", LV: "Las Vegas Raiders", MIA: "Miami Dolphins",
    MIN: "Minnesota Vikings", NE: "New England Patriots", NO: "New Orleans Saints", NYG: "New York Giants", NYJ: "New York Jets",
    PHI: "Philadelphia Eagles", PIT: "Pittsburgh Steelers", SEA: "Seattle Seahawks", SF: "San Francisco 49ers", TB: "Tampa Bay Buccaneers",
    TEN: "Tennessee Titans", WSH: "Washington Commanders",
  };

  const readBias = () => {
    const abbr = $("#ype-fav")?.value || "";
    const maxDog = Math.max(0, Number($("#ype-fav-dog")?.value) || 0);
    return abbr ? { abbr, name: TEAMS[abbr], maxDog } : null;
  };

  // The team's point spread this week: negative = favored, positive = underdog.
  const teamLine = (g, abbr) => {
    const s = Y.fmtSpreadFor(g, abbr);
    if (s == null) return null;
    return s === "PK" ? 0 : Number(s);
  };

  // Guarantee the fan rule on Claude's answer: pick the favorite team whenever
  // it is favored or an underdog by no more than maxDog points.
  function applyBias(result, rows, bias) {
    if (!bias) return result;
    const byGid = Object.fromEntries(rows.map((r) => [r.gid, r]));
    for (const p of result.picks) {
      const r = byGid[p.game_id];
      if (!r) continue;
      const mine = r.home.abbr === bias.abbr ? r.home : r.away.abbr === bias.abbr ? r.away : null;
      if (!mine) continue;
      const line = teamLine(Y.gameForYahooGid(r.gid), bias.abbr);
      if (line == null || line > bias.maxDog) continue;
      if (p.pick_team_id !== mine.id) {
        p.pick_team_id = mine.id;
        p.win_probability = 100 - p.win_probability;
        const why =
          line < 0 ? `the ${bias.name} are favored (${line})` : line === 0 ? `it's a pick'em` : `+${line} is within your ${bias.maxDog}-point underdog limit`;
        p.reason = `Fan pick: ${why}. Claude leaned the other way: ${p.reason}`;
      }
      p.fan = true;
    }
    return result;
  }

  Y.mountClaude = () => {
    if ($("#ype-claude-fab")) return;
    const rows = Y.parsePicksTable();
    const open = rows.filter((r) => !r.locked);
    if (!open.length) return; // nothing left to pick this week
    const fab = el("button", { id: "ype-claude-fab", onclick: togglePanel }, el("span", { class: "spark" }, "✦"), "Make my picks with Claude");
    document.body.append(fab);
  };

  function togglePanel() {
    let p = $("#ype-claude");
    if (p) {
      p.classList.toggle("open");
      return;
    }
    p = el(
      "aside",
      { id: "ype-claude", class: "open" },
      el(
        "header",
        {},
        el("div", {}, el("h3", {}, "✦ Claude picks"), el("p", { class: "ype-muted" }, "Researches injuries, news, weather and lines, then fills in your picks. You review and save.")),
        el("button", { class: "ype-x", onclick: () => p.classList.remove("open"), title: "Close" }, "×")
      ),
      el(
        "div",
        { class: "ype-risk" },
        el("label", {}, "Risk tolerance"),
        el(
          "div",
          { class: "ype-risk-grid" },
          RISKS.map(([v, label, hint]) =>
            el(
              "label",
              { class: "ype-risk-opt" },
              el("input", { type: "radio", name: "ype-risk", value: v, checked: v === (Y.settings.defaultRisk || "balanced") }),
              el("span", { class: "t" }, label),
              el("span", { class: "h" }, hint)
            )
          )
        )
      ),
      el(
        "div",
        { class: "ype-fav" },
        el("label", { for: "ype-fav" }, "Favorite team"),
        el(
          "div",
          { class: "ype-fav-row" },
          el(
            "select",
            { id: "ype-fav", onchange: saveBias },
            el("option", { value: "" }, "None"),
            Object.entries(TEAMS)
              .sort((a, b) => a[1].localeCompare(b[1]))
              .map(([abbr, name]) => el("option", { value: abbr, selected: abbr === Y.settings.favTeam }, name))
          ),
          el("span", { class: "ype-muted" }, "Pick them up to a"),
          el("input", { id: "ype-fav-dog", type: "number", min: "0", max: "20", step: "0.5", value: String(Y.settings.favMaxDog ?? 6), onchange: saveBias }),
          el("span", { class: "ype-muted" }, "pt underdog")
        )
      ),
      el("textarea", { id: "ype-extra", rows: "2", placeholder: "Optional: anything Claude should know (e.g. “I'm 12 points behind first place”)" }),
      el("button", { id: "ype-run", class: "ype-primary", onclick: run }, "Research & pick"),
      el("div", { id: "ype-log" }),
      el("div", { id: "ype-results" })
    );
    document.body.append(p);
  }

  function saveBias() {
    const b = readBias();
    Y.settings.favTeam = b?.abbr || "";
    Y.settings.favMaxDog = Math.max(0, Number($("#ype-fav-dog").value) || 0);
    chrome.storage.local.set({ favTeam: Y.settings.favTeam, favMaxDog: Y.settings.favMaxDog });
  }

  function log(text, cls = "") {
    const box = $("#ype-log");
    box.append(el("div", { class: `ype-log-line ${cls}` }, text));
    box.scrollTop = box.scrollHeight;
  }

  async function run() {
    const btn = $("#ype-run");
    btn.disabled = true;
    btn.textContent = "Claude is working…";
    $("#ype-log").replaceChildren();
    $("#ype-results").replaceChildren();

    if (!Y.week) await Y.loadWeek();
    const rows = Y.parsePicksTable();
    const open = rows.filter((r) => !r.locked);
    const confidence = Y.detectConfidence(rows);
    const games = open.map((r) => {
      const g = Y.gameForYahooGid(r.gid);
      return {
        gid: r.gid,
        home: { id: r.home.id, name: r.home.name, abbr: r.home.abbr },
        away: { id: r.away.id, name: r.away.name, abbr: r.away.abbr },
        kickoff: g ? new Date(g.date).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZoneName: "short" }) : null,
        espn: g ? { id: g.id, odds: g.odds, home: { record: g.home.record }, away: { record: g.away.record } } : null,
      };
    });
    const risk = $('input[name="ype-risk"]:checked')?.value || "balanced";
    chrome.storage.local.set({ defaultRisk: risk });
    const bias = readBias();
    log(`${games.length} open games · ${confidence ? "confidence league" : "straight picks"} · ${risk}${bias ? ` · ${bias.abbr} fan (up to +${bias.maxDog})` : ""}`);

    const port = chrome.runtime.connect({ name: "claude-picks" });
    const started = Date.now();
    const timer = setInterval(() => {
      btn.textContent = `Claude is working… ${Math.round((Date.now() - started) / 1000)}s`;
    }, 1000);
    const finish = () => {
      clearInterval(timer);
      btn.disabled = false;
      btn.textContent = "Run again";
      try {
        port.disconnect();
      } catch {}
    };
    port.onMessage.addListener((m) => {
      if (m.type === "progress") log(m.text);
      else if (m.type === "search") log(`🔎 ${m.text}`, "search");
      else if (m.type === "error") {
        log(m.message, "error");
        finish();
      } else if (m.type === "done") {
        finish();
        lastResult = applyBias(m.result, rows, bias);
        showResults(lastResult, m.sources, rows, confidence);
      }
    });
    port.onDisconnect.addListener(() => clearInterval(timer));
    port.postMessage({ games, risk, confidence, bias, extra: $("#ype-extra").value.trim() });
  }

  // Check Claude's answer against the form: every open game picked once, a
  // real team for each, and (in confidence leagues) each allowed value used
  // at most once. Returns problems as plain sentences, and marks bad
  // confidence values so "Fill in these picks" leaves them for you to set.
  function validate(result, rows, confidence) {
    const open = rows.filter((r) => !r.locked);
    const byGid = Object.fromEntries(open.map((r) => [r.gid, r]));
    const problems = [];
    const seenGame = new Set(), seenConf = new Map();
    const allowed = confidence ? new Set(confidence.values) : null;
    for (const p of result.picks) {
      const r = byGid[p.game_id];
      if (!r || seenGame.has(p.game_id) || (r.home.id !== p.pick_team_id && r.away.id !== p.pick_team_id)) {
        p.skip = true;
        continue;
      }
      seenGame.add(p.game_id);
      if (!confidence) continue;
      if (!allowed.has(p.confidence)) {
        p.badConf = true;
        problems.push(`${p.confidence} isn't an available confidence value.`);
      } else if (seenConf.has(p.confidence)) {
        p.badConf = true;
        problems.push(`Confidence ${p.confidence} was used twice.`);
      } else seenConf.set(p.confidence, p);
    }
    const skipped = result.picks.filter((p) => p.skip).length;
    if (skipped) problems.push(`${skipped} pick${skipped > 1 ? "s" : ""} didn't match an open game and will be ignored.`);
    const missing = open.filter((r) => !seenGame.has(r.gid));
    if (missing.length) problems.push(`No pick for ${missing.map((r) => `${r.away.abbr || r.away.name} @ ${r.home.abbr || r.home.name}`).join(", ")}.`);
    return problems;
  }

  function showResults(result, sources, rows, confidence) {
    const byGid = Object.fromEntries(rows.map((r) => [r.gid, r]));
    const problems = validate(result, rows, confidence);
    const picks = [...result.picks].sort((a, b) => b.confidence - a.confidence || b.win_probability - a.win_probability);
    const box = $("#ype-results");
    Y.fill(box,
      el("p", { class: "ype-summary-text" }, result.summary),
      el(
        "div",
        { class: "ype-picks" },
        picks.map((p) => {
          const r = byGid[p.game_id];
          if (!r) return null;
          const team = r.home.id === p.pick_team_id ? r.home : r.away;
          const opp = team === r.home ? r.away : r.home;
          const upset = r.underdog.id === p.pick_team_id;
          return el(
            "div",
            { class: `ype-pick${upset ? " upset" : ""}` },
            el(
              "div",
              { class: "top" },
              confidence ? el("span", { class: "conf" }, String(p.confidence)) : null,
              el("strong", {}, team.name),
              el("span", { class: "ype-muted" }, ` over ${opp.name}`),
              upset ? el("span", { class: "ype-chip upset" }, "upset") : null,
              p.fan ? el("span", { class: "ype-chip fan" }, "♥ fan pick") : null,
              el("span", { class: "prob" }, `${p.win_probability}%`)
            ),
            el("div", { class: "why" }, p.reason)
          );
        })
      ),
      problems.length
        ? el(
            "div",
            { class: "ype-warn" },
            el("strong", {}, "Check before saving"),
            problems.map((t) => el("div", {}, t)),
            confidence && result.picks.some((p) => p.badConf) ? el("div", {}, "Those confidence values won't be filled; set them yourself.") : null
          )
        : null,
      el("button", { class: "ype-primary", onclick: () => apply(result) }, "Fill in these picks"),
      el("p", { class: "ype-muted small" }, "Fills the form only. Review, then press Yahoo's Save button yourself."),
      sources?.length
        ? el("details", { class: "ype-sources" }, el("summary", {}, `Sources (${sources.length})`), sources.map((s) => el("a", { href: s.url, target: "_blank", rel: "noopener" }, s.title || s.url)))
        : null
    );
  }

  function setValue(input, checked) {
    if (input.type === "radio") {
      if (!input.checked) input.click();
    }
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function apply(result) {
    const rows = Y.parsePicksTable();
    const byGid = Object.fromEntries(rows.map((r) => [r.gid, r]));
    let n = 0;
    const manual = [];
    for (const p of result.picks) {
      const r = byGid[p.game_id];
      if (!r || r.locked || p.skip) continue;
      const radio = [r.home.radio, r.away.radio].find((x) => x && x.value === p.pick_team_id);
      if (!radio) continue;
      setValue(radio, true);
      if (p.confidence && !p.badConf) {
        const input = r.confSelect || r.confInput;
        if (input) {
          input.value = String(p.confidence);
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new Event("change", { bubbles: true }));
        } else manual.push(`${radio === r.home.radio ? r.home.name : r.away.name}: ${p.confidence}`);
      }
      r.tr.classList.add("ype-filled");
      n++;
    }
    log(`Filled ${n} picks. Review them and press Save.`, "ok");
    if (manual.length) log(`Set these confidence points yourself:\n${manual.join("\n")}`, "error");
    const save = $$('input[type="submit"], button[type="submit"], .save-picks, #ysf-picks-save').find((b) => /save|submit/i.test(b.value || b.textContent));
    save?.scrollIntoView({ behavior: "smooth", block: "center" });
    save?.classList.add("ype-pulse");
  }
})(window.YPE);
