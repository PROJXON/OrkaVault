import React from "react";
import { Send, CheckSquare, Eye, RotateCw, Search, Clock, Bell, Check, Key, FileText, LayoutGrid, UserRound } from "lucide-react";
import { Popout, ChipIcon, Tag, Icon } from "../kit";
import { ABOUT, APP_NAME, APP_VERSION, DS_VERSION } from "../../lib/appInfo";

/*
 * "What is OrkaVault?" (DS K.about / V20; plan Phase 7 §4): what it is, the
 * workflow as a chain, how to use it, where things are, and the versions.
 * Text lives in lib/appInfo.js (ABOUT); this file only adds the icons.
 */
const CHAIN_ICONS = [Send, CheckSquare, Eye, RotateCw];
const STEP_ICONS = [Search, Send, Bell, Check];
const PLACE_ICONS = [Key, FileText, LayoutGrid, Bell, UserRound];

export default function AboutPanel({ open, onClose }) {
  return (
    <Popout
      open={open}
      onClose={onClose}
      title={`What is ${APP_NAME}?`}
      icon="ui.help"
      action="Got it"
      closeOnly
    >
      <div className="ok-about">
        <p className="what">{ABOUT.what}</p>

        <div className="ok-kicker">The workflow</div>
        <div className="chain">
          {ABOUT.chain.map((label, i) => (
            <React.Fragment key={label}>
              {i > 0 && <Icon name="ui.chev-right" size={14} />}
              <Tag icon={CHAIN_ICONS[i]}>{label}</Tag>
            </React.Fragment>
          ))}
        </div>

        <div className="ok-kicker">How to use it</div>
        <ol className="ok-steps" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {ABOUT.steps.map((text, i) => (
            <li key={text} className="ok-step" style={{ gridTemplateColumns: "24px 32px minmax(0,1fr)" }}>
              <span className="no">{i + 1}</span>
              <ChipIcon icon={STEP_ICONS[i]} tone="brand" />
              <span className="t" style={{ fontWeight: "var(--fw-medium)" }}>{text}</span>
            </li>
          ))}
        </ol>

        <div className="ok-kicker">Where things are</div>
        <dl className="ok-dl">
          {ABOUT.places.map(([place, text], i) => (
            <React.Fragment key={place}>
              <dt>
                <Icon name={PLACE_ICONS[i]} size={14} />
                {place}
              </dt>
              <dd>{text}</dd>
            </React.Fragment>
          ))}
        </dl>

        <div className="ok-kicker">Version</div>
        <dl className="ok-dl">
          <dt>
            <Icon name={Clock} size={14} />
            {APP_NAME}
          </dt>
          <dd className="font-mono">{APP_VERSION}</dd>
          <dt>
            <Icon name={LayoutGrid} size={14} />
            OrkaOS Design System
          </dt>
          <dd className="font-mono">{DS_VERSION}</dd>
        </dl>
      </div>
    </Popout>
  );
}
