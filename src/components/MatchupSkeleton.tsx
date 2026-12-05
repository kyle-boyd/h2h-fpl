/** Placeholder for the matchup page body while the next matchup, gameweek or mode loads. Same layout as the page. */
export default function MatchupSkeleton() {
  const bar = (w: string | number, h = 12, extra: React.CSSProperties = {}) => (
    <span className="sk" style={{ width: w, height: h, ...extra }} />
  );
  const rows = (n: number, h = 12) =>
    Array.from({ length: n }, (_, i) => (
      <div key={i} className="sk-row">{bar(`${55 + ((i * 17) % 40)}%`, h)}{bar(28, h)}</div>
    ));
  return (
    <div className="sk-page" aria-busy="true" aria-label="Loading matchup">
      <main className="grid">
        <aside className="col-left">
          <section className="panel">{bar(90, 10, { marginBottom: 14 })}{rows(12)}</section>
          <section className="panel">{bar(90, 10, { marginBottom: 14 })}{rows(6)}</section>
        </aside>
        <div className="col-middle">
          <section className="panel sk-hero">
            <div className="sk-hero-top">
              <div>{bar(48, 16, { marginBottom: 10 })}{bar(150, 22, { marginBottom: 8 })}{bar(110)}</div>
              <div className="sk-score">{bar(140, 84, { borderRadius: 12 })}</div>
              <div className="sk-right">{bar(48, 16, { marginBottom: 10 })}{bar(150, 22, { marginBottom: 8 })}{bar(110)}</div>
            </div>
            <div className="sk-center">{bar(90, 36, { borderRadius: 10 })}</div>
          </section>
          <section className="panel">{bar(160, 10, { marginBottom: 14 })}{bar("100%", 170, { borderRadius: 10 })}</section>
          <section className="panel">{bar(160, 10, { marginBottom: 14 })}{rows(6, 18)}</section>
        </div>
        <aside className="col-right">
          <section className="panel">{bar(110, 10, { marginBottom: 14 })}{rows(6)}</section>
          <section className="panel">{bar(110, 10, { marginBottom: 14 })}{rows(8)}</section>
        </aside>
      </main>
      <span className="sr-only" role="status">Loading…</span>
    </div>
  );
}
