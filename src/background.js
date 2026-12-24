// Service worker: fetches ESPN data (spreads + live scores) and runs Claude picks.
import Anthropic from "@anthropic-ai/sdk";

const ESPN = "https://site.api.espn.com/apis/site/v2/sports/football/nfl";
const MODEL = "claude-opus-5-5";

// ---------------------------------------------------------------- ESPN data

function normalizeOdds(o) {
  if (!o) return null;
  return {
    details: o.details ?? null, // e.g. "MIN -3.5"
    spread: typeof o.spread === "number" ? o.spread : null, // home-relative
    overUnder: o.overUnder ?? null,
    homeML: o.homeTeamOdds?.moneyLine ?? null,
    awayML: o.awayTeamOdds?.moneyLine ?? null,
    provider: o.provider?.name ?? null,
  };
}

function normalizeEvent(e) {
  const c = e.competitions[0];
  const side = (ha) => {
    const x = c.competitors.find((t) => t.homeAway === ha);
    return {
      abbr: x.team.abbreviation,
      name: x.team.displayName,
      short: x.team.shortDisplayName,
      logo: x.team.logo,
      score: x.score != null ? Number(x.score) : null,
      record: x.records?.[0]?.summary ?? null,
      winner: !!x.winner,
      id: x.team.id,
    };
  };
  const s = c.status;
  return {
    id: e.id,
    date: e.date,
    state: s.type.state, // pre | in | post
    detail: s.type.shortDetail,
    period: s.period,
    clock: s.displayClock,
    home: side("home"),
    away: side("away"),
    odds: normalizeOdds(c.odds?.[0]),
    situation: c.situation
      ? {
          possession: c.situation.possession ?? null,
          downDistance: c.situation.shortDownDistanceText ?? null,
          redZone: !!c.situation.isRedZone,
          lastPlay: c.situation.lastPlay?.text ?? null,
        }
      : null,
  };
}

async function getJSON(url) {
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) throw new Error(`ESPN ${r.status}`);
  return r.json();
}

// Odds disappear from the scoreboard once a game kicks off, so remember the
// last line we saw for each event and fall back to the game summary.
async function fillOdds(games, { fetchMissing }) {
  const key = "oddsCache";
  const { [key]: cache = {} } = await chrome.storage.local.get(key);
  let dirty = false;
  await Promise.all(
    games.map(async (g) => {
      if (g.odds?.details) {
        if (JSON.stringify(cache[g.id]) !== JSON.stringify(g.odds)) {
          cache[g.id] = g.odds;
          dirty = true;
        }
        return;
      }
      if (cache[g.id]) {
        g.odds = cache[g.id];
        return;
      }
      if (!fetchMissing) return;
      try {
        const sum = await getJSON(`${ESPN}/summary?event=${g.id}`);
        const o = normalizeOdds(sum.pickcenter?.[0]);
        if (o?.details) {
          g.odds = o;
          cache[g.id] = o;
          dirty = true;
        }
      } catch {}
    })
  );
  if (dirty) await chrome.storage.local.set({ [key]: cache });
}

async function getWeek({ season, week, fetchMissingOdds = false }) {
  // No week on the page (e.g. group pages): use ESPN's current week.
  const url = week ? `${ESPN}/scoreboard?seasontype=2&week=${week}&dates=${season}` : `${ESPN}/scoreboard`;
  const data = await getJSON(url);
  const games = (data.events || []).map(normalizeEvent);
  await fillOdds(games, { fetchMissing: fetchMissingOdds });
  return { games, week: week || data.week?.number || null, seasonType: data.season?.type ?? null, fetchedAt: Date.now() };
}

async function getInjuries(eventIds) {
  const out = {};
  await Promise.all(
    eventIds.map(async (id) => {
      try {
        const s = await getJSON(`${ESPN}/summary?event=${id}`);
        out[id] = (s.injuries || []).map((t) => ({
          team: t.team?.abbreviation,
          players: (t.injuries || [])
            .filter((i) => /out|doubtful|questionable|ir/i.test(i.status || ""))
            .slice(0, 8)
            .map((i) => `${i.athlete?.displayName} (${i.athlete?.position?.abbreviation || "?"}) - ${i.status}`),
        }));
      } catch {}
    })
  );
  return out;
}

// ---------------------------------------------------------------- Claude

const RISK = {
  safe: {
    label: "Safe",
    guide:
      "Minimize expected points lost. Side with the betting-market favorite unless news gives a strong, concrete reason not to. Put your highest confidence on the biggest favorites. No contrarian plays.",
  },
  balanced: {
    label: "Balanced",
    guide:
      "Maximize expected points. Follow the market by default, but take an underdog when news (injuries, rest, weather, motivation) suggests the line is stale. Order confidence by your true win probability.",
  },
  bold: {
    label: "Bold",
    guide:
      "The user is chasing the pool leaders and needs to differentiate. Take 2-4 well-reasoned underdogs where you see real value, especially games the public will heavily favor one side. Still keep confidence ordering sensible.",
  },
  yolo: {
    label: "YOLO",
    guide:
      "The user needs a big swing to win. Aggressively target live underdogs and contrarian spots (5+ upset picks if justifiable). Put meaningful confidence on your favorite upsets. Explain the edge in each.",
  },
};

const PICKS_TOOL = {
  name: "submit_picks",
  description:
    "Submit the final pick for every unlocked game. Call this exactly once, after your research is done.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["summary", "picks"],
    properties: {
      summary: { type: "string", description: "2-4 sentence overview of the slate and strategy." },
      picks: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["game_id", "pick_team_id", "confidence", "win_probability", "reason"],
          properties: {
            game_id: { type: "string", description: "The Yahoo game_id given in the slate." },
            pick_team_id: { type: "string", description: "The Yahoo team id of the team you pick." },
            confidence: {
              type: "integer",
              description: "Confidence points to assign. Use 0 when the league has no confidence points.",
            },
            win_probability: { type: "integer", description: "Your estimated win % for the pick, 50-99." },
            reason: { type: "string", description: "One or two sentences citing the key news/edge." },
          },
        },
      },
    },
  },
};

function buildPrompt({ games, risk, confidence, extra, bias }) {
  const lines = games.map((g) => {
    const odds = g.espn?.odds;
    const inj = g.injuries?.length
      ? " | injuries: " + g.injuries.map((t) => `${t.team}: ${t.players.join("; ") || "none listed"}`).join(" / ")
      : "";
    return `- game_id ${g.gid}: ${g.away.name} (team_id ${g.away.id}) @ ${g.home.name} (team_id ${g.home.id})` +
      `${g.kickoff ? ` | kickoff ${g.kickoff}` : ""}` +
      `${odds?.details ? ` | line ${odds.details}, O/U ${odds.overUnder ?? "?"}` : ""}` +
      `${odds?.homeML != null ? ` | ML home ${odds.homeML} / away ${odds.awayML}` : ""}` +
      `${g.espn?.home?.record ? ` | records ${g.away.name} ${g.espn.away.record}, ${g.home.name} ${g.espn.home.record}` : ""}` +
      inj;
  });
  const conf = confidence
    ? `This is a CONFIDENCE league. Assign each pick a unique confidence value from this set: ${confidence.values.join(", ")}. Higher = more sure. Every value must be used exactly once.`
    : "This league has no confidence points; set confidence to 0 for every pick.";
  return `Make my NFL pick'em picks for this week. Today is ${new Date().toDateString()}.

Risk tolerance: ${RISK[risk].label}. ${RISK[risk].guide}

${conf}

Unlocked games (betting lines from ESPN/DraftKings; injuries from ESPN):
${lines.join("\n")}
${bias ? `\nI'm a ${bias.name} fan. Rule: if the ${bias.name} play this week and are favored, a pick'em, or an underdog by ${bias.maxDog} points or fewer, pick the ${bias.name}. If they are bigger underdogs than that, use your normal judgment. In a confidence league, still set their confidence by your honest win probability.\n` : ""}${extra ? `\nExtra notes from me: ${extra}\n` : ""}
Research first with web search: the latest injury reports and practice participation, quarterback status, weather for outdoor games, rest/travel spots, playoff motivation, and any line movement since these numbers were posted. Be efficient: batch related questions into broad searches rather than one search per game.

Then call submit_picks once with a pick for every game_id above, using the exact team_id values.`;
}

async function runClaudePicks(port, req) {
  const send = (m) => {
    try {
      port.postMessage(m);
    } catch {}
  };
  const { apiKey } = await chrome.storage.local.get("apiKey");
  if (!apiKey) {
    send({ type: "error", message: "Add your Anthropic API key in the extension popup first." });
    return;
  }
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });

  send({ type: "progress", text: "Pulling injury reports from ESPN…" });
  const ids = req.games.map((g) => g.espn?.id).filter(Boolean);
  const injuries = await getInjuries(ids);
  for (const g of req.games) g.injuries = injuries[g.espn?.id] || [];

  const messages = [{ role: "user", content: buildPrompt({ ...req, games: req.games }) }];
  const params = {
    model: MODEL,
    max_tokens: 64000,
    output_config: { effort: "high" },
    system:
      "You are a sharp NFL handicapper helping a friend with their office pick'em pool. You research current news before deciding, you are honest about uncertainty, and you always finish by calling submit_picks.",
    tools: [{ type: "web_search_20260318", name: "web_search", max_uses: 12 }, PICKS_TOOL],
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    messages,
  };

  send({ type: "progress", text: "Claude is researching the slate…" });
  let final;
  // Search results from every turn (a long run pauses and continues, and the
  // last turn alone doesn't hold the earlier searches).
  const sources = [];
  const seen = new Set();
  const collectSources = (content) => {
    for (const b of content) {
      if (b.type !== "web_search_tool_result" || !Array.isArray(b.content)) continue;
      for (const r of b.content) {
        if (!r.url || seen.has(r.url)) continue;
        seen.add(r.url);
        sources.push({ title: r.title, url: r.url });
      }
    }
  };
  for (let turn = 0; turn < 6; turn++) {
    const stream = client.beta.messages.stream(params);
    stream.on("streamEvent", (ev) => {
      if (ev.type === "content_block_start" && ev.content_block.type === "server_tool_use") {
        send({ type: "progress", text: "Searching the web…" });
      }
    });
    stream.on("contentBlock", (block) => {
      if (block.type === "server_tool_use" && block.input?.query) {
        send({ type: "search", text: block.input.query });
      }
    });
    final = await stream.finalMessage();
    collectSources(final.content);
    if (final.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: final.content });
      continue;
    }
    break;
  }

  if (final.stop_reason === "refusal") {
    send({ type: "error", message: "Claude declined this request." });
    return;
  }
  const call = final.content.find((b) => b.type === "tool_use" && b.name === "submit_picks");
  if (!call) {
    const text = final.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
    send({ type: "error", message: "Claude finished without submitting picks." + (text ? "\n\n" + text.slice(0, 600) : "") });
    return;
  }
  const out = call.input;
  if (!out || !Array.isArray(out.picks)) {
    send({ type: "error", message: "Claude returned picks in an unexpected format." });
    return;
  }
  send({ type: "done", result: out, sources: sources.slice(0, 12), usage: final.usage });
}

// ---------------------------------------------------------------- messaging

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type === "espn:week") {
    getWeek(msg)
      .then((d) => reply({ ok: true, ...d }))
      .catch((e) => reply({ ok: false, error: String(e) }));
    return true;
  }
  if (msg?.type === "autopilot:report") {
    onReport(msg).then(() => reply({ ok: true }));
    return true;
  }
  if (msg?.type === "autopilot:done") {
    closeTabs([sender.tab?.id]).then(() => reply({ ok: true }));
    return true;
  }
});

// ------------------------------------------------------------- Autopilot
// Saving happens in content/autopilot.js, on Yahoo's own page. This part only
// decides when: every 6 hours, when the browser starts, and 25 minutes before
// each kickoff, by opening the picks page in a background tab and closing it.

const LEAGUES = "autopilot:leagues"; // group -> { url, kicks, failed }
const TABS = "autopilot:tabs"; // background tabs opened here
const LEAD_MS = 25 * 60e3;
const load = async (key, dflt) => (await chrome.storage.local.get(key))[key] ?? dflt;

async function schedule(leagues) {
  const all = Object.values(leagues);
  chrome.action.setBadgeText({ text: all.some((l) => l.failed) ? "!" : "" });
  if (!all.length) return chrome.alarms.clearAll();
  if (!(await chrome.alarms.get("autopilot"))) await chrome.alarms.create("autopilot", { delayInMinutes: 360, periodInMinutes: 360 });
  const now = Date.now();
  const times = all.flatMap((l) => (l.kicks || []).map((k) => k - LEAD_MS)).filter((t) => t > now + 60e3);
  if (all.some((l) => l.failed)) times.push(now + 30 * 60e3); // try again soon
  if (times.length) await chrome.alarms.create("autopilot-kickoff", { when: Math.min(...times) });
  else await chrome.alarms.clear("autopilot-kickoff");
}

async function onReport({ group, on, url, kicks, failed }) {
  const leagues = await load(LEAGUES, {});
  if (on) leagues[group] = { url, kicks, failed };
  else delete leagues[group];
  await chrome.storage.local.set({ [LEAGUES]: leagues });
  await schedule(leagues);
}

async function runAutopilot() {
  const leagues = await load(LEAGUES, {});
  const tabs = await load(TABS, []);
  for (const l of Object.values(leagues)) {
    try {
      const t = await chrome.tabs.create({ url: `https://football.fantasysports.yahoo.com${l.url}#ype-autopilot`, active: false });
      tabs.push(t.id);
    } catch {
      // No browser window open; the next alarm or browser start tries again.
    }
  }
  await chrome.storage.local.set({ [TABS]: tabs });
  if (tabs.length) await chrome.alarms.create("autopilot-cleanup", { delayInMinutes: 3 });
  await schedule(leagues);
}

// Close only tabs opened above, and never one you've switched to.
async function closeTabs(ids) {
  const mine = await load(TABS, []);
  for (const id of ids.filter((x) => mine.includes(x))) {
    try {
      if (!(await chrome.tabs.get(id)).active) await chrome.tabs.remove(id);
    } catch {}
  }
  await chrome.storage.local.set({ [TABS]: mine.filter((x) => !ids.includes(x)) });
}

chrome.alarms?.onAlarm.addListener(async (a) => {
  if (a.name !== "autopilot-cleanup") return runAutopilot();
  // Still open after 3 minutes: Yahoo probably asked to sign in.
  const left = await load(TABS, []);
  if (left.length) chrome.action.setBadgeText({ text: "!" });
  await closeTabs(left);
});
chrome.runtime.onStartup?.addListener(async () => {
  await chrome.storage.local.set({ [TABS]: [] }); // tab ids don't survive a restart
  await runAutopilot();
});
chrome.runtime.onInstalled?.addListener(async () => schedule(await load(LEAGUES, {})));

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "claude-picks") return;
  port.onMessage.addListener((req) => {
    runClaudePicks(port, req).catch((e) => {
      const message =
        e instanceof Anthropic.AuthenticationError
          ? "Your Anthropic API key was rejected. Check it in the extension popup."
          : e instanceof Anthropic.RateLimitError
          ? "Rate limited by the Anthropic API. Try again in a minute."
          : e instanceof Anthropic.APIError
          ? `Anthropic API error: ${e.message}`
          : String(e?.message || e);
      try {
        port.postMessage({ type: "error", message });
      } catch {}
    });
  });
});
