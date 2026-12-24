# Privacy Policy: Pick'em Plus

_Last updated: December 24, 2026_

Pick'em Plus is a browser extension that restyles and adds features to Yahoo Pro Football Pick'em pages. It has no server of its own, and the developer collects no data.

## What the extension stores
Everything below is kept only in your browser's extension storage (`chrome.storage.local`) and never sent to the developer:
- **Your Anthropic API key**, if you enter one for the "Make my picks with Claude" feature.
- **Your settings**: theme, ad removal, live scores, ranking preference, default risk level, favorite team.
- **Autopilot data**, if you turn it on: your league page address, the picks autopilot has saved and which games you changed yourself.
- **Season totals for your league**, if you open the Weekly Performance page: each member's team name and their points and correct picks per week.
- **Your team's number in each league**, from the address of your My Picks page, so the season report can highlight you.
- **A cache of betting lines** for games already seen, so finished games still show their line.

## What the extension sends, and where
- **ESPN (site.api.espn.com):** requests for public NFL scores, schedules, betting lines and injury reports. No personal information is included.
- **Anthropic (api.anthropic.com):** only when you click "Research & pick". The request contains your API key (to authenticate), this week's open games and lines, your chosen risk level, your favorite team setting and any note you type. Anthropic's handling of that data is described in its privacy policy: https://www.anthropic.com/legal/privacy
- **Yahoo (football.fantasysports.yahoo.com):** uses the sign-in already in your browser. On My Picks it loads Yahoo's public pick percentages. On Weekly Performance it loads your league's Group Picks pages for past weeks. If you turn on Autopilot, it loads your own picks pages and saves picks and tiebreakers through Yahoo's pick form. The extension never sees your password.

## What the extension reads on Yahoo pages
It reads the Pick'em page you are viewing, and the Yahoo pages listed above (games, your picks, and group members' picks), to display spreads, scores, rankings, win odds and the season report. This data is processed in your browser. Only the items listed under "What the extension stores" are kept, and nothing is sent anywhere except the open games sent to Anthropic when you ask Claude for picks.

## What it never does
- It never saves picks unless you turn on Autopilot, which is off by default. Everything else only fills the form, and you press Save yourself.
- It does not sell or share data, use analytics, or track browsing on other sites. It only runs on football.fantasysports.yahoo.com/pickem pages.

## Contact
Open an issue at https://github.com/jordanIAxelrod/pickem-plus/issues
