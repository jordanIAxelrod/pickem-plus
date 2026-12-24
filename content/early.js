// Runs as soon as the page has been read, before Yahoo's images and ESPN load:
// recolors what the stylesheet can't, then shows the page.
window.YPE = window.YPE || {};
(function (Y) {
  // Yahoo styles some parts of the page inline or with one-off classes
  // (week buttons, your-row highlight, tabs). Find anything still painted a
  // light color and recolor it to match the dark theme.
  Y.darkenLeftovers = () => {
    if (!document.documentElement.classList.contains("ype-themed")) return;
    const roots = ["#yspmain", "#yspsub", "#ysf-page-header"].map((s) => document.querySelector(s)).filter(Boolean);
    for (const root of roots) {
      for (const n of root.querySelectorAll("*")) {
        if (n.closest("#ype-scores, #ype-claude, #ype-summary, #ype-prefill, #ype-autopilot, #ype-value, #ype-season, #ype-group-tools, #ype-whatif, .ype-lost-badge, .ype-line")) continue;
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
        // Light outlines, such as the one around the message list.
        for (const side of ["top", "right", "bottom", "left"]) {
          const c = cs.getPropertyValue(`border-${side}-color`).match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/);
          if (!c || !parseFloat(cs.getPropertyValue(`border-${side}-width`)) || (c[4] != null && c[4] < 0.3)) continue;
          if ((0.299 * c[1] + 0.587 * c[2] + 0.114 * c[3]) / 255 > 0.55) n.style.setProperty(`border-${side}-color`, "var(--ype-border)", "important");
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

  // adblock.js holds the page on the dark background until it's ready, so
  // Yahoo's white boxes never show. main.js reveals it with the scoreboard in
  // place; don't wait long for that. theme.css has a last-resort limit.
  const root = document.documentElement;
  Y.reveal = () => {
    if (!root.classList.contains("ype-loading")) return;
    root.classList.replace("ype-loading", "ype-enter");
    setTimeout(() => root.classList.remove("ype-enter"), 400);
  };
  setTimeout(Y.reveal, 1200);

  // Dim the page as soon as another Pick'em page is clicked. It comes back if
  // the click doesn't go anywhere (or on Back).
  const stay = () => root.classList.remove("ype-leaving");
  addEventListener("click", (e) => {
    const a = e.target.closest?.("a[href]");
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if ((a.target && a.target !== "_self") || a.origin !== location.origin || !a.pathname.startsWith("/pickem")) return;
    if (a.pathname === location.pathname && a.search === location.search) return;
    root.classList.add("ype-leaving");
    setTimeout(stay, 3000);
  });
  addEventListener("pageshow", stay);

  chrome.storage.local.get(["theme"], (s) => {
    if (s.theme !== false) Y.darkenLeftovers();
  });
})(window.YPE);
