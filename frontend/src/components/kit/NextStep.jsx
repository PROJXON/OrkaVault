import React from "react";
import Btn from "./Btn";

/*
 * Your next step (DS K.nextStep; V2-BASELINE V7 "the home answers what
 * now"). One card, one filled button: the page's single filled action.
 *   <NextStep title="Reveal AWS root before 3 PM" text="…" action="Open it" onAction={…} />
 * Without `action` it is a plain statement (e.g. "All clear").
 */
export default function NextStep({ kicker = "Your next step", title, text, action, onAction, actionProps, className = "" }) {
  return (
    <section className={`ok-nextstep ${className}`}>
      <div className="ok-kicker">{kicker}</div>
      <div className="ns-row">
        <div className="ns-t">
          <h2 className="ok-h2">{title}</h2>
          {text && <p>{text}</p>}
        </div>
        {action && (
          <Btn kind="filled" size="lg" iconEnd="ui.next" onClick={onAction} {...actionProps}>
            {action}
          </Btn>
        )}
      </div>
    </section>
  );
}
