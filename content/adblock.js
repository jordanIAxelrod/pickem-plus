// Runs at document_start: flag the page so theme.css can hide ads before they paint,
// then keep removing ad nodes that get injected later.
(function () {
  const root = document.documentElement;
  // Lets the browser animate from one Pick'em page to the next.
  const moves = new CSSStyleSheet();
  moves.replaceSync("@media (prefers-reduced-motion: no-preference) { @view-transition { navigation: auto; } }");
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, moves];

  // Until Yahoo's styles load the browser shows a blank screen, white unless
  // the page says it's dark.
  const dark = document.createElement("meta");
  dark.name = "color-scheme";
  dark.content = "dark";
  root.append(dark);

  chrome.storage.local.get(["hideAds", "theme"], (s) => {
    const off = s.theme === false;
    moves.disabled = off;
    if (off) dark.remove();
    root.classList.toggle("ype-light", off);
    root.classList.toggle("ype-noads", s.hideAds !== false);
    root.classList.toggle("ype-themed", s.theme !== false);
  });
  root.classList.add("ype-noads", "ype-themed", "ype-loading"); // optimistic default, corrected above

  const AD_SELECTOR = [
    '[id^="ad_"]', ".ysfbenji", '[id^="google_ads"]', 'iframe[src*="doubleclick"]',
    'iframe[id^="google_ads"]', '[data-ad-slot]', ".ad-container", "#sda-LREC", '[id^="sda-"]',
  ].join(",");

  let queued = false;
  const sweep = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (!root.classList.contains("ype-noads")) return;
      document.querySelectorAll(AD_SELECTOR).forEach((n) => n.remove());
    });
  };
  new MutationObserver(sweep).observe(root, { childList: true, subtree: true });
  document.addEventListener("DOMContentLoaded", sweep);
})();
