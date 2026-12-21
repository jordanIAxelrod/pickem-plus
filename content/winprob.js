// Win model: game probabilities from spreads (+ live score/clock), and a
// Monte Carlo of the rest of the week to estimate each member's chance of
// winning the week. "Playing to win": on games that haven't kicked off,
// each member may switch sides if that raises their own chance of winning.
(function (Y) {
  const NFL_SD = 13.5; // std dev of NFL final margin vs. the spread

  // Standard normal CDF (Abramowitz-Stegun erf approximation).
  function phi(x) {
    const t = 1 / (1 + 0.3275911 * Math.abs(x / Math.SQRT2));
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t) * Math.exp(-(x * x) / 2);
    return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
  }

  // Expected home margin from the betting line (e.g. "MIN -3.5" with MIN home => +3.5).
  function homeEdge(g) {
    const d = g.odds?.details;
    if (!d || /even|pk/i.test(d)) return 0;
    const m = d.match(/^([A-Z]+)\s+([-+]?\d+(?:\.\d+)?)/);
    if (!m) return 0;
    const fav = Y.normAbbr(m[1]) || m[1];
    const n = Math.abs(Number(m[2]));
    return fav === g.home.abbr ? n : -n;
  }

  // Share of regulation time left (0..1).
  function timeLeft(g) {
    if (g.state !== "in") return 1;
    const [mm, ss] = String(g.clock || "0:00").split(":").map(Number);
    const secs = (mm || 0) * 60 + (ss || 0);
    if (g.period > 4) return Math.max(0.02, secs / 3600);
    return Math.max(0.005, ((4 - g.period) * 900 + secs) / 3600);
  }

  // Probability the home team wins. Ties are rare enough to ignore here.
  Y.homeWinProb = (g) => {
    if (g.state === "post") return g.home.score > g.away.score ? 1 : g.home.score < g.away.score ? 0 : 0.5;
    const edge = homeEdge(g);
    if (g.state === "pre") return phi(edge / NFL_SD);
    const f = timeLeft(g);
    const lead = (g.home.score || 0) - (g.away.score || 0);
    return phi((lead + edge * f) / (NFL_SD * Math.sqrt(f)));
  };

  // Seeded RNG so numbers don't jitter between refreshes.
  function rng(seed) {
    return () => {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * members: [{ id, picks: { [gameId]: { side: "home"|"away", conf } } }]
   * games:   ESPN games for the week
   * forced:  { [gameId]: "home"|"away" }  (scenario winners)
   * confidence: true if picks carry confidence points
   * Returns per-member { won, lost, asPicked, toWin, bestPicks, alive }.
   */
  Y.simulateWeek = ({ members, games, forced = {}, confidence, sims = 4000 }) => {
    const gameIds = games.map((g) => g.id);
    const decided = {}; // gameId -> "home" | "away" | "tie"
    const open = []; // undecided games: { id, p, switchable }
    for (const g of games) {
      if (forced[g.id]) decided[g.id] = forced[g.id];
      else if (g.state === "post") decided[g.id] = g.home.score > g.away.score ? "home" : g.home.score < g.away.score ? "away" : "tie";
      else open.push({ id: g.id, p: Y.homeWinProb(g), switchable: g.state === "pre" });
    }

    // Points each member already has from decided games.
    const base = members.map((m) => {
      let won = 0, lost = 0;
      for (const [gid, pk] of Object.entries(m.picks)) {
        const r = decided[gid];
        if (!r || r === "tie") continue;
        if (r === pk.side) won += pk.conf;
        else lost += pk.conf;
      }
      return { won, lost };
    });

    // Members without a pick on a switchable game get one of their unused
    // confidence values (largest first) when "playing to win".
    const allConf = confidence ? gameIds.map((_, i) => i + 1) : null;
    const freeConf = members.map((m) => {
      const used = new Set(Object.values(m.picks).map((p) => p.conf));
      return confidence ? allConf.filter((v) => !used.has(v)).sort((a, b) => b - a) : [];
    });

    // Sample outcomes: outcome[s * O + j] = 1 if home wins open game j.
    const O = open.length;
    const S = O ? sims : 1;
    const outcome = new Uint8Array(S * O);
    const rand = rng(1337 + Y.page.week);
    for (let s = 0; s < S; s++) for (let j = 0; j < O; j++) outcome[s * O + j] = rand() < open[j].p ? 1 : 0;

    // Per-member pick vectors on open games: side (1 home / 0 away / -1 none) and conf.
    const N = members.length;
    const mk = (m, i) => {
      let free = [...freeConf[i]];
      return open.map((o) => {
        const pk = m.picks[o.id];
        if (pk) return { side: pk.side === "home" ? 1 : 0, conf: pk.conf, had: true };
        return { side: -1, conf: confidence ? free.shift() || 1 : 1, had: false };
      });
    };
    const current = members.map(mk);

    const scoresFor = (vec, i) => {
      const out = new Float64Array(S);
      for (let s = 0; s < S; s++) {
        let v = base[i].won;
        for (let j = 0; j < O; j++) {
          const p = vec[j];
          if (p.side >= 0 && outcome[s * O + j] === p.side) v += p.conf;
        }
        out[s] = v;
      }
      return out;
    };

    const shares = (allScores) => {
      const win = new Float64Array(N);
      for (let s = 0; s < S; s++) {
        let max = -1, cnt = 0;
        for (let i = 0; i < N; i++) {
          const v = allScores[i][s];
          if (v > max) { max = v; cnt = 1; } else if (v === max) cnt++;
        }
        for (let i = 0; i < N; i++) if (allScores[i][s] === max) win[i] += 1 / cnt;
      }
      return Array.from(win, (w) => w / S);
    };

    // Win chance for member i with score vector `mine`, against fixed others.
    const winVs = (mine, othersMax, othersCnt) => {
      let w = 0;
      for (let s = 0; s < S; s++) {
        if (mine[s] > othersMax[s]) w += 1;
        else if (mine[s] === othersMax[s]) w += 1 / (othersCnt[s] + 1);
      }
      return w / S;
    };

    let vecs = current.map((v) => v.map((p) => ({ ...p })));
    let scores = vecs.map(scoresFor);
    const asPicked = shares(scores);

    // Best response: each member flips switchable games while it helps.
    const switchIdx = open.map((o, j) => (o.switchable ? j : -1)).filter((j) => j >= 0);
    if (switchIdx.length) {
      for (let round = 0; round < 2; round++) {
        for (let i = 0; i < N; i++) {
          const othersMax = new Float64Array(S), othersCnt = new Uint16Array(S);
          for (let s = 0; s < S; s++) {
            let max = -1, cnt = 0;
            for (let k = 0; k < N; k++) {
              if (k === i) continue;
              const v = scores[k][s];
              if (v > max) { max = v; cnt = 1; } else if (v === max) cnt++;
            }
            othersMax[s] = max;
            othersCnt[s] = cnt;
          }
          let best = winVs(scores[i], othersMax, othersCnt);
          for (let pass = 0; pass < 3; pass++) {
            let improved = false;
            for (const j of switchIdx) {
              const p = vecs[i][j];
              for (const side of [1, 0]) {
                if (p.side === side) continue;
                const trial = new Float64Array(scores[i]);
                for (let s = 0; s < S; s++) {
                  const hit = outcome[s * O + j];
                  if (p.side >= 0 && hit === p.side) trial[s] -= p.conf;
                  if (hit === side) trial[s] += p.conf;
                }
                const w = winVs(trial, othersMax, othersCnt);
                if (w > best + 1e-9) {
                  best = w;
                  p.side = side;
                  scores[i] = trial;
                  improved = true;
                }
              }
            }
            if (!improved) break;
          }
        }
      }
    }
    const toWin = shares(scores);

    return members.map((m, i) => ({
      id: m.id,
      won: base[i].won,
      lost: base[i].lost,
      asPicked: asPicked[i],
      toWin: toWin[i],
      alive: toWin[i] > 0 || asPicked[i] > 0,
      switches: switchIdx
        .filter((j) => vecs[i][j].side !== current[i][j].side && vecs[i][j].side >= 0)
        .map((j) => ({ gameId: open[j].id, side: vecs[i][j].side === 1 ? "home" : "away", conf: vecs[i][j].conf, had: current[i][j].had })),
    }));
  };
})(window.YPE);
