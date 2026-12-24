// Runs at document_start: flag the page so theme.css can hide ads before they paint,
// then keep removing ad nodes that get injected later.
(function () {
  const root = document.documentElement;
  chrome.storage.local.get(["hideAds", "theme"], (s) => {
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
