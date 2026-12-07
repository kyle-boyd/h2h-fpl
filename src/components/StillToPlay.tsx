import type { MatchupView, StillToPlaySide } from "@/lib/matchup";
import { voice } from "@/lib/voice";
import InfoTip from "./InfoTip";
import LocalTime from "./LocalTime";

const fmt = (n: number) => n.toFixed(1);
const sgn = (n: number) => (n < 0 ? `−${fmt(-n)}` : `+${fmt(n)}`);
const WHEN: Intl.DateTimeFormatOptions = { weekday: "short", hour: "numeric", minute: "2-digit" };

function names(s: StillToPlaySide) {
  if (s.players.length === 0) return <span className="bench">nobody</span>;
  return s.players.map((p, i) => (
    <span key={p.id} className={p.counts ? undefined : "bench"} title={p.counts ? undefined : "On the bench: counts only if autosubbed on"}>
      {p.name}{p.multiplier > 1 ? ` (C ×${p.multiplier})` : ""}{p.counts ? "" : " (bench)"}{i < s.players.length - 1 ? ", " : ""}
    </span>
  ));
}

/** Live: the matches left that involve either team, in order, with the points each side expects from them. */
export default function StillToPlay({ view }: { view: MatchupView }) {
  const list = view.stillToPlay;
  if (!list) return null;
  const v = voice(view.voice);
  const other = view.stillToPlayOther ?? { me: 0, them: 0 };
  const meTotal = list.reduce((a, f) => a + f.me.expected, 0) + other.me;
  const themTotal = list.reduce((a, f) => a + f.them.expected, 0) + other.them;
  const showOther = Math.abs(other.me) >= 0.5 || Math.abs(other.them) >= 0.5;

  return (
    <section className="panel" aria-label="Still to play">
      <h2>
        <span>
          Still to play
          <InfoTip label="About these numbers" align="left">
            Points each side expects from each match, from the same simulation as the projected final, after likely
            autosubs and captaincy. Score now + still to come = projected final.
          </InfoTip>
        </span>
        <span>{list.length ? `${list.length} match${list.length === 1 ? "" : "es"}` : ""}</span></h2>
      {list.length === 0 ? (
        <p className="muted small" style={{ margin: 0 }}>No matches left that involve either team.</p>
      ) : (
        <>
          <ol className="tl">
            {list.map((f) => (
              <li key={f.fixtureId} className={`tl-item${f.state === "playing" ? " playing" : ""}`}>
                <div className="tl-when">
                  <strong className="num">
                    {f.home} {f.state === "playing" ? `${f.homeScore ?? 0}–${f.awayScore ?? 0}` : "v"} {f.away}
                  </strong>
                  {f.state === "playing" ? (
                    <span className="tl-live">LIVE {f.minute}&apos;</span>
                  ) : (
                    <small>{f.kickoff ? <LocalTime iso={f.kickoff} opts={WHEN} /> : "Date to be set"}</small>
                  )}
                </div>
                <div className="tl-stack" title="Points each side expects from this match">
                  {f.me.expected > 0.05 && <div className="me" style={{ flex: f.me.expected }}>+{fmt(f.me.expected)}</div>}
                  {f.them.expected > 0.05 && <div className="them" style={{ flex: f.them.expected }}>+{fmt(f.them.expected)}</div>}
                  {f.me.expected <= 0.05 && f.them.expected <= 0.05 && <div className="none" style={{ flex: 1 }}>bench only</div>}
                </div>
                <div className="tl-who">
                  <span><b className="me">{v.shortTag("me")}:</b> {names(f.me)}</span>
                  <span><b className="them">{v.spectator ? v.shortTag("them") : "Them"}:</b> {names(f.them)}</span>
                </div>
              </li>
            ))}
            <li className="tl-item end">
              <div className="tl-when">
                <strong>Projected final</strong>
                <small className="num">
                  {view.projectedFinal ? <>{view.projectedFinal.me.mean} – {view.projectedFinal.them.mean}</> : null}
                </small>
              </div>
            </li>
          </ol>
          {showOther && (
            <div className="tl-total" title="A bench player who already scored coming on for a starter who does not play, or the armband passing to the vice captain">
              <span>Autosubs and captaincy</span>
              <span className="num">{sgn(other.me)}</span>
              <span className="num">{sgn(other.them)}</span>
            </div>
          )}
          <div className="tl-total">
            <span>Points expected still to come</span>
            <b className="me num">{sgn(meTotal)}</b>
            <b className="them num">{sgn(themTotal)}</b>
          </div>
        </>
      )}
    </section>
  );
}
