# Chrome Web Store listing

Copy these into the Chrome Web Store Developer Dashboard (https://chrome.google.com/webstore/devconsole). The same text works for Opera add-ons (https://addons.opera.com/developer/) and Edge Add-ons (https://partner.microsoft.com/dashboard/microsoftedge).

## Store listing

The name avoids "Yahoo" (a trademark); the description says it works with Yahoo Pick'em, which describes compatibility.

**Name:** Pick'em Plus

**Summary (132 characters max):**
Ad-free, modern Yahoo Pick'em with spreads, live scores, points-lost ranks, win odds, what-ifs and Claude-powered picks.

**Category:** Lifestyle › Entertainment

**Description:**
An upgrade for Yahoo Pro Football Pick'em.

• Modern dark design with ads removed
• Live scoreboard with possession and down & distance
• Point spreads and over/unders next to every game on My Picks
• Points lost, won and in play, with confidence points
• Group Picks ranked by fewest points lost
• Each team's chance to win the week, from spreads and live scores, assuming everyone plays to win
• Your best move: which pick to switch to raise your odds
• What-if scenarios: click a winner and watch the standings change
• Make my picks with Claude: choose a risk level and a favorite team; Claude researches injuries, news and weather and fills in your picks for you to review and save

Claude picks need your own Anthropic API key, stored only in your browser. The extension never submits picks for you.

Not affiliated with Yahoo, ESPN or the NFL.

**Screenshots:** 1280×800 or 640×400 PNG/JPEG, 1 to 5 of them. Suggested: My Picks with the Line column, Group Picks with the What-if bar and win chances, the Claude panel with results.

**Small promo tile (optional):** 440×280.

**Icon:** icons/icon128.png

## Privacy practices tab

**Single purpose:** Enhances Yahoo Pro Football Pick'em pages with a modern design, live scores, spreads, standings tools and optional AI-assisted picks.

**Permission justifications:**
- `storage`: saves the user's settings, their Anthropic API key and a cache of betting lines, locally.
- Host `football.fantasysports.yahoo.com`: the only site the extension runs on; it restyles and adds features to Pick'em pages.
- Host `site.api.espn.com`: fetches public NFL scores, betting lines and injury reports.
- Host `api.anthropic.com`: sends the user's request to Claude when they click "Research & pick".

**Remote code:** No. All code is bundled in the package.

**Data usage disclosures:**
- Authentication information: yes (the user's Anthropic API key, stored locally and sent only to api.anthropic.com).
- Website content: yes (reads the Pick'em page being viewed; open games are sent to Anthropic only when the user asks for picks).
- Certify: not sold to third parties; not used for unrelated purposes; not used for creditworthiness or lending.

**Privacy policy URL:** https://github.com/jordanIAxelrod/pickem-plus/blob/main/PRIVACY.md

## Upload
1. `npm install && npm run package`
2. Upload `release/pickem-plus-v1.0.0.zip` in the dashboard.
3. Bump `version` in manifest.json (and package.json) for every new upload.
