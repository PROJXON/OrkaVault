import React from "react";
import Icon from "./Icon";

/*
 * Stat tile (DS reporting: stat): label · value · delta with a trend arrow
 * · optional sparkline (`series`). Put several in <StatTiles>.
 * delta: a number (+ is up); `unit` defaults to "%". `goodWhen="down"` is
 * for numbers where falling is good (e.g. weak passwords): it only flips
 * the arrow's colour meaning, via the DS's up/down classes.
 */
export function Delta({ n, unit = "%", goodWhen = "up" }) {
  const dir = n > 0 ? "up" : n < 0 ? "down" : "flat";
  const tone = dir === "flat" ? "flat" : goodWhen === "down" ? (dir === "up" ? "down" : "up") : dir;
  return (
    <span className={`ok-delta ${tone}`}>
      <Icon name={`ui.trend-${dir}`} size={14} />
      {n > 0 ? "+" : ""}
      {n}
      {unit}
      <span className="ok-sr"> {dir === "up" ? "up" : dir === "down" ? "down" : "no change"}</span>
    </span>
  );
}

export function Spark({ values, w = 120, h = 28, fluid = false, area = false }) {
  if (!values || values.length < 2) return null;
  const mx = Math.max(...values);
  const mn = Math.min(...values);
  const rg = mx - mn || 1;
  const d = values
    .map((v, i) => `${i ? "L" : "M"}${((i / (values.length - 1)) * w).toFixed(1)} ${(h - 2 - ((v - mn) / rg) * (h - 4)).toFixed(1)}`)
    .join(" ");
  return (
    <svg className="ok-spark" viewBox={`0 0 ${w} ${h}`} width={fluid ? "100%" : w} height={h} preserveAspectRatio="none" aria-hidden="true">
      {area && <path className="area" d={`${d} L${w} ${h} L0 ${h} Z`} />}
      <path d={d} />
    </svg>
  );
}

export default function StatTile({ label, value, icon, delta, unit, goodWhen, series, className = "" }) {
  return (
    <div className={`ok-stat ${className}`}>
      <span className="lbl">
        {icon && <Icon name={icon} size={14} />}
        {label}
      </span>
      <span className="v">
        <span className="ok-num">{value}</span>
        {delta != null && <Delta n={delta} unit={unit} goodWhen={goodWhen} />}
      </span>
      {series && <Spark values={series} fluid area />}
    </div>
  );
}

export function StatTiles({ children, className = "" }) {
  return <div className={`ok-stats ${className}`}>{children}</div>;
}
