import React from "react";

/*
 * Skeleton (DS states): placeholder shapes in the real geometry, so nothing
 * jumps when data lands. kind: "row" (catalog rows) | "tile" | "card" | "stat".
 */
const S = (style) => <span className="ok-skel" style={style} />;

export default function Skeleton({ kind = "row", n = 4 }) {
  const list = Array.from({ length: n }, (_, i) => i);
  if (kind === "row")
    return (
      <div aria-hidden="true">
        {list.map((i) => (
          <div className="ok-row" key={i}>
            {S({ width: 36, height: 36, borderRadius: 10 })}
            <span className="ok-grow">
              {S({ width: `${55 + ((i * 13) % 30)}%`, height: 14 })}
              {S({ width: "40%", height: 10, marginTop: 8 })}
            </span>
            {S({ width: 44, height: 20 })}
          </div>
        ))}
      </div>
    );
  if (kind === "tile")
    return (
      <div aria-hidden="true" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(180px,1fr))", gap: "var(--space-3)" }}>
        {list.map((i) => (
          <div className="ok-tile" key={i}>
            {S({ width: 36, height: 36, borderRadius: 10 })}
            {S({ width: "70%", height: 14 })}
            {S({ width: "40%", height: 12 })}
          </div>
        ))}
      </div>
    );
  if (kind === "stat")
    return (
      <div className="ok-stats" aria-hidden="true">
        {list.map((i) => (
          <div className="ok-stat" key={i}>
            {S({ width: "60%", height: 12 })}
            {S({ width: "45%", height: 28 })}
            {S({ width: "100%", height: 24 })}
          </div>
        ))}
      </div>
    );
  return <span aria-hidden="true">{S({ width: "100%", height: 120 })}</span>;
}
