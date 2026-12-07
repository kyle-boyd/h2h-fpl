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
- [x] Step 3: prep mode. Likely XIs from last gameweek (or the pre-Free-Hit team), captain + one transfer
      what-if saved in localStorage, differential finder, opponent weak spots, league stakes, deep links to FPL.
- [x] Step 4: win chance (simulation, below) and the live what-if tap. In live mode every player with something
      left to play has a "What if?" button: pick scores / assists / clean sheet (several can be stacked) and the
      simulation re-runs in the browser (~10 ms) to show the new projected finals and win chance. Knock-on effects
      are included: a goal means the other team conceded (their keeper and defenders lose the clean sheet), a clean
      sheet covers the whole defence and stops the other team's attackers scoring. Impossible combinations are
      disabled (a clean sheet for a team that concedes in the scenario).
- [x] Live "Still to play": every remaining match involving either team, in kickoff order (viewer's timezone),
      with who plays in it on each side and the points expected from it after autosubs and captaincy. A separate row
      covers points not tied to a match (a bench player who already scored coming on), so score now + still to come
      = projected final.
- [x] Form: each team's last 5 results before the gameweek shown, as pills in the table (W-D-L and points scored
      are in the hover title).
- [x] Step 5: review mode and season page.
      Review (finished gameweeks): what decided it in one line (the biggest factor in the winner's favour, and
      whether it alone flipped the result), best and worst picks each side with expected points, and a luck check:
      win chance at the deadline with the teams as actually picked (model trained on earlier weeks only) vs the result,
      plus how many teams your score would have beaten that week.
      Season (`/league/{id}/season?entry=`): your gameweek-by-gameweek results (score, week rank, league position),
      and a teams x gameweeks matrix with W-D-L, expected wins from all-play and a luck column.
      Computed W-D-L and points match FPL's table for all 12 teams.
- [x] Every matchup in the league is viewable: each match in the "GW matches" list links to it. Opening one you are
      not in adds `&me={your entry}` to the URL; the page then names both sides by manager first name ("Will leads
      by 2", "Cory's bench") instead of "you" and "them" (team names if the first names clash), shows a "Back to my
      match" bar, and hides the prep plan (plans are only for your own team). Wording lives in `src/lib/voice.ts`.
      Opening your own match from the opponent's side redirects to the normal view. On phones (where the match list
      sits at the bottom) a matchup dropdown sits at the top of every gameweek page, your match first.
- [x] Loading skeleton: a matchup takes about a second to build, and Next keeps the old page up until the new one
      has fully arrived (a Suspense fallback only showed at the very end, adding ~300 ms). So `NavPending` swaps the
      page body for a skeleton as soon as a link, dropdown or arrow key heads to another matchup page, and removes
      it when the new URL is in place. The live refresh does not trigger it.
- [x] Gameweek picker: an app-styled menu on desktop (status per gameweek, keyboard support), the phone's own
      picker on touch screens, on its own large row on phones. Form fields are 16px on touch screens so iOS does not
      zoom in when one is tapped. Every team in the league table opens its matchup.
- [x] Simplified pages: each fact shown once. Removed the "How the score is built", "Biggest swings",
      "Differential finder" and "Their weak spots" panels (their content is in the hero, Differentials or the player
      rows); the luck check keeps only all-play and best/worst picks; finished benches and prep benches collapse to
      one line. Explanations sit behind an `InfoTip` (hover with a mouse, tap on a phone).

## Projection model

Component model (`src/lib/fpl/model.ts`), built only from finished gameweeks before the one shown:

- Minutes: chance of starting, of reaching 60, of a sub appearance (recent weeks weighted more, shrunk to a prior).
- Attack: xG/xA per 90 blended with actual goals, adjusted for opponent defence and home/away.
- Defence: team concede rates with shrinkage, Poisson clean-sheet chance. Plus bonus, defensive contribution,
  saves and card rates. League-wide calibration of assists vs xA, goals and clean sheets.

`src/lib/fpl/sim.ts` simulates the gameweek thousands of times (goals conceded shared per team, so clean sheets
are correlated; autosubs and captain/vice applied each run). Gives the mean, an 80% range and win chance.
In live mode each player's remainder uses the game state: time left, subbed off / unused / on the pitch,
clean sheet still held, 60 minutes reached or not, defensive-contribution pace, saves so far.

Backtest GW6–12 (trained only on earlier weeks, against the original pre-autosub XIs), vs the old
5-week/season blend: team error 10.6 vs 13.7 pts, bias 0.0 vs +8.8, Brier 0.213 vs 0.231 (coin flip 0.25),
matchup calls 24.5 vs 25.5 of 42 (within noise). The 80% range covered 77% of actual scores.
Known simplification: a player on the pitch is assumed to stay on to full time.

- [x] UI refresh: "versus" layout. Hero with big scores, the verdict and the win chance, and in review a one-line written summary of what decided it.
      Differentials as a mirrored chart by position with the gap equation above it. Light and dark themes (follows
      the system, sun/moon toggle overrides it, saved in localStorage). Colours checked for contrast and
      colour-blind separation in both themes.

- [x] Win chance through the week (live and review): one step per match that involves either team, re-running
      the simulation with the finished matches fixed, labelled with the players who moved the gap most. FPL has no
      event times, so it cannot step per goal. Matches that kicked off together are drawn in a shaded band, each step
      sized by the match's Shapley value (its effect averaged over every finishing order), which adds up exactly to
      the real change across the band. Checked on GW2–13 (72 matches): every replay ends on the actual result,
      and 327 mid-week checkpoints are well calibrated (83 calls at 95% or more either way, 1 wrong).
      Deadline win chance over the same matches: favourite won 49 of 72, never overconfident in any band.

- [x] Live recorder: every 5 minutes during a gameweek, `/api/record` saves what changed in FPL's live data
      (Upstash Redis, about 50 KB a week). Recorded weeks replace the per-match shares with real moments: the win
      chance each time either team's points changed, with the match clock and score. Checked with a synthetic
      gameweek built from GW13: every stat replays exactly, minutes are exact 99.6% of the time (at most 4 off, just
      after a substitution) and every player's final points match FPL. Weeks before recording started stay per match. While a
      gameweek is live, the match in progress shows its recorded moments up to "Now".

## Live recorder setup

If FPL is down or updating (it is, for a while after each gameweek), a call answers 200 with `status: "skipped: …"` and writes nothing; the next call records everything that changed in between. Only other failures (Upstash, bugs) return 5xx, so cron-job.org's failure emails mean something needs fixing.


1. Vercel project > Storage > Upstash for Redis (free plan) > connect it to this project. That adds
   `KV_REST_API_URL` and `KV_REST_API_TOKEN`.
2. Vercel project > Settings > Environment Variables: add `CRON_SECRET`, a long random string
   (for example from `openssl rand -hex 24`). Redeploy so both take effect.
3. cron-job.org > Create cronjob: URL `https://<your-app>/api/record`, every 5 minutes, method GET, header
   `Authorization: Bearer <CRON_SECRET>`.
4. Check `https://<your-app>/api/record/status?gw=<gw>`: `entries` grows once the first match kicks off. Before
   that, the cron job's history shows `idle: no match has started yet`.

Without the Upstash variables (local dev) a file under `.data/` stands in; on Vercel the endpoint refuses to run.

## Code map

- `src/lib/fpl/client.ts`: server-only FPL fetch with caching and backoff
- `src/lib/fpl/parse.ts`: defensive parsers for every endpoint
- `src/lib/fpl/score.ts`: pure scoring engine (autosubs, captaincy, chips, hits, shared/differential split)
- `src/lib/fpl/model.ts`, `src/lib/fpl/sim.ts`: projection model and Monte Carlo simulation (pure)
- `src/lib/projections.ts`: loads model inputs, builds live simulation teams
- `src/lib/review.ts`: what decided a matchup, best/worst picks, all-play (pure)
- `src/lib/timeline.ts`: win chance after each kickoff slot and each match's share (replays the gameweek)
- `src/lib/season.ts`: season results matrix, positions over time, luck
- `src/lib/matchup.ts`: joins the calls into one matchup view
- `src/components/VersusHero.tsx`: score hero shared by prep, live and review
- `src/components/ThemeToggle.tsx`: light/dark override
- `src/lib/recording.ts`, `src/lib/recorder.ts`, `src/lib/store.ts`: live recorder (diff, replay, storage)
- `src/app/api/record`: recorder endpoint for cron-job.org; `/api/record/status` shows progress
- `src/app/api/matchup`: JSON endpoint for client polling (step 2)

## Notes

- Backtests (review luck check, timeline replays) use player prices as they are today, not as they were then,
  as one input to each player's starting estimate. That leaks a little hindsight into past weeks, so the calibration
  figures above are slightly optimistic.

- Once a gameweek is finished, FPL returns picks with autosubs already applied (sub moved into the XI).
  The engine simulates autosubs for live weeks and labels FPL's own subs afterwards.
- `bootstrap-static` is ~2.4 MB, above Next's 2 MB fetch-cache limit, so a trimmed copy is cached instead.
