# Pick'em Plus

A browser extension for Yahoo Pro Football Pick'em: a modern ad-free design, live scores, spreads, points-lost rankings, win odds with what-if scenarios, and picks researched by Claude.

Works in Chrome, Opera, Edge, Brave and other Chromium browsers.

## Features

**Everywhere**
- Modern dark theme with Yahoo's ads removed.
- Live scoreboard strip that updates every 30 seconds while games are on (scores, possession, down and distance).

**My Picks**
- Line column with each team's spread and the over/under (closing lines for finished games).
- Empty picks are prefilled from the spread: favorites, with the most confidence points on the biggest spreads. Picks you already made are kept, nothing is saved until you press Yahoo's Save, and you can turn it off in the popup.
- Tiebreakers are filled in too: the two game scores and the highest- and lowest-scoring teams, estimated from the spread and over/under.
- Value picks: games where far more people picked a team than its real chance of winning, using Yahoo's pick percentages and the betting line.
- Tied games count as lost for everyone.
- Autopilot (off by default): saves spread picks and tiebreakers for this week and every later week, checks again every 6 hours and 25 minutes before each kickoff while your browser is open, and keeps picks you changed yourself.
- Live score on each game in progress, with your pick tinted green or red by whether it's winning.
- Summary of points lost, won, in play and still to play (confidence points included).

**Group Picks**
- Each team's points lost, with ranking by fewest points lost.
- Win chance for every team: spreads become game probabilities (updated from the live score), and the rest of the week is simulated thousands of times. "Playing to win" assumes each team switches picks on games that haven't kicked off whenever that raises its own chance.
- Your chance to win the week, and your best move if switching a pick would help.
- What-if scenarios: click the winner of any game that isn't final, and points lost, ranks and win chances update.

**Weekly Performance**
- Season report: each member's points lost per week, correct picks, how often their most confident picks hit, and weeks won, next to a player who just picks every favorite.
- Week winners highlighted, and weeks that haven't been played hidden.

**Make my picks with Claude**
- Choose a risk level (Safe, Balanced, Bold, YOLO) and, optionally, a favorite team to back up to a set point spread.
- Claude searches for injuries, news and weather, then picks every open game with a win probability and a reason (and confidence points in confidence leagues).
- "Fill in these picks" fills the form; you review and press Yahoo's Save yourself.
- Needs your own Anthropic API key (console.anthropic.com → API Keys). One run uses Claude Opus 5.5 with web search.

## Install

**From a release:** download the latest `pickem-plus-vX.Y.Z.zip` from [Releases](https://github.com/jordanIAxelrod/pickem-plus/releases), unzip it, then load the folder as below.

**From source:**
```bash
npm install
npm run build
```

**Load it:** open `chrome://extensions` (Opera: `opera://extensions`, Edge: `edge://extensions`), turn on **Developer mode**, click **Load unpacked**, and choose the folder. Then click the extension icon to add your Anthropic API key if you want Claude picks.

## Development
- `content/`: scripts that run on Yahoo Pick'em pages (theme, scoreboard, My Picks, tiebreakers, value picks, Autopilot, Group Picks, season report, win model, Claude panel).
- `src/background.js`: service worker that fetches ESPN data and calls the Claude API; bundled to `dist/` by `npm run build`.
- `popup/`: settings popup.
- `npm run package` builds `release/pickem-plus-vX.Y.Z.zip` for the Chrome Web Store or a GitHub release.
- `npm run icons` regenerates the icons.

## Privacy
No data is collected by the developer. See [PRIVACY.md](PRIVACY.md).

## Disclaimer
Not affiliated with or endorsed by Yahoo, ESPN or the NFL. Scores and betting lines come from ESPN's public data. Win probabilities are estimates for entertainment.

## License
[MIT](LICENSE)
