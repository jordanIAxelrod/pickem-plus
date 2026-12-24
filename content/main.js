// Entry point: wires every feature together on page load and on each refresh.
(async function (Y) {
  await Y.loadSettings();
  document.documentElement.classList.toggle("ype-themed", !!Y.settings.theme);
  document.documentElement.classList.toggle("ype-light", !Y.settings.theme);

  const refresh = () => {
    try {
      Y.renderScoreStrip();
      if (Y.page.isMyPicks) Y.enhanceMyPicks();
      if (Y.page.isGroupPicks) Y.enhanceGroupPicks();
      Y.darkenLeftovers();
    } catch (e) {
      console.error("[Pick'em Plus]", e);
    }
  };
  document.addEventListener("ype:week", refresh);

  // Closing lines for finished games are only needed on the picks page.
  await Y.loadWeek({ fetchMissingOdds: Y.page.isMyPicks });
  if (!Y.week) refresh();
  Y.reveal();
  if (Y.page.isMyPicks) {
    Y.rememberTeam();
    Y.mountClaude();
    if (!(await Y.startAutopilot())) Y.prefillFromSpreads();
    Y.showValuePicks();
  }
  if (Y.page.isPerformance) Y.showSeasonReport();
  Y.startPolling();
})(window.YPE);
