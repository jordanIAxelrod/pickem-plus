// Live scoreboard strip + polling.
(function (Y) {
  const { el } = Y;

  function kickoff(g) {
    const d = new Date(g.date);
    return d.toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });
  }

  function card(g) {
    const live = g.state === "in";
    const done = g.state === "post";
    const row = (t) => {
      const lead = (done || live) && t.score > (t === g.home ? g.away.score : g.home.score);
      const poss = live && g.situation?.possession === t.id;
      return el(
        "div",
        { class: `ype-sc-team${lead ? " lead" : ""}${done && !t.winner ? " dim" : ""}` },
        el("img", { src: t.logo, alt: "", loading: "lazy" }),
        el("span", { class: "abbr" }, t.abbr),
        poss ? el("span", { class: "poss", title: "Possession" }, "●") : null,
        el("span", { class: "rec" }, t.record || ""),
        el("span", { class: "pts" }, g.state === "pre" ? Y.fmtSpreadFor(g, t.abbr) || "" : String(t.score ?? ""))
      );
    };
    const status = live
      ? `${g.detail}${g.situation?.downDistance ? " · " + g.situation.downDistance : ""}`
      : done
      ? g.detail
      : kickoff(g);
    return el(
      "div",
      { class: `ype-sc-card ${g.state}${g.situation?.redZone ? " redzone" : ""}`, title: g.situation?.lastPlay || "" },
      el("div", { class: "ype-sc-status" }, live ? el("span", { class: "ype-live-dot" }) : null, status),
      row(g.away),
      row(g.home),
      g.state === "pre" && g.odds?.overUnder ? el("div", { class: "ype-sc-ou" }, `O/U ${g.odds.overUnder}`) : null
    );
  }

  Y.renderScoreStrip = () => {
    if (!Y.week?.games?.length || !Y.settings.liveScores) return;
    const anchor = Y.$("#yspmain") || Y.$("#bd") || document.body;
    let strip = Y.$("#ype-scores");
    if (!strip) {
      strip = el("section", { id: "ype-scores" });
      const header = Y.$("#ysf-page-header");
      if (header) header.after(strip);
      else anchor.prepend(strip);
    }
    const order = { in: 0, pre: 1, post: 2 };
    const games = [...Y.week.games].sort((a, b) => order[a.state] - order[b.state] || new Date(a.date) - new Date(b.date));
    const live = games.filter((g) => g.state === "in").length;
    Y.fill(strip,
      el(
        "div",
        { class: "ype-sc-head" },
        el("h3", {}, `Week ${Y.page.week} Scoreboard`),
        live ? el("span", { class: "ype-badge live" }, el("span", { class: "ype-live-dot" }), `${live} live`) : null,
        el("span", { class: "ype-muted" }, `Updated ${new Date(Y.week.fetchedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`)
      ),
      el("div", { class: "ype-sc-row" }, games.map(card))
    );
  };

  // Poll fast while games are live (or about to start), slowly otherwise.
  Y.startPolling = () => {
    const tick = async () => {
      await Y.loadWeek();
      const now = Date.now();
      const hot = Y.week?.games?.some(
        (g) => g.state === "in" || (g.state === "pre" && new Date(g.date) - now < 15 * 60e3 && new Date(g.date) - now > -6 * 3600e3)
      );
      setTimeout(tick, hot ? 30e3 : 5 * 60e3);
    };
    setTimeout(tick, 30e3);
  };
})(window.YPE);
