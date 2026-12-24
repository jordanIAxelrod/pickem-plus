// Shared helpers for all Pick'em Plus content scripts.
window.YPE = window.YPE || {};
(function (Y) {
  // Yahoo team id -> ESPN abbreviation. Yahoo's game ids end in the home
  // team's id, and the pick radios use these ids as their values.
  Y.YAHOO_ID_TO_ESPN = {
    1: "ATL", 2: "BUF", 3: "CHI", 4: "CIN", 5: "CLE", 6: "DAL", 7: "DEN", 8: "DET",
    9: "GB", 10: "TEN", 11: "IND", 12: "KC", 13: "LV", 14: "LAR", 15: "MIA", 16: "MIN",
    17: "NE", 18: "NO", 19: "NYG", 20: "NYJ", 21: "PHI", 22: "ARI", 23: "PIT", 24: "LAC",
    25: "SF", 26: "SEA", 27: "TB", 28: "WSH", 29: "CAR", 30: "JAX", 33: "BAL", 34: "HOU",
  };
  // Yahoo team-page slug -> Yahoo team id (for rows that have no pick radios).
  Y.SLUG_TO_YAHOO_ID = {
    atlanta: 1, buffalo: 2, chicago: 3, cincinnati: 4, cleveland: 5, dallas: 6, denver: 7, detroit: 8,
    "green-bay": 9, tennessee: 10, indianapolis: 11, "kansas-city": 12, "las-vegas": 13, "la-rams": 14,
    miami: 15, minnesota: 16, "new-england": 17, "new-orleans": 18, "ny-giants": 19, "ny-jets": 20,
    philadelphia: 21, arizona: 22, pittsburgh: 23, "la-chargers": 24, "san-francisco": 25, seattle: 26,
    "tampa-bay": 27, washington: 28, carolina: 29, jacksonville: 30, baltimore: 33, houston: 34,
  };
  // Yahoo's on-page abbreviations that differ from ESPN's.
  const ABBR_FIX = { WAS: "WSH", JAC: "JAX", LA: "LAR", OAK: "LV", STL: "LAR", SD: "LAC" };
  Y.ESPN_ABBRS = new Set(Object.values(Y.YAHOO_ID_TO_ESPN));
  Y.normAbbr = (s) => {
    if (!s) return null;
    const u = String(s).trim().toUpperCase();
    const v = ABBR_FIX[u] || u;
    return Y.ESPN_ABBRS.has(v) ? v : null;
  };

  Y.$ = (sel, root = document) => root.querySelector(sel);
  Y.$$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  Y.el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "class") n.className = v;
      else if (k === "style") n.style.cssText = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else if (v != null && v !== false) n.setAttribute(k, v === true ? "" : v);
    }
    for (const k of kids.flat()) if (k != null) n.append(k.nodeType ? k : document.createTextNode(k));
    return n;
  };

  Y.fill = (node, ...kids) => node.replaceChildren(...kids.flat().filter((k) => k != null && k !== false));

  // Yahoo styles some parts of the page inline or with one-off classes
  // (week buttons, your-row highlight, tabs). Find anything still painted a
  // light color and recolor it to match the dark theme.
  Y.darkenLeftovers = () => {
    if (!document.documentElement.classList.contains("ype-themed")) return;
    const roots = [Y.$("#yspmain"), Y.$("#yspsub"), Y.$("#ysf-page-header")].filter(Boolean);
    for (const root of roots) {
      for (const n of root.querySelectorAll("*")) {
        if (n.closest("#ype-scores, #ype-claude, #ype-summary, #ype-prefill, #ype-group-tools, #ype-whatif, .ype-lost-badge, .ype-line")) continue;
        if (/^(IMG|svg|path|INPUT|IFRAME)$/i.test(n.tagName)) continue;
        const cs = getComputedStyle(n);
        // Dark gray text (meant for Yahoo's white page) -> readable light text.
        const fg = cs.color.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/);
        if (fg && [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())) {
          const [fr, fgc, fb] = [fg[1], fg[2], fg[3]].map(Number);
          const flum = (0.299 * fr + 0.587 * fgc + 0.114 * fb) / 255;
          const gray = Math.max(fr, fgc, fb) - Math.min(fr, fgc, fb) < 40;
          if (gray && flum < 0.45) n.style.setProperty("color", "var(--ype-muted)", "important");
        }
        const bg = cs.backgroundColor.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/);
        if (!bg) continue;
        const [r, g, b] = [bg[1], bg[2], bg[3]].map(Number);
        const alpha = bg[4] == null ? 1 : Number(bg[4]);
        if (alpha < 0.3) continue;
        const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        if (lum < 0.55) continue;
        const selected = !!n.closest(".selected, .current, .active, .on, [aria-current], [aria-selected='true']");
        const highlight = r > 200 && g > 180 && b < 170; // Yahoo's yellow "this is you" highlight
        const color = selected ? "var(--ype-accent)" : highlight ? "rgba(124, 92, 255, 0.28)" : "var(--ype-surface-2)";
        n.style.setProperty("background-color", color, "important");
        n.style.setProperty("background-image", "none", "important");
        n.style.setProperty("color", selected ? "#fff" : "var(--ype-text)", "important");
        n.style.setProperty("border-color", "var(--ype-border)", "important");
      }
    }
  };

  Y.page = (() => {
    const path = location.pathname;
    const qs = new URLSearchParams(location.search);
    let week = Number(qs.get("week")) || null;
    if (!week) {
      const sel = Y.$("#ysf-tertiary-week li.selected span, .ysf-tertiary-week li.selected");
      week = sel ? Number(sel.textContent.trim()) || null : null;
    }
    // Season: game ids start with YYYYMMDD; an NFL season spills into January.
    let season = null;
    const gidEl = Y.$('[id^="info-gid-"], input[name^="p20"]');
    const gidMatch = gidEl && (gidEl.id || gidEl.name).match(/(20\d{2})(\d{2})/);
    if (gidMatch) season = Number(gidMatch[1]) - (Number(gidMatch[2]) <= 3 ? 1 : 0);
    if (!season) {
      const d = new Date();
      season = d.getMonth() < 3 ? d.getFullYear() - 1 : d.getFullYear();
    }
    const m = path.match(/^\/pickem\/(\d+)(?:\/(\d+))?/);
    return {
      path,
      week,
      season,
      groupId: m?.[1] || null,
      teamId: m?.[2] || null,
      isGroupPicks: /\/grouppicks/.test(path),
      isMyPicks: !!Y.$("#ysf-picks-table"),
    };
  })();

  Y.sendBg = (msg) =>
    new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (r) => resolve(r || { ok: false, error: chrome.runtime.lastError?.message }));
      } catch (e) {
        resolve({ ok: false, error: String(e) });
      }
    });

  Y.settings = { theme: true, hideAds: true, liveScores: true, rankByLost: true, prefillSpread: true };
  Y.loadSettings = async () => {
    const s = await chrome.storage.local.get(["theme", "hideAds", "liveScores", "rankByLost", "prefillSpread", "defaultRisk", "favTeam", "favMaxDog"]);
    Object.assign(Y.settings, Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined)));
    return Y.settings;
  };

  // Week data from ESPN, shared by every feature on the page.
  Y.week = null;
  Y.loadWeek = async ({ fetchMissingOdds = false } = {}) => {
    const r = await Y.sendBg({ type: "espn:week", season: Y.page.season, week: Y.page.week, fetchMissingOdds });
    if (!r.ok) {
      console.warn("[Pick'em Plus] ESPN fetch failed:", r.error);
      return Y.week;
    }
    Y.week = r;
    if (!Y.page.week && r.week) Y.page.week = r.week;
    Y.gamesByAbbr = {};
    for (const g of r.games) {
      Y.gamesByAbbr[g.home.abbr] = g;
      Y.gamesByAbbr[g.away.abbr] = g;
    }
    document.dispatchEvent(new CustomEvent("ype:week", { detail: r }));
    return r;
  };
  Y.gameForYahooGid = (gid) => {
    const homeId = Number(String(gid).slice(-3));
    const abbr = Y.YAHOO_ID_TO_ESPN[homeId];
    return abbr && Y.gamesByAbbr ? Y.gamesByAbbr[abbr] : null;
  };

  Y.fmtSpreadFor = (g, abbr) => {
    // ESPN "details" is like "KC -10.5" (favorite and its line) or "EVEN".
    const d = g?.odds?.details;
    if (!d) return null;
    if (/even|pk/i.test(d)) return "PK";
    const m = d.match(/^([A-Z]+)\s+([-+]?\d+(?:\.\d+)?)/);
    if (!m) return d;
    const fav = Y.normAbbr(m[1]) || m[1];
    const n = Math.abs(Number(m[2]));
    return fav === abbr ? `-${n}` : `+${n}`;
  };

  // Is this team currently ahead / did it win? Returns "win" | "lose" | "tie" | null.
  Y.teamStatus = (abbr) => {
    const g = Y.gamesByAbbr?.[abbr];
    if (!g || g.state === "pre") return null;
    const me = g.home.abbr === abbr ? g.home : g.away;
    const opp = g.home.abbr === abbr ? g.away : g.home;
    if (me.score === opp.score) return "tie";
    return me.score > opp.score ? "win" : "lose";
  };
})(window.YPE);
