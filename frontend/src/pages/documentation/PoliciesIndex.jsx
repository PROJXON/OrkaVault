import React from "react";
import { useNavigate } from "react-router-dom";
import { formatVersion, useContent } from "../../lib/content";
import { Head, Row, RowList } from "../../components/kit";
import { DOC_POLICIES } from "./docsNav";

// /docs/policies (Phase 4d; V2 rows Phase 11): the four policies with their
// current version. One card; a row opens the policy.
function PolicyRow({ page, contentKey, label }) {
  const navigate = useNavigate();
  const item = useContent(contentKey);
  return (
    <Row
      icon="object.policy"
      title={item?.title || label}
      meta={<span>{item?.version ? `Version ${formatVersion(item.version)}` : "Not loaded"}</span>}
      onSelect={() => navigate(`/docs/policies/${page}`)}
    />
  );
}

export default function PoliciesIndex() {
  return (
    <div className="page ov-mpage">
      <div className="page-inner">
        <section className="ok-card">
          <Head icon="object.policy" tone="brand" title="Policies" />
          <RowList label="Policies">
            {DOC_POLICIES.map((p) => (
              <PolicyRow key={p.page} page={p.page} contentKey={p.key} label={p.label} />
            ))}
          </RowList>
        </section>
      </div>
    </div>
  );
}
