import InfoTip from "./InfoTip";
import { InjuryIcon } from "./PlayerRow";

export interface PitchPlayer {
  id: number;
  name: string;
  teamShort: string;
  position: 1 | 2 | 3 | 4;
  /** What the points pill shows: points, a projection, or the opponent before kickoff. */
  pts: string;
  /** Not played yet: the pill is drawn hollow. */
  pending?: boolean;
  captain?: boolean;
  vice?: boolean;
  /** Both teams have this player: drawn gray, since they cancel out. */
  shared?: boolean;
  title?: string;
  /** Doubt over playing: chance in percent and FPL's news. */
  avail?: { pct: number; news?: string | null };
}

/** One team's counting players laid out by position, goalkeeper at the top. */
export function Pitch({ label, side, players }: { label: string; side: "me" | "them"; players: PitchPlayer[] }) {
  return (
    <div className={`pitch ${side}`} role="group" aria-label={`${label}, by position`}>
      <div className="pitch-head">{label}</div>
      {([1, 2, 3, 4] as const).map((pos) => {
        const row = players.filter((p) => p.position === pos);
        if (!row.length) return null;
        return (
          <div key={pos} className="pitch-row">
            {row.map((p) => (
              <div key={p.id} className={`pc${p.shared ? " shared" : ""}`} title={p.title}>
                <span className={`pc-pts num${p.pending ? " pending" : ""}`}>{p.pts}</span>
                <span className="pc-nm">{p.name}</span>
                {p.avail ? (
                  <span className={`pc-inj${p.avail.pct >= 75 ? " doubt" : ""}`}>
                    <InfoTip trigger={<><InjuryIcon size={8} />{p.avail.pct}%</>} triggerClass="pc-inj-btn" label={`${p.avail.pct}% chance of playing`} align="left">
                      {p.avail.news || `${p.avail.pct}% chance of playing`}
                    </InfoTip>
                  </span>
                ) : (
                  <span className="pc-tm">{p.teamShort}</span>
                )}
                {(p.captain || p.vice) && <span className={`pc-c${p.captain ? "" : " vc"}`}>{p.captain ? "C" : "V"}</span>}

              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

/** Both teams' pitches: side by side when there is room, stacked when there is not, with a key to the marks. */
export function PitchPair({ children, projected = false }: { children: React.ReactNode; projected?: boolean }) {
  return (
    <div className="tv-pitch pitch-wrap">
      <div className="pitch-pair">{children}</div>
      <ul className="pitch-legend" aria-label="Key">
        <li><i className="pl-chip me" />{projected ? "Projected points" : "Points"}</li>
        <li><i className="pl-chip shared" />In both teams, cancels out</li>
        {!projected && <li><i className="pl-chip hollow" />Not played yet</li>}
        <li><i className="pl-c">C</i><i className="pl-c vc">V</i>Captain, vice</li>
        <li><i className="pl-inj"><InjuryIcon size={7} /></i>Doubt, tap for news</li>
      </ul>
    </div>
  );
}
