# FPL H2H Matchup Viewer

Opponent-first viewer for Fantasy Premier League head-to-head leagues.
Read only, public FPL API, no login.

URL: `/league/{leagueId}/gw/{gw}?entry={teamId}&mode=prep|live|review`
(`mode` is optional; by default it follows the deadline and gameweek status.)

## Run

```bash
npm install
npm run dev
```

Behind an HTTPS proxy (e.g. a sandbox), Node's fetch needs `NODE_USE_ENV_PROXY=1`.

## Status

- [x] Step 1: finished-gameweek matchup (score, shared vs differentials, captain, bench, autosubs, chips, hits).
      Engine checked against FPL's official points for all 12 teams in The Nonlocals, GW1–12: 144/144 exact.
- [x] Step 2: live polling (60s, visible tab only), live table, all 6 matchups scored live, provisional bonus,
      players still to play, pending autosubs. Checked: provisional bonus vs FPL's awarded bonus in 120/120 finished
      fixtures; live table replay of GW12 reproduces FPL's table exactly; all 72 GW1–12 match scores match FPL.
      Not yet checked against a real live gameweek.
- [x] Step 3: prep mode. Likely XIs from last gameweek (or the pre-Free-Hit team), projected points
      (last 5 finished gameweeks' points per game x games this week x chance of playing), captain + one transfer
      what-if saved in localStorage, differential finder, opponent weak spots, league stakes, deep links to FPL.
      Live mode also shows a projected final score.
- [ ] Step 4: win chance, what-if
- [ ] Step 5: review mode, season matrix

## Code map

- `src/lib/fpl/client.ts`: server-only FPL fetch with caching and backoff
- `src/lib/fpl/parse.ts`: defensive parsers for every endpoint
- `src/lib/fpl/score.ts`: pure scoring engine (autosubs, captaincy, chips, hits, shared/differential split)
- `src/lib/matchup.ts`: joins the calls into one matchup view
- `src/app/api/matchup`: JSON endpoint for client polling (step 2)

## Notes

- Once a gameweek is finished, FPL returns picks with autosubs already applied (sub moved into the XI).
  The engine simulates autosubs for live weeks and labels FPL's own subs afterwards.
- `bootstrap-static` is ~2.4 MB, above Next's 2 MB fetch-cache limit, so a trimmed copy is cached instead.
