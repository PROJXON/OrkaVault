import React from "react";
import Icon from "./Icon";
import Status from "./Status";

/*
 * Progress layer (COMPONENTS 51–52; PROGRESS-LAYER.md). Used by Phase 9 for
 * Managers / Admins only (plan R7). No badges, points, streaks or rankings.
 *
 *  LoopRing  the ring that fills ("3 of 4 this week"); medal when complete.
 *  LoopCard  ring + count + the loop as one verb chain + the steps.
 * o: { done, total, unit = "this week", complete = "Workflow Complete" }
 */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const isFull = (o) => o.total > 0 && o.done >= o.total;
export const loopLabel = (o) => (isFull(o) ? o.complete || "Workflow Complete" : `${o.done} of ${o.total} ${o.unit || "this week"}`);

function Arc({ done, total, size, sw }) {
  const r = (size - sw) / 2;
  const c = 2 * Math.PI * r;
  const p = total ? clamp(done / total, 0, 1) : 0;
  const m = size / 2;
  return (
    <svg className="ok-lring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <circle className="trk" cx={m} cy={m} r={r} fill="none" strokeWidth={sw} />
      <circle
        className="arc"
        cx={m}
        cy={m}
        r={r}
        fill="none"
        strokeWidth={sw}
        strokeLinecap="round"
        strokeDasharray={c.toFixed(1)}
        strokeDashoffset={(c * (1 - p)).toFixed(1)}
        transform={`rotate(-90 ${m} ${m})`}
      />
    </svg>
  );
}

export default function LoopRing({ done = 0, total = 0, size = 40, label }) {
  const o = { done, total };
  const full = isFull(o);
  const lg = size > 48;
  return (
    <span className={`ok-loopmark ${full ? "complete" : ""} ${lg ? "lg" : ""}`} role="img" aria-label={label || `${done} of ${total} done`}>
      <Arc done={done} total={total} size={size} sw={lg ? 6 : 5} />
      <span className="in" aria-hidden="true">{full ? <Icon name="progress.badge" size={lg ? 20 : 16} /> : done}</span>
    </span>
  );
}

/*
 * LoopSlot (DS K.loop.slot): the sidebar's progress card. A button with the
 * ring and its label; on the rail the label becomes a tooltip.
 */
export function LoopSlot({ done = 0, total = 0, unit, complete, onClick }) {
  const o = { done, total, unit, complete };
  const l = loopLabel(o);
  return (
    <button type="button" className="ok-loopslot" onClick={onClick} aria-label={`Your progress: ${l}`} data-tip-collapsed={l}>
      <LoopRing done={done} total={total} size={34} label={l} />
      <span className="lbl">{l}</span>
    </button>
  );
}

/* steps: [{ label, done }]; chain: "Approve → Rotate → Fix → Review". */
export function LoopCard({ done = 0, total = 0, unit, complete, chain, steps }) {
  const o = { done, total, unit, complete };
  return (
    <div className="ok-loopcard">
      <div className="top">
        <LoopRing done={done} total={total} size={56} label={loopLabel(o)} />
        <div className="t">
          <b>{loopLabel(o)}</b>
          {chain && <span className="chain">{chain}</span>}
        </div>
      </div>
      {steps?.length > 0 && (
        <div className="ok-lsteps">
          {steps.map((q) => (
            <div key={q.label} className={`ok-lstep ${q.done ? "done" : ""}`}>
              <Status kind={q.done ? "done" : "todo"} label={q.done ? "Done" : "To do"} iconOnly />
              <span className="q">{q.label}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
