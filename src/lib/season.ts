import "server-only";
import { FplError, fplGet, TTL } from "./fpl/client";
import { ParseError, parseMatches, parseStandings, type H2HMatch } from "./fpl/parse";
import { loadBootstrap, ViewError } from "./matchup";

export type Result = "W" | "D" | "L";

export interface SeasonCell {
  gw: number;
  oppId: number | null;
  oppName: string;
  pf: number;
  pa: number;
  result: Result;
  /** Teams this score beat that week (draws count half), out of the rest of the league. */
  allPlayWins: number;
  /** 1 = highest score in the league that week. */
  weekRank: number;
  /** League position after this gameweek, from results so far. */
  position: number;
}

export interface SeasonRow {
  entryId: number;
  name: string;
  player: string;
  rank: number;
  cells: Map<number, SeasonCell>;
  won: number;
  drawn: number;
  lost: number;
  points: number;
  pointsFor: number;
  pointsAgainst: number;
  /** Wins you would expect from your scores if you had played everyone each week. */
  expectedWins: number;
  /** Actual wins (draws half) minus expected wins. */
  luck: number;
}

export interface SeasonView {
  leagueId: number;
  leagueName: string;
  gws: number[];
  rows: SeasonRow[];
  /** Gameweek in progress, not in the matrix yet. */
  liveGw: number | null;
  latestGw: number;
  events: { id: number; name: string; deadline: string; finished: boolean }[];
  /** Mismatches between our W-D-L and FPL's table, if any. */
  warnings: string[];
}

const res = (a: number, b: number): Result => (a > b ? "W" : a < b ? "L" : "D");

export async function loadSeason(leagueId: number): Promise<SeasonView> {
  try {
    const [boot, standingsRaw] = await Promise.all([loadBootstrap(), fplGet(`/leagues-h2h/${leagueId}/standings/`, TTL.league)]);
    if (!standingsRaw) throw new ViewError(`League ${leagueId} was not found, or it is not a head to head league.`);
    const st = parseStandings(standingsRaw);
    const finished = boot.events.filter((e) => e.finished && e.id >= st.startEvent).map((e) => e.id);
    const cur = boot.events.find((e) => e.isCurrent);
    const liveGw = cur && !cur.finished ? cur.id : null;

    const perGw = await Promise.all(
      finished.map(async (gw) => {
        const raw = await fplGet(`/leagues-h2h-matches/league/${leagueId}/?event=${gw}`, TTL.picksFinished);
        return { gw, matches: raw ? parseMatches(raw).matches : ([] as H2HMatch[]) };
      }),
    );

    const rows = new Map<number, SeasonRow>(
      st.rows.map((r) => [
        r.entryId,
        {
          entryId: r.entryId, name: r.entryName, player: r.playerName, rank: r.rank, cells: new Map(),
          won: 0, drawn: 0, lost: 0, points: 0, pointsFor: 0, pointsAgainst: 0, expectedWins: 0, luck: 0,
        },
      ]),
    );

    for (const { gw, matches } of perGw) {
      const scores: { id: number; pts: number }[] = [];
      for (const m of matches)
        for (const e of [m.entry1, m.entry2]) if (e.id !== null && rows.has(e.id)) scores.push({ id: e.id, pts: e.points });

      for (const m of matches) {
        for (const [a, b] of [[m.entry1, m.entry2], [m.entry2, m.entry1]] as const) {
          if (a.id === null) continue;
          const row = rows.get(a.id);
          if (!row) continue;
          const others = scores.filter((s) => s.id !== a.id);
          const apw = others.reduce((s, o) => s + (a.points > o.pts ? 1 : a.points === o.pts ? 0.5 : 0), 0);
          const result = res(a.points, b.points);
          row.cells.set(gw, {
            gw, oppId: b.id, oppName: b.name, pf: a.points, pa: b.points, result,
            allPlayWins: apw,
            weekRank: 1 + others.filter((o) => o.pts > a.points).length,
            position: 0,
          });
          if (result === "W") row.won++; else if (result === "D") row.drawn++; else row.lost++;
          row.points += result === "W" ? 3 : result === "D" ? 1 : 0;
          row.pointsFor += a.points;
          row.pointsAgainst += b.points;
          row.expectedWins += others.length ? apw / others.length : 0;
        }
      }

      // Positions after this week: league points, then points for (FPL's tiebreak).
      const order = [...rows.values()].sort((x, y) => y.points - x.points || y.pointsFor - x.pointsFor);
      order.forEach((r, i) => {
        const c = r.cells.get(gw);
        if (c) c.position = i + 1;
      });
    }

    const warnings: string[] = [];
    for (const r of rows.values()) {
      r.luck = r.won + r.drawn / 2 - r.expectedWins;
      const fpl = st.rows.find((x) => x.entryId === r.entryId)!;
      if (fpl.played === r.won + r.drawn + r.lost && (fpl.won !== r.won || fpl.drawn !== r.drawn || fpl.points !== r.points))
        warnings.push(`${r.name}: FPL has ${fpl.won}-${fpl.drawn}-${fpl.lost}, we count ${r.won}-${r.drawn}-${r.lost}.`);
    }
    if (st.hasNext) warnings.push("League has more than one page of teams; only the first page is shown.");

    return {
      leagueId,
      leagueName: st.leagueName,
      gws: finished,
      rows: [...rows.values()].sort((a, b) => a.rank - b.rank),
      liveGw,
      latestGw: liveGw ?? boot.events.find((e) => e.isNext)?.id ?? finished.at(-1) ?? 1,
      events: boot.events.map((e) => ({ id: e.id, name: e.name, deadline: e.deadline, finished: e.finished })),
      warnings,
    };
  } catch (e) {
    if (e instanceof ViewError) throw e;
    if (e instanceof ParseError) throw new ViewError(`FPL data came back in an unexpected shape (${e.message}).`);
    if (e instanceof FplError)
      throw new ViewError(e.status === 429 || e.status === 403 ? "FPL is rate limiting requests right now. Try again in a minute." : `Could not reach FPL (${e.message}).`);
    throw e;
  }
}
