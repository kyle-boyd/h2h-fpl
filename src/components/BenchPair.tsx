import type { ReactNode } from "react";

interface Side {
  side: "me" | "them";
  title: string;
  total: string;
  rows: ReactNode;
}

/** Both benches behind one accordion, side by side once open (stacked on narrow phones). */
export default function BenchPair({ summary, me, them }: { summary: ReactNode; me: Side; them: Side }) {
  return (
    <details className="bench-line bench-pair">
      <summary>{summary}</summary>
      <div className="groups">
        {[me, them].map((s) => (
          <div key={s.side}>
            <div className="group-head" style={{ marginTop: 0 }}>
              <h3>{s.title}</h3>
              <span className="num muted">{s.total}</span>
            </div>
            {s.rows}
          </div>
        ))}
      </div>
    </details>
  );
}
