import MatchupSkeleton from "./MatchupSkeleton";

/** What a first visit sees while the server works the page out: the top bar's shape, then the page's. */
export default function FirstLoadSkeleton() {
  return (
    <div className="first-load">
      <header className="topbar sk-topbar" aria-hidden="true">
        <span className="sk" style={{ width: 140, height: 18 }} />
        <span className="sk" style={{ width: 180, height: 34, borderRadius: 9 }} />
        <span className="sk" style={{ width: 200, height: 34, borderRadius: 9 }} />
      </header>
      <MatchupSkeleton />
    </div>
  );
}
