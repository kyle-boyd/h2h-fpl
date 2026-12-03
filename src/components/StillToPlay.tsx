import type { MatchupView, StillToPlaySide } from "@/lib/matchup";
import LocalTime from "./LocalTime";

const fmt = (n: number) => n.toFixed(1);

function SideCell({ s, cls, label }: { s: StillToPlaySide; cls: "me" | "them"; label: string }) {
  return (
    <div className={`stp-side ${cls}`}>
      <span className="sr-only">{label}: </span>
      {s.players.length === 0 ? (
        <span className="muted small">Nobody</span>
      ) : (
        <span className="stp-names">
          {s.players.map((p, i) => (
            <span key={p.id} className={p.counts ? undefined : "muted"} title={p.counts ? undefined : "On the bench: counts only if autosubbed on"}>
              {p.name}
              {p.multiplier > 1 && ` (C ×${p.multiplier})`}
              {!p.counts && " (bench)"}
              {i < s.players.length - 1 ? ", " : ""}
            </span>
          ))}
        </span>
      )}
      <span className="stp-exp num">{s.players.length ? `+${fmt(s.expected)}` : ""}</span>
    </div>
  );
}

export default function StillToPlay({ view }: { view: MatchupView }) {
  const list = view.stillToPlay;
  if (!list) return null;
  const other = view.stillToPlayOther ?? { me: 0, them: 0 };
  const showOther = Math.abs(other.me) >= 0.5 || Math.abs(other.them) >= 0.5;
  const meTotal = list.reduce((a, f) => a + f.me.expected, 0) + other.me;
  const themTotal = list.reduce((a, f) => a + f.them.expected, 0) + other.them;
  const sgn = (n: number) => (n < 0 ? `−${fmt(-n)}` : `+${fmt(n)}`);
  return (
    <section className="panel" aria-label="Still to play">
      <h2>Still to play</h2>
      {list.length === 0 ? (
        <p className="muted small">No matches left that involve either team.</p>
      ) : (
        <>
          <div className="stp-head small muted" aria-hidden="true">
            <span>Match</span>
            <span style={{ color: "var(--me)" }}>You</span>
            <span style={{ color: "var(--them)" }}>Them</span>
          </div>
          <ul className="stp">
            {list.map((f) => {
              const net = f.me.expected - f.them.expected;
              return (
                <li key={f.fixtureId}>
                  <div className="stp-fx">
                    <strong>
                      {f.home} {f.state === "playing" ? `${f.homeScore ?? 0}–${f.awayScore ?? 0}` : "v"} {f.away}
                    </strong>
                    <span className="small">
                      {f.state === "playing" ? (
                        <span className="live-now"><span className="live-dot" aria-hidden="true" />{f.minute}&apos;</span>
                      ) : f.kickoff ? (
                        <LocalTime iso={f.kickoff} />
                      ) : (
                        "Date to be set"
                      )}
                    </span>
                    {Math.abs(net) >= 0.5 && (
                      <span className={`small ${net > 0 ? "net-pos" : "net-neg"}`}>
                        {net > 0 ? `+${fmt(net)} you` : `+${fmt(-net)} them`}
                      </span>
                    )}
                  </div>
                  <SideCell s={f.me} cls="me" label="You" />
                  <SideCell s={f.them} cls="them" label="Them" />
                </li>
              );
            })}
          </ul>
          {showOther && (
            <div className="stp-foot stp-other">
              <span className="small muted" title="A bench player who already scored coming on for a starter who does not play, or the armband passing to the vice captain">
                Autosubs and captaincy
              </span>
              <span className="num small">{sgn(other.me)}</span>
              <span className="num small">{sgn(other.them)}</span>
            </div>
          )}
          <div className="stp-foot">
            <span className="small muted">Points expected still to come</span>
            <span className="num" style={{ color: "var(--me)" }}>{sgn(meTotal)}</span>
            <span className="num" style={{ color: "var(--them)" }}>{sgn(themTotal)}</span>
          </div>
          <p className="small muted">
            Expected points from each match, after likely autosubs and captaincy, from the same simulation as the
            projected final, so score now + still to come = projected final. Players in both teams appear on both sides.
          </p>
        </>
      )}
    </section>
  );
}
