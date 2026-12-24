// Entry point: wires every feature together on page load and on each refresh.
(async function (Y) {
  await Y.loadSettings();
  document.documentElement.classList.toggle("ype-themed", !!Y.settings.theme);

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
  if (Y.page.isMyPicks) {
    Y.prefillFromSpreads();
    Y.mountClaude();
  }
  Y.startPolling();
})(window.YPE);
