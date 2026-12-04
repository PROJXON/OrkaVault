import React, { useRef } from "react";
import Icon from "./Icon";

/*
 * Banded form (COMPONENTS 38 + V12, live scoring): a row of section dots
 * that tick green, colour-banded sections each with a full-height coloured
 * rule, a progress bar (FormHead) and a "To finish" list (FormFoot).
 *
 * React version of OrkaKit.bandForm({ live: true }) + formSync(): instead of
 * scanning the DOM for [data-need], each section says what it needs, from
 * the caller's state, so the score always matches the data.
 *
 *   const sections = [
 *     { title: "Basics", tone: "brand", hint: "What it is",
 *       needs: [{ label: "Name", filled: !!name }, { label: "URL", filled: !!url }],
 *       body: <>…<Field need …/></> },
 *     { title: "Notes", tone: "knowledge", filled: !!notes, body: … },  // no needs: done when anything is filled
 *   ];
 *   const score = scoreBands(sections);
 *   <Popout wide head={<FormHead pct={score.pct} />} foot={<FormFoot missing={score.missing} />} …>
 *     <BandForm sections={sections} />
 *   </Popout>
 *
 * Tones: brand, people, work, knowledge, growth, insight, success, warning, error.
 */
export function scoreBands(sections) {
  let total = 0;
  let filled = 0;
  const missing = [];
  const done = sections.map((s) => {
    const needs = s.needs || [];
    needs.forEach((n) => {
      total += 1;
      if (n.filled) filled += 1;
      else missing.push({ label: n.label, tone: s.tone || "brand" });
    });
    if (s.done != null) return !!s.done;
    return needs.length ? needs.every((n) => n.filled) : !!s.filled;
  });
  return { pct: total ? Math.round((filled / total) * 100) : 0, missing, done, total, filled };
}

function Tick({ on }) {
  return <span className={`ok-tick ${on ? "on" : ""}`} aria-hidden="true">{on && <Icon name="status.check" />}</span>;
}

export default function BandForm({ sections, className = "" }) {
  const bands = useRef([]);
  const { done } = scoreBands(sections);

  const jump = (i) => {
    const b = bands.current[i];
    if (!b) return;
    b.scrollIntoView({ block: "nearest", behavior: "smooth" });
    b.querySelector("input,select,textarea")?.focus({ preventScroll: true });
  };

  return (
    <div className={`ok-bform ${className}`} data-live="1">
      <div className="ok-jump pf-dots" role="group" aria-label="Sections">
        {sections.map((s, i) => (
          <button
            key={s.title}
            type="button"
            className={`ok-jchip tone-${s.tone || "brand"} ${done[i] ? "done" : ""}`}
            onClick={() => jump(i)}
            aria-label={`${s.title}: ${done[i] ? "complete" : "to do"}`}
          >
            <span className="dot">{done[i] && <Icon name="status.check" size={12} />}</span>
            {s.title}
          </button>
        ))}
      </div>
      <div className="pf-well">
        {sections.map((s, i) => (
          <section key={s.title} ref={(el) => (bands.current[i] = el)} className={`ok-band tone-${s.tone || "brand"}`} aria-label={s.title}>
            <header>
              <i className="dot" aria-hidden="true" />
              <span className="k">{s.title}</span>
              {s.hint && <span className="hint">{s.hint}</span>}
              <Tick on={done[i]} />
            </header>
            <div className="b">{s.body}</div>
          </section>
        ))}
      </div>
    </div>
  );
}

/* The form's progress bar, for the Popout `head` slot. */
export function FormHead({ pct = 0, label = "Ready to save" }) {
  const v = Math.max(0, Math.min(100, Math.round(pct)));
  return (
    <span className="pf-prog" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={v}>
      <span className="bar"><i style={{ width: `${v}%` }} /></span>
      <b>{v}%</b>
    </span>
  );
}

/* "To finish:" + the missing fields as chips in their section's colour, for the Popout `foot` slot. */
export function FormFoot({ missing = [], label = "To finish:" }) {
  if (!missing.length) return null;
  return (
    <span className="pf-togo">
      <span className="k">{label}</span>
      <span className="list">
        {missing.map((m) => (
          <span key={m.label} className={`pf-chip tone-${m.tone || "neutral"}`}>{m.label}</span>
        ))}
      </span>
    </span>
  );
}
