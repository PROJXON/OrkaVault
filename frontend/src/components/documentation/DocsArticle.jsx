import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";

// In-app frame for a Documentation page (Phase 4d; V2 layout Phase 11): an
// optional right-aligned tools row, the article as one card, and a quiet
// "On this page" side card built from the rendered <h2 id> headings
// (ContentMarkdown gives them ids via rehype-slug or an explicit {#id}), plus
// #fragment scrolling, which React Router doesn't do itself. `bodyKey`
// changes whenever the Markdown does, so the headings are re-read once it
// has rendered. No page header: the shell's path pill names the page.
//
// The public /legal/* shell (LegalLayout) has its own copy of this logic
// inside a full-page layout; this one sits inside DashboardLayout.
export default function DocsArticle({ bodyKey, tools, children, aside, before }) {
  const location = useLocation();
  const articleRef = useRef(null);
  const [toc, setToc] = useState([]);

  useEffect(() => {
    const headings = articleRef.current?.querySelectorAll(".legal-body h2[id]") ?? [];
    setToc(Array.from(headings, (h) => ({ id: h.id, title: h.textContent })));
  }, [bodyKey]);

  // Scroll only the nearest scrolling ancestor (the shell's .ov-work-scroll).
  // Element.scrollIntoView() would also scroll the overflow:hidden shell
  // containers above it, shoving the top bar off-screen and leaving a gap
  // under the work area's bottom fade.
  useEffect(() => {
    const id = decodeURIComponent(location.hash.slice(1));
    const target = id && bodyKey ? document.getElementById(id) : null;
    if (!target) return;
    let scroller = target.parentElement;
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) {
      scroller = scroller.parentElement;
    }
    if (!scroller) {
      target.scrollIntoView();
      return;
    }
    const offset = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    scroller.scrollTop += offset - parseFloat(getComputedStyle(scroller).paddingTop || "0");
  }, [location.hash, bodyKey]);

  return (
    <div className="page ov-mpage ov-doc">
      <div className="page-inner">
        {tools && <div className="ov-doc-tools">{tools}</div>}
        {before}
        <div className={toc.length ? "ov-doc-grid" : undefined}>
          <article ref={articleRef} className="ok-card legal-prose ov-doc-article">
            {children}
          </article>
          {toc.length > 0 && (
            <nav aria-label="On this page" className="ov-doc-toc">
              <p className="ok-kicker">On this page</p>
              <ol>
                {toc.map((s) => (
                  <li key={s.id}>
                    <Link to={{ hash: s.id }} replace aria-current={location.hash === `#${s.id}` ? "location" : undefined}>
                      {s.title}
                    </Link>
                  </li>
                ))}
                {aside}
              </ol>
            </nav>
          )}
        </div>
      </div>
    </div>
  );
}
