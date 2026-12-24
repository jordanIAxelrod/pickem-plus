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
   * Returns per-member { won, lost, asPicked, bestVsBoard, toWin, switches }.
   */
  Y.simulateWeek = ({ members, games, forced = {}, confidence, sims = 4000 }) => {
    const gameIds = games.map((g) => g.id);
    const decided = {}; // gameId -> "home" | "away" | "tie"
    const open = []; // undecided games: { id, p, switchable }
    for (const g of games) {
      // A What-if winner on a game that hasn't kicked off: picks there are
      // still open (and rivals' may be hidden), and nobody picking knows the
      // result. So choices are made on the real odds, and only the scoring
      // uses the What-if winner (`fixed`).
      if (forced[g.id] && g.state === "pre") open.push({ id: g.id, p: Y.homeWinProb(g), switchable: true, fixed: forced[g.id] === "home" ? 1 : 0 });
      else if (forced[g.id]) decided[g.id] = forced[g.id];
      else if (g.state === "post") decided[g.id] = g.home.score > g.away.score ? "home" : g.home.score < g.away.score ? "away" : "tie";
      else open.push({ id: g.id, p: Y.homeWinProb(g), switchable: g.state === "pre" });
    }

    // Points each member already has from decided games.
    const base = members.map((m) => {
      let won = 0, lost = 0;
      for (const [gid, pk] of Object.entries(m.picks)) {
        const r = decided[gid];
        if (!r) continue;
        if (r === pk.side) won += pk.conf;
        else lost += pk.conf; // a tied game is a loss for both sides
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
    // Outcomes for scoring: the same samples with What-if winners applied.
    const hasFixed = open.some((o) => o.fixed != null);
    const evalOutcome = hasFixed ? outcome.slice() : outcome;
    if (hasFixed) for (let j = 0; j < O; j++) if (open[j].fixed != null) for (let s = 0; s < S; s++) evalOutcome[s * O + j] = open[j].fixed;

    // Per-member pick vectors on open games: side (1 home / 0 away / -1 none) and conf.
    const N = members.length;
    const mk = (m, i) => {
      let free = [...freeConf[i]];
      return open.map((o) => {
        const pk = m.picks[o.id];
        if (pk) return { side: pk.side === "home" ? 1 : 0, conf: pk.conf, had: true };
        // Unused confidence values only help on games that can still be picked.
        if (!o.switchable) return { side: -1, conf: 0, had: false };
        return { side: -1, conf: confidence ? free.shift() ?? 0 : 1, had: false };
      });
    };
    const current = members.map(mk);

    const scoresFor = (vec, i, oc = outcome) => {
      const out = new Float64Array(S);
      for (let s = 0; s < S; s++) {
        let v = base[i].won;
        for (let j = 0; j < O; j++) {
          const p = vec[j];
          if (p.side >= 0 && oc[s * O + j] === p.side) v += p.conf;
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

    // Everyone's picks as they stand: `board` on the real odds (for choosing
    // moves) and `boardEval` with What-if winners applied (for scoring).
    const board = current.map((v, i) => scoresFor(v, i));
    const evalScores = (vec, i) => (hasFixed ? scoresFor(vec, i, evalOutcome) : scoresFor(vec, i));
    const boardEval = hasFixed ? current.map(evalScores) : board;
    const asPicked = shares(boardEval);

    // Rivals' best score in each sample, ignoring member i.
    const rivalsOf = (i, scores) => {
      const max = new Float64Array(S), cnt = new Uint16Array(S);
      for (let s = 0; s < S; s++) {
        let m = -1, c = 0;
        for (let k = 0; k < N; k++) {
          if (k === i) continue;
          const v = scores[k][s];
          if (v > m) { m = v; c = 1; } else if (v === m) c++;
        }
        max[s] = m;
        cnt[s] = c;
      }
      return [max, cnt];
    };

    // Score vector after moving pick p on game j to `side`.
    const flip = (sc, j, p, side) => {
      const t = new Float64Array(sc);
      if (!p.conf) return t;
      for (let s = 0; s < S; s++) {
        const hit = outcome[s * O + j];
        if (p.side >= 0 && hit === p.side) t[s] -= p.conf;
        if (hit === side) t[s] += p.conf;
      }
      return t;
    };

    // Member i's best picks on games that haven't kicked off, against rivals'
    // score vectors held fixed. Tries single switches, then pairs of switches
    // (two picks that only pay off together) when there are few enough.
    const switchIdx = open.map((o, j) => (o.switchable ? j : -1)).filter((j) => j >= 0);
    const bestResponse = (i, rivals) => {
      const vec = current[i].map((p) => ({ ...p }));
      let sc = board[i];
      const [rmax, rcnt] = rivalsOf(i, rivals);
      // Ranked by win chance, then by average margin over the best rival, so
      // a member who is behind everywhere (or has no picks yet) still moves
      // toward the picks that get them closest instead of getting stuck.
      const margin = (t) => {
        let m = 0;
        for (let s = 0; s < S; s++) m += t[s] - rmax[s];
        return m / S;
      };
      const better = (w, m) => w > best + 1e-9 || (w > best - 1e-9 && m > bestM + 1e-9);
      let best = winVs(sc, rmax, rcnt), bestM = margin(sc);
      const moves = [];
      for (const j of switchIdx) if (vec[j].conf) for (const side of [1, 0]) moves.push([j, side]);
      for (let pass = 0; pass < 6; pass++) {
        let improved = false;
        for (const [j, side] of moves) {
          if (vec[j].side === side) continue;
          const t = flip(sc, j, vec[j], side);
          const w = winVs(t, rmax, rcnt), m = margin(t);
          if (better(w, m)) { best = w; bestM = m; sc = t; vec[j].side = side; improved = true; }
        }
        if (!improved && moves.length <= 16) {
          for (let a = 0; a < moves.length && !improved; a++) {
            const [ja, sa] = moves[a];
            if (vec[ja].side === sa) continue;
            const ta = flip(sc, ja, vec[ja], sa);
            for (let b = a + 1; b < moves.length; b++) {
              const [jb, sb] = moves[b];
              if (jb === ja || vec[jb].side === sb) continue;
              const t = flip(ta, jb, vec[jb], sb);
              const w = winVs(t, rmax, rcnt), m = margin(t);
              // Pairs only count when they raise the win chance itself.
              if (w > best + 1e-9) {
                best = w; bestM = m; sc = t; vec[ja].side = sa; vec[jb].side = sb; improved = true;
                break;
              }
            }
          }
        }
        if (!improved) break;
      }
      return { vec, sc, win: best };
    };

    // "Playing to win": nobody knows which way rivals will switch, so this is
    // a repeated game (fictitious play). Each round, every member makes their
    // best move against the mix of moves rivals have made in earlier rounds.
    // The mixes settle on how a smart league would play; toWin is each
    // member's share of wins under them, so the numbers add up to 100%.
    // (Chaining single best responses instead can loop forever.)
    let bestVsBoard = asPicked, toWin = asPicked, myMove = null, keepWin = asPicked, moveWin = asPicked;
    if (switchIdx.length) {
      const pickRand = rng(7919 + Y.page.week);
      // Each member's past moves: score vectors on the real odds, and the
      // pick vectors behind them (re-scored with What-if winners at the end).
      const histSc = board.map((sc) => [sc]);
      const histVec = current.map((v) => [v]);
      // Rival score vectors where, in each sample, every member plays one of
      // their past moves at random. With `evalHist`, the same random choices
      // are also applied to the What-if scores.
      const sampleMix = (hist, evalHist) => {
        const real = [], ev = [];
        hist.forEach((h, k) => {
          if (h.length === 1) {
            real.push(h[0]);
            if (evalHist) ev.push(evalHist[k][0]);
            return;
          }
          const a = new Float64Array(S), b = evalHist ? new Float64Array(S) : null;
          for (let s = 0; s < S; s++) {
            const x = (pickRand() * h.length) | 0;
            a[s] = h[x][s];
            if (b) b[s] = evalHist[k][x][s];
          }
          real.push(a);
          if (b) ev.push(b);
        });
        return evalHist ? [real, ev] : real;
      };
      const ROUNDS = 12;
      for (let t = 0; t < ROUNDS; t++) {
        const rivals = sampleMix(histSc);
        const moves = members.map((_, i) => bestResponse(i, rivals));
        if (t === 0) bestVsBoard = moves.map((r, i) => winVs(evalScores(r.vec, i), ...rivalsOf(i, boardEval)));
        // The first entry is the raw board (unused points unplaced): drop it
        // once real moves exist.
        moves.forEach((r, i) => {
          if (t === 0) {
            histSc[i] = [r.sc];
            histVec[i] = [r.vec];
          } else {
            histSc[i].push(r.sc);
            histVec[i].push(r.vec);
          }
        });
      }
      const histEval = hasFixed ? histVec.map((vs, i) => vs.map((v) => evalScores(v, i))) : histSc;
      const [mix, mixEval] = sampleMix(histSc, histEval);
      toWin = shares(mixEval);
      // Each member's single best move against how rivals are likely to
      // play, chosen on the real odds and scored with What-if winners.
      myMove = members.map((_, i) => bestResponse(i, mix));
      moveWin = myMove.map((r, i) => winVs(evalScores(r.vec, i), ...rivalsOf(i, mixEval)));
      keepWin = members.map((_, i) => winVs(boardEval[i], ...rivalsOf(i, mixEval)));
    }

    return members.map((m, i) => {
      const vec = myMove ? myMove[i].vec : current[i];
      return {
        id: m.id,
        won: base[i].won,
        lost: base[i].lost,
        asPicked: asPicked[i],
        bestVsBoard: bestVsBoard[i],
        toWin: toWin[i],
        // Against how rivals are likely to play: keeping your picks vs. your best move.
        keepWin: keepWin[i],
        moveWin: moveWin[i],
        switches: switchIdx
          .filter((j) => vec[j].side !== current[i][j].side && vec[j].side >= 0)
          .map((j) => ({ gameId: open[j].id, side: vec[j].side === 1 ? "home" : "away", conf: vec[j].conf, had: current[i][j].had })),
      };
    });
  };
})(window.YPE);
