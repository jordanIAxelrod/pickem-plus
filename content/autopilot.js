// Autopilot (off by default): saves spread picks for this week and every later
// week, and updates them as lines move. Picks you changed yourself are kept.
//
// It sends the same form Yahoo's Save button sends, then loads the page again
// and compares, so "saved" always means Yahoo has it.
(function (Y) {
  const { el, $, $$ } = Y;
  const HASH = "#ype-autopilot"; // marks tabs opened by the background worker
  const LAST_WEEK = 18;
  const FRESH_MS = 5 * 60e3; // don't re-check on every page view

  const group = Y.page.groupId;
  const K = (name) => `autopilot:${group}:${name}`;
  const get = async (name, dflt) => (await chrome.storage.local.get([K(name)]))[K(name)] ?? dflt;
  const put = (name, v) => chrome.storage.local.set({ [K(name)]: v });

  let cfg = null, status = null, busy = false, edited = false, note = "";

  // Unsaved changes you made on this page, by hand or with a pick button.
  Y.markEdited = async (keys) => {
    edited = true;
    const t = await get("touched", {});
    for (const k of keys) (t[Y.page.week] ||= {})[k] = 1;
    await put("touched", t);
  };

  const pageForm = (doc) => doc.querySelector("#ysf-picks form");
  const weekUrl = (base, week) => {
    const u = new URL(base, location.origin);
    u.searchParams.set("week", week);
    u.hash = "";
    return u;
  };

  // What Yahoo has saved for a row. Yahoo keeps it in hidden fields next to
  // the controls; without them, the freshly loaded page shows the saved state.
  function savedPick(r) {
    const oc = r.tr.querySelector("td.choice input.orig-choice");
    const of = r.tr.querySelector("input.orig-conf");
    const id = oc ? oc.value : r.pickedId;
    const teamId = [r.home.id, r.away.id].includes(id) ? id : null;
    const conf = r.isConfidence ? Number(of ? of.value : r.confValue) || 0 : 0;
    return { teamId, conf };
  }
  const keyOf = (p) => `${p.teamId}:${p.conf || 0}`;

  // Picks prefilled from the spread count as autopilot's if you save them.
  const remember = (hist, key, v) => (hist[key] = [...(hist[key] || []).filter((x) => x !== v), v].slice(-8));
  Y.rememberSafest = async (picks, ties = []) => {
    const all = await get("saved", {});
    const hist = (all[Y.page.week] ||= {});
    for (const p of picks) remember(hist, p.gid, keyOf(p));
    for (const t of ties) remember(hist, t.key, t.value);
    await put("saved", all);
  };

  async function loadPage(base, week) {
    const url = weekUrl(base, week);
    const res = await fetch(url, { credentials: "same-origin", cache: "no-store" });
    const doc = new DOMParser().parseFromString(await res.text(), "text/html");
    if (!res.ok || !doc.querySelector("#ysf-picks-table")) throw new Error("Yahoo didn't show your picks page. You may be signed out.");
    return { url, doc };
  }

  // Decide the picks for one week. `hist` holds every value autopilot has
  // saved per game; a saved pick that isn't one of them is yours.
  function decide(rows, games, hist, touched, adopt) {
    const now = Date.now();
    const gameOf = (r) => Y.gameForYahooGid(r.gid, games);
    const open = rows.filter((r) => {
      const g = gameOf(r);
      return !r.locked && (!g || (g.state === "pre" && new Date(g.date).getTime() > now));
    });
    const confidence = Y.detectConfidence(rows);
    const out = [];
    let kept = 0;
    for (const r of open) {
      const saved = savedPick(r);
      const h = hist[r.gid] || [];
      const safest = Y.spreadPick(r, gameOf(r));
      const mine =
        !adopt && saved.teamId && (!h.includes(keyOf(saved)) || (touched[r.gid] && keyOf(saved) !== h[h.length - 1]));
      if (mine) kept++;
      // Your own pick that still has no confidence points gets some.
      if (mine && (!confidence || saved.conf)) continue;
      out.push({
        r, saved, mine,
        teamId: mine ? saved.teamId : safest.teamId,
        size: mine && saved.teamId !== safest.teamId ? -safest.size : safest.size,
        conf: 0,
      });
    }
    if (confidence) {
      const doing = new Set(out.map((p) => p.r));
      const used = new Set(rows.filter((r) => !doing.has(r)).map((r) => savedPick(r).conf || (r.locked ? r.confValue : 0)));
      const free = confidence.values.filter((v) => !used.has(v)).sort((a, b) => b - a);
      if (free.length < out.length) throw new Error("Not enough unused confidence points");
      out.sort((a, b) => b.size - a.size).forEach((p, i) => (p.conf = free[i]));
    }
    return { open, picks: out, kept };
  }

  // Tiebreaker answers to change. Ones you entered yourself are kept.
  function decideTies(doc, rows, games, hist, touched, adopt) {
    return Y.tiebreakers(doc, rows, games).filter((t) => {
      if (t.value == null) return false; // no line yet
      const h = hist[t.key] || [];
      return adopt || !t.saved || (h.includes(t.saved) && !(touched[t.key] && t.saved !== h[h.length - 1]));
    });
  }

  async function submit(form, pageUrl) {
    const action = new URL(form.getAttribute("action") || pageUrl.href, pageUrl);
    if (action.origin !== location.origin) throw new Error("Unexpected save address");
    const method = (form.getAttribute("method") || "get").toUpperCase();
    const data = new FormData(form);
    const init = { method, credentials: "same-origin", cache: "no-store" };
    if (method === "GET") action.search = new URLSearchParams(data).toString();
    else init.body = /multipart/i.test(form.getAttribute("enctype") || "") ? data : new URLSearchParams(data);
    const res = await fetch(action, init);
    if (!res.ok) throw new Error(`Yahoo returned an error (${res.status})`);
  }

  async function runWeek(week, adopt) {
    const wk = await Y.sendBg({ type: "espn:week", season: Y.page.season, week, fetchMissingOdds: false });
    if (!wk.ok) throw new Error("Couldn't load the lines from ESPN");
    const kicks = wk.games.filter((g) => g.state === "pre").map((g) => new Date(g.date).getTime());
    const { url, doc } = await loadPage(cfg.url, week);
    const rows = Y.parsePicksTable(doc);
    const form = pageForm(doc);
    if (!form) {
      if (!kicks.length) return { open: 0, kept: 0, kicks, changed: false };
      throw new Error("Yahoo hasn't opened this week for picks");
    }
    const all = await get("saved", {});
    const hist = all[week] || {};
    const touched = (await get("touched", {}))[week] || {};
    const { open, picks, kept } = decide(rows, wk.games, hist, touched, adopt);
    const ties = decideTies(doc, rows, wk.games, hist, touched, adopt);
    const changed = picks.some((p) => keyOf(p) !== keyOf(p.saved)) || ties.some((t) => t.value !== t.saved);

    // Remember the values before sending: if the connection drops midway, the
    // next run still knows these came from autopilot and not from you.
    for (const p of picks) {
      if (!p.mine) remember(hist, p.r.gid, keyOf(p));
    }
    for (const t of ties) remember(hist, t.key, t.value);
    await put("saved", { ...all, [week]: hist });

    if (changed) {
      for (const p of picks) {
        const radio = [p.r.home.radio, p.r.away.radio].find((x) => x?.value === p.teamId);
        if (!radio) throw new Error("Couldn't match a team on Yahoo's form");
        radio.checked = true;
        const input = p.r.confSelect || p.r.confInput;
        if (p.conf) {
          if (!input) throw new Error("Couldn't find Yahoo's confidence menus");
          input.value = String(p.conf);
        }
      }
      for (const t of ties) t.input.value = t.value;
      await submit(form, url);
      const check = (await loadPage(cfg.url, week)).doc;
      const rowsNow = Y.parsePicksTable(check);
      const after = Object.fromEntries(rowsNow.map((r) => [r.gid, savedPick(r)]));
      const wrong = picks.filter((p) => !after[p.r.gid] || keyOf(after[p.r.gid]) !== keyOf(p));
      if (wrong.length) throw new Error(`Yahoo didn't keep ${wrong.length} of ${picks.length} picks. Check this week yourself`);
      const tiesNow = Object.fromEntries(Y.tiebreakers(check, rowsNow, wk.games).map((t) => [t.key, t.saved]));
      if (ties.some((t) => tiesNow[t.key] !== t.value)) throw new Error("Picks saved, but Yahoo didn't keep the tiebreakers. Check them yourself");
    }
    return { open: open.length, kept, kicks, changed };
  }

  async function runAll(adopt) {
    const next = { at: Date.now(), weeks: {}, error: null };
    let kicks = [];
    const cur = await Y.sendBg({ type: "espn:week", season: Y.page.season, week: null });
    if (!cur.ok) next.error = "Couldn't load the schedule from ESPN";
    else if (cur.seasonType === 2 && cur.week) {
      for (let w = cur.week; w <= LAST_WEEK; w++) {
        try {
          const r = await runWeek(w, adopt);
          kicks = kicks.concat(r.kicks);
          next.weeks[w] = { open: r.open, kept: r.kept, changed: r.changed };
        } catch (e) {
          next.weeks[w] = { error: String(e?.message || e) };
          if (/signed out/.test(next.weeks[w].error)) {
            next.error = next.weeks[w].error;
            break;
          }
        }
      }
    }
    if (adopt) await put("touched", {});
    await put("status", next);
    await Y.sendBg({ type: "autopilot:report", group, on: true, url: cfg.url, kicks, failed: hasProblem(next) });
    return next;
  }
  // A later week that isn't open yet is normal; anything else needs a look.
  const notOpen = (w) => /hasn't opened/.test(w.error || "");
  const hasProblem = (s) => !!s.error || Object.values(s.weeks).some((w, i) => w.error && !(i > 0 && notOpen(w)));

  // One run at a time across tabs.
  async function run({ adopt = false, reload = true } = {}) {
    if (busy) return;
    busy = true;
    note = "";
    render();
    try {
      await navigator.locks.request(`ype-autopilot-${group}`, async () => {
        cfg = await get("cfg", null);
        if (cfg?.on) status = await runAll(adopt);
      });
    } catch (e) {
      status = { at: Date.now(), weeks: {}, error: String(e?.message || e) };
    }
    busy = false;
    // Show the newly saved picks, unless you're in the middle of editing.
    if (reload && status?.weeks?.[Y.page.week]?.changed) {
      if (!edited) {
        window.addEventListener("beforeunload", (e) => e.stopImmediatePropagation(), true);
        location.reload();
        return;
      }
      note = "Picks for this week were updated. Reload the page to see them.";
    }
    render();
  }

  async function turn(on) {
    cfg = { on, url: on ? location.pathname + location.search : cfg?.url };
    await put("cfg", cfg);
    if (on) {
      $("#ype-prefill")?.remove();
      return run();
    }
    await Y.sendBg({ type: "autopilot:report", group, on: false });
    render();
  }

  function render() {
    let bar = $("#ype-autopilot");
    if (!bar) {
      bar = el("div", { id: "ype-autopilot" });
      ($("#ype-prefill") || $("#ype-summary") || $("#ysf-picks-table")).before(bar);
    }
    const on = !!cfg?.on;
    const b = (text, onclick, title) => el("button", { type: "button", onclick, title, disabled: busy }, text);
    const lines = [];
    if (busy) lines.push("Checking lines and saving picks…");
    else if (!on) lines.push("Saves spread picks and tiebreakers for this week and every later week, and updates them as lines move until kickoff. Picks you change yourself are kept.");
    else if (status) {
      const ok = Object.entries(status.weeks).filter(([, w]) => !w.error).map(([w]) => w);
      const kept = Object.values(status.weeks).reduce((t, w) => t + (w.kept || 0), 0);
      if (ok.length) lines.push(`Up to date for week${ok.length > 1 ? "s" : ""} ${ok.join(", ")}.${kept ? ` Keeping ${kept} pick${kept > 1 ? "s" : ""} you made yourself.` : ""}`);
      lines.push(`Last checked ${new Date(status.at).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}.`);
      const later = Object.entries(status.weeks).filter(([, w], i) => i > 0 && notOpen(w)).map(([w]) => w);
      if (later.length) lines.push(`Week ${later.join(", ")} will be filled once Yahoo opens it.`);
      if (note) lines.push(note);
    }
    const bad = !busy && on && status ? [status.error, ...Object.entries(status.weeks).map(([w, x], i) => x.error && !(i > 0 && notOpen(x)) && x.error !== status.error && `Week ${w}: ${x.error}.`)].filter(Boolean) : [];
    Y.fill(
      bar,
      el("div", { class: "msg" }, el("strong", {}, `Autopilot is ${on ? "on" : "off"}`), lines.map((t) => el("div", { class: "ype-muted" }, t)), bad.map((t) => el("div", { class: "warn" }, t))),
      on ? b("Check now", () => run()) : null,
      on ? b("Reset to safest", () => confirm("Replace the picks and tiebreakers you made yourself with ones from the spread, in every open week, and save now?") && run({ adopt: true }), "Replaces the picks you made yourself, in every open week") : null,
      b(on ? "Turn off" : "Turn on", () => turn(!on))
    );
  }

  // Returns true when autopilot looks after this page (so no prefill needed).
  Y.startAutopilot = async () => {
    const fromBg = location.hash === HASH;
    try {
      if (!group) return false;
      cfg = await get("cfg", null);
      status = await get("status", null);
      const own = cfg?.url && new URL(cfg.url, location.origin).pathname === location.pathname;
      // Only on your own picks: Yahoo gives other members' pages no form.
      if (!pageForm(document) && !(cfg?.on && own)) return false;

      document.addEventListener("change", async (e) => {
        if (!e.isTrusted || Y.filling) return;
        const tr = e.target.closest?.("#ysf-picks-table tr");
        const key = tr ? Y.parsePicksTable().find((r) => r.tr === tr)?.gid : e.target.closest?.(".tiebreakers") && e.target.name && `tb:${e.target.name}`;
        if (key) await Y.markEdited([key]);
      });
      render();
      if (!cfg?.on) return false;
      if (fromBg || !status || hasProblem(status) || Date.now() - status.at > FRESH_MS) await run({ reload: !fromBg });
      const here = status?.weeks?.[Y.page.week];
      return !!here && !here.error;
    } finally {
      if (fromBg) Y.sendBg({ type: "autopilot:done" });
    }
  };
})(window.YPE);
