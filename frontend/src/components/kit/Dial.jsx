import React, { useId } from "react";

/*
 * Ring + Dial (DS reporting: ring / dial / headline). The dial is the app's
 * ONE headline number, the same on every page (plan R6: Vault health %).
 *
 * Ring: achieved = solid arc; the gap up to `target` is hatched; the target
 * is a red tick. `value == null` draws a plain track and a dash, never
 * "null%". `history`: up to 4 earlier values as thin inner rings.
 */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function Ring({ value, target, size = 72, stroke, num, unit = "%", label = "Value", caption, history = [], done = false }) {
  const pid = useId().replace(/:/g, "");
  const empty = value == null;
  const v = empty ? 0 : clamp(Number(value), 0, 100) / 100;
  const w = stroke || Math.max(6, Math.round(size / 9));
  const r = (size - w) / 2;
  const c = 2 * Math.PI * r;
  const hasT = target != null && !empty;
  const t = hasT ? clamp(Number(target), 0, 100) / 100 : 1;
  const cx = size / 2;
  const a = 2 * Math.PI * t;
  const shown = empty ? "–" : num != null ? String(num) : String(Math.round(v * 100));
  const pct = empty ? "" : unit;
  const aria = `${label}: ${empty ? "no value yet" : shown + pct}${hasT ? `, target ${target}${unit}` : ""}`;

  return (
    <span className={`ok-ring ${done ? "done" : ""}`} style={{ width: size, height: size }} role="img" aria-label={aria}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <defs>
          <pattern id={pid} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect className="ok-hatch-bg" width="7" height="7" />
            <line className="ok-hatch-line" x1="1" y1="0" x2="1" y2="7" />
          </pattern>
        </defs>
        <circle className="trk" cx={cx} cy={cx} r={r} strokeWidth={w} />
        {!empty && t > v && (
          <circle
            className="gap"
            cx={cx}
            cy={cx}
            r={r}
            strokeWidth={w}
            stroke={`url(#${pid})`}
            strokeDasharray={`0 ${(c * v).toFixed(2)} ${(c * (t - v)).toFixed(2)} ${c.toFixed(2)}`}
          />
        )}
        {!empty && <circle className="val" cx={cx} cy={cx} r={r} strokeWidth={w} strokeDasharray={`${(c * v).toFixed(2)} ${c.toFixed(2)}`} />}
        {history.slice(0, 4).map((hv, i) => {
          const hr = r - w / 2 - 5 - i * 6;
          if (hr <= 6) return null;
          const hc = 2 * Math.PI * hr;
          return (
            <circle
              key={i}
              className="hist"
              cx={cx}
              cy={cx}
              r={hr}
              strokeWidth="2.5"
              style={{ opacity: 0.9 - i * 0.2 }}
              strokeDasharray={`${((hc * clamp(hv, 0, 100)) / 100).toFixed(2)} ${hc.toFixed(2)}`}
            />
          );
        })}
        {hasT && (
          <line
            className="tick"
            x1={(cx + (r - w / 2 - 2) * Math.cos(a)).toFixed(2)}
            y1={(cx + (r - w / 2 - 2) * Math.sin(a)).toFixed(2)}
            x2={(cx + (r + w / 2 + 2) * Math.cos(a)).toFixed(2)}
            y2={(cx + (r + w / 2 + 2) * Math.sin(a)).toFixed(2)}
          />
        )}
      </svg>
      <span className="c" aria-hidden="true">
        <span className="v" style={{ fontSize: Math.round(size * (history.length ? 0.2 : 0.27)) }}>
          {shown}
          {pct && <sup>{pct}</sup>}
        </span>
        {caption && <span className="l">{caption}</span>}
      </span>
    </span>
  );
}

/* Dial: the big headline ring (164 px) with its label under it. */
export default function Dial({ value, target, label, size = 164, num, unit, history, done }) {
  return (
    <span className="ok-dial">
      <Ring value={value} target={target} size={size} stroke={14} num={num} unit={unit} label={label} history={history} done={done} />
      <span className="l">{label}</span>
    </span>
  );
}
