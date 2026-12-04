import React, { useEffect, useState } from "react";
import { Icon } from "../../components/kit";

/*
 * One floating pane of the three-pane workspace (DS K.pane, SHELL §4,
 * V2-12): rail button · head (icon, title, tools, the size control) ·
 * optional toolbar · own scroll · optional foot. The DS CSS
 * (orka-v2.css `.pane[data-size]`) does the sizing; this only renders its
 * markup.
 */
export const PANE_NAMES = { catalog: "Catalog", work: "Workspace", dash: "Dashboard" };

const SIZES = [
  ["third", "ui.pane-third", "Thirds"],
  ["half", "ui.pane-half", "Half"],
  ["full", "ui.pane-full", "Full"],
];

export default function Pane({ id, title, icon, size, onSize, onCollapse, active, tools, toolbar, foot, children, className = "" }) {
  const name = PANE_NAMES[id];
  return (
    <section className={`pane ${active ? "pane-active" : ""} ${className}`} data-pane={id} data-size={size} aria-label={name}>
      <button type="button" className="pane-rail" onClick={() => onSize(id, "open")} aria-label={`Open ${name}`} data-tip={`Open ${name}`}>
        <Icon name={icon} size={18} />
        <span className="rail-lbl">{name}</span>
      </button>
      <div className="pane-inner">
        <header className="pane-head">
          <Icon name={icon} size={18} className="ph-ico" />
          <h2 className="ph-title ok-ell">{title || name}</h2>
          <div className="pane-tools">
            {tools}
            <div className="pane-ctl" role="group" aria-label={`${name} size`}>
              <button
                type="button"
                className="pc-min"
                onClick={onCollapse || (() => onSize(id, "rail"))}
                aria-label={`Collapse ${name}`}
                data-tip="Collapse"
              >
                <Icon name="ui.rail-close" size={14} />
              </button>
              {SIZES.map(([v, ic, label]) => (
                <button
                  key={v}
                  type="button"
                  className="pane-seg-b"
                  aria-pressed={size === v}
                  aria-label={label}
                  data-tip={label}
                  onClick={() => onSize(id, v)}
                >
                  <Icon name={ic} size={14} />
                </button>
              ))}
            </div>
          </div>
        </header>
        {toolbar && <div className="ok-toolbar">{toolbar}</div>}
        <div className="pane-scroll scroll-area">{children}</div>
        {foot && <footer className="pane-foot">{foot}</footer>}
      </div>
    </section>
  );
}

/*
 * Pane sizes, remembered per browser (a convenience, not a setting).
 * The rules are the DS's K.paneSize: Thirds = all three open; Half = this
 * pane + its mate, the third folded; Full = this pane, the others folded;
 * Collapse folds one (the rest share the room); a rail click reopens it.
 */
const ORDER = ["catalog", "work", "dash"];
const VALID = ["third", "half", "full", "rail"];
const DEFAULT_SIZES = { catalog: "third", work: "third", dash: "third" };
const STORE_KEY = "ov.vault.panes";

export function nextSizes(cur, key, size) {
  const open = { ...cur };
  if (size === "third") ORDER.forEach((k) => (open[k] = "third"));
  else if (size === "full") ORDER.forEach((k) => (open[k] = k === key ? "full" : "rail"));
  else if (size === "half") {
    const mate = key === "work" ? "catalog" : "work";
    ORDER.forEach((k) => (open[k] = k === key ? "half" : k === mate ? "third" : "rail"));
  } else if (size === "rail") {
    open[key] = "rail";
    let left = ORDER.filter((k) => open[k] !== "rail");
    if (!left.length) {
      const keep = key === "work" ? "catalog" : "work";
      open[keep] = "third";
      left = [keep];
    }
    left.forEach((k) => (open[k] = left.length === 1 ? "full" : "third"));
  } else if (size === "open") {
    open[key] = "third";
    ORDER.forEach((k) => {
      if (open[k] !== "rail") open[k] = "third";
    });
  }
  return open;
}

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s && ORDER.every((k) => VALID.includes(s[k])) && ORDER.some((k) => s[k] !== "rail")) return s;
  } catch {
    /* no storage, or junk in it */
  }
  return DEFAULT_SIZES;
}

export function usePaneSizes() {
  const [sizes, setSizes] = useState(load);
  useEffect(() => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(sizes));
    } catch {
      /* storage blocked: sizes just aren't remembered */
    }
  }, [sizes]);
  const setSize = (key, size) => setSizes((cur) => nextSizes(cur, key, size));
  return [sizes, setSize];
}
