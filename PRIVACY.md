# Privacy Policy: Pick'em Plus for Yahoo

_Last updated: December 20, 2026_

Pick'em Plus is a browser extension that restyles and adds features to Yahoo Pro Football Pick'em pages. It has no server of its own, and the developer collects no data.

## What the extension stores
Everything below is kept only in your browser's extension storage (`chrome.storage.local`) and never sent to the developer:
- **Your Anthropic API key**, if you enter one for the "Make my picks with Claude" feature.
- **Your settings**: theme, ad removal, live scores, ranking preference, default risk level, favorite team.
- **A cache of betting lines** for games already seen, so finished games still show their line.

## What the extension sends, and where
- **ESPN (site.api.espn.com):** requests for public NFL scores, schedules, betting lines and injury reports. No personal information is included.
- **Anthropic (api.anthropic.com):** only when you click "Research & pick". The request contains your API key (to authenticate), this week's open games and lines, your chosen risk level, your favorite team setting and any note you type. Anthropic's handling of that data is described in its privacy policy: https://www.anthropic.com/legal/privacy

## What the extension reads on Yahoo pages
It reads the Pick'em page you are viewing (games, your picks, and group members' picks shown on that page) to display spreads, scores, rankings and win odds. This data is processed in your browser and is not stored or sent anywhere, except the open games sent to Anthropic when you ask Claude for picks.

## What it never does
- It never submits picks or changes your Yahoo account; "Fill in these picks" only fills the form, and you press Save yourself.
- It does not sell or share data, use analytics, or track browsing on other sites. It only runs on football.fantasysports.yahoo.com/pickem pages.

## Contact
Open an issue at https://github.com/jordanIAxelrod/yahoo-pickem-plus/issues
