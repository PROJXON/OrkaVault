import React, { useState } from "react";

/*
 * Show all (COMPONENTS 20): long lists show the first `n`, then a
 * "Show all N noun" button. Never a scroll inside a scroll.
 * `children` is an array of nodes (keys required, as for any list).
 */
export default function ShowAll({ children, n = 8, noun = "" }) {
  const [open, setOpen] = useState(false);
  const items = React.Children.toArray(children);
  if (items.length <= n || open) return <>{items}</>;
  return (
    <>
      {items.slice(0, n)}
      <button type="button" className="ok-btn text sm ok-showall" onClick={() => setOpen(true)}>
        <span>Show all {items.length}{noun ? ` ${noun}` : ""}</span>
      </button>
    </>
  );
}
