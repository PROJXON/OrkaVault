import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../lib/authContext";
import { useTheme } from "../../lib/themeContext";
import { useContent } from "../../lib/content";
import LegalLinks from "../../components/LegalLinks";
import ContentMarkdown from "../../components/ContentMarkdown";
import { AppMark, Btn, Icon, IconBtn } from "../../components/kit";

/** The "DRAFT, pending legal review" box. Its text is the LEGAL_DRAFT_BANNER content item. */
export function LegalDraftBanner() {
  const banner = useContent("LEGAL_DRAFT_BANNER");
  if (!banner) return null;
  return (
    <div role="note" className="legal-draft">
      <Icon name="status.attention" size={18} />
      <ContentMarkdown variant="inline">{banner.body}</ContentMarkdown>
    </div>
  );
}

// Shared shell for /legal/* (NEW-FEAT §1.1, Phase 4b). Public: rendered
// outside ProtectedRoute, so it must work with or without a signed-in user.
//
// The body is admin-authored Markdown (ContentMarkdown). The table of
// contents is built from the rendered <h2 id> headings; `bodyKey` (the
// version shown) re-reads them when the text changes. Heading ids are
// stable anchors other pages link to (e.g. /legal/privacy#personal-vault).
export default function LegalLayout({ title, meta, notice, headerActions, bodyKey, children }) {
  const { user } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const articleRef = useRef(null);
  const [toc, setToc] = useState([]);

  useEffect(() => {
    if (!title) return undefined;
    document.title = `${title} · OrkaVault`;
    return () => {
      document.title = "OrkaVault";
    };
  }, [title]);

  useEffect(() => {
    const headings = articleRef.current?.querySelectorAll(".legal-body h2[id]") ?? [];
    setToc(Array.from(headings, (h) => ({ id: h.id, title: h.textContent })));
  }, [bodyKey]);

  // React Router doesn't scroll to #fragments itself. Re-run once the body
  // has rendered, since the text arrives after the first paint.
  useEffect(() => {
    const id = decodeURIComponent(location.hash.slice(1));
    if (id) document.getElementById(id)?.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [location.pathname, location.hash, bodyKey]);

  // React Router keeps a history index in history.state; idx 0 means this
  // page was opened directly (new tab, typed URL), so there's no "back".
  const goBack = () => {
    if ((window.history.state?.idx ?? 0) > 0) navigate(-1);
    else navigate(user ? "/home" : "/login");
  };

  return (
    <div className="legal-page ov-canvas">
      <header className="no-print ov-legal-top">
        <Btn kind="text" size="sm" icon="ui.left" onClick={goBack}>
          Back
        </Btn>
        <span className="ov-legal-brand">
          <AppMark size="md" label="" />
          OrkaVault · Policies
        </span>
        <span className="ov-legal-tools">
          {headerActions}
          <IconBtn icon="ui.print" label="Print" onClick={() => window.print()} />
          <IconBtn
            icon={theme === "dark" ? "ui.sun" : "ui.moon"}
            label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            onClick={toggleTheme}
          />
        </span>
      </header>

      <main className={`consent-safe ov-legal-main ${toc.length ? "ov-doc-grid" : ""}`}>
        <article ref={articleRef} className="ok-card legal-prose ov-doc-article">
          {title && <h1>{title}</h1>}
          {meta && <p className="legal-meta">{meta}</p>}
          {notice}
          {children}

          <footer className="no-print ov-legal-foot">
            <LegalLinks />
          </footer>
        </article>

        {toc.length > 0 && (
          <nav aria-label="On this page" className="no-print ov-doc-toc">
            <p className="ok-kicker">On this page</p>
            <ol>
              {toc.map((s) => (
                <li key={s.id}>
                  <Link to={{ hash: s.id }} replace>
                    {s.title}
                  </Link>
                </li>
              ))}
            </ol>
          </nav>
        )}
      </main>
    </div>
  );
}
