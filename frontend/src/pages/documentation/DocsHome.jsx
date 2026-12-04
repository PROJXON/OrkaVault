import React from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../lib/authContext";
import { Tag, Tile } from "../../components/kit";
import { DOC_POLICIES } from "./docsNav";

// /docs (Phase 4d; V2 tiles Phase 11): entry point for the Documentation
// section. No page header: the path pill names the page.
export default function DocsHome() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === "ADMIN";

  return (
    <div className="page ov-mpage">
      <div className="page-inner">
        <div className="ok-tiles ov-doc-tiles">
          {/* UX only: GET /api/docs/rest-api is the real ADMIN gate. */}
          {isAdmin && (
            <Tile
              icon="ui.script"
              title="REST API"
              meta={<span className="ov-tile-meta">Read-only audit log API · <Tag icon="ui.admin">Admins</Tag></span>}
              onSelect={() => navigate("/docs/api")}
            />
          )}
          <Tile
            icon="object.policy"
            title="Policies"
            meta={<span className="ov-tile-meta">{DOC_POLICIES.map((p) => p.label).join(" · ")}</span>}
            onSelect={() => navigate("/docs/policies")}
          />
          <Tile
            icon="ui.help"
            tone="neutral"
            title="FAQs"
            className="ov-tile-off"
            meta={<Tag>Coming soon</Tag>}
          />
        </div>
      </div>
    </div>
  );
}
