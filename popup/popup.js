const TOGGLES = ["theme", "hideAds", "liveScores", "rankByLost", "prefillSpread"];
chrome.storage.local.get([...TOGGLES, "apiKey"], (s) => {
  for (const k of TOGGLES) {
    const box = document.getElementById(k);
    box.checked = s[k] !== false;
    box.addEventListener("change", () => chrome.storage.local.set({ [k]: box.checked }));
  }
  if (s.apiKey) document.getElementById("apiKey").placeholder = "Saved (" + s.apiKey.slice(0, 10) + "…)";
});
document.getElementById("save").addEventListener("click", () => {
  const v = document.getElementById("apiKey").value.trim();
  const status = document.getElementById("status");
  if (!v) { status.textContent = "Enter a key first"; return; }
  chrome.storage.local.set({ apiKey: v }, () => {
    status.textContent = "Saved ✓";
    document.getElementById("apiKey").value = "";
  });
});
