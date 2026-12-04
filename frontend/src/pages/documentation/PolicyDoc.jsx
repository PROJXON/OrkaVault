import React, { useEffect } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import LegalDocument from "../../components/legal/LegalDocument";
import DocsArticle from "../../components/documentation/DocsArticle";
import { Btn } from "../../components/kit";

// /docs/policies/:page (Phase 4d; V2 Phase 11): the same published policy as
// the public /legal/:page, inside the app layout. No copy of the text:
// LegalDocument loads it from the content API. Links inside the Markdown
// point at /legal/... and open the public page, which is intended.
export default function PolicyDoc() {
  const { page } = useParams();

  return (
    <LegalDocument page={page}>
      {({ found, title, meta, notice, actions, bodyKey, body }) =>
        !found ? <Navigate to="/docs/policies" replace /> : (
          <PolicyFrame page={page} title={title} meta={meta} notice={notice} actions={actions} bodyKey={bodyKey}>
            {body}
          </PolicyFrame>
        )
      }
    </LegalDocument>
  );
}

function PolicyFrame({ page, title, meta, notice, actions, bodyKey, children }) {
  useEffect(() => {
    if (!title) return undefined;
    document.title = `${title} · OrkaVault`;
    return () => {
      document.title = "OrkaVault";
    };
  }, [title]);

  const tools = (
    <>
      {actions}
      <Btn as={Link} to={`/legal/${page}`} kind="outlined" size="sm" icon="ui.open" data-tip="Open the public, printable page">
        Public page
      </Btn>
    </>
  );

  return (
    <DocsArticle bodyKey={bodyKey} tools={tools}>
      {title && <h1>{title}</h1>}
      {meta && <p className="legal-meta">{meta}</p>}
      {notice}
      {children}
    </DocsArticle>
  );
}
