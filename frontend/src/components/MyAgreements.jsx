import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../lib/api";
import { formatDateTime, formatVersion, useContentState } from "../lib/content";
import { CONTENT_REGISTRY, legalPath } from "../lib/contentRegistry";
import { Btn, Empty, ErrorState, Head, Skeleton, Table, Tag } from "./kit";

// Profile → "My agreements" (Phase 4b, restyled Phase 11): every policy
// version this user accepted, newest first per policy, each linking to that
// exact text. From GET /content/me/acceptances (the caller's own rows only).
// One card per policy.

const VIA_LABEL = { registration: "At registration", gate: "After an update" };
const ORDER = ["TERMS", "PRIVACY", "NOTICE", "COOKIES"];

export default function MyAgreements() {
  const { items } = useContentState();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(false);

  const load = () => {
    setError(false);
    api
      .get("/content/me/acceptances")
      .then(({ data }) => setRows(data))
      .catch(() => setError(true));
  };
  useEffect(load, []);

  if (error) return <ErrorState text="Couldn't load your agreements." onRetry={load} />;
  if (!rows)
    return (
      <section className="ok-card">
        <Skeleton kind="row" n={3} />
      </section>
    );

  const groups = ORDER.map((key) => ({ key, rows: rows.filter((r) => r.key === key) })).filter((g) => g.rows.length);
  if (!groups.length)
    return (
      <section className="ok-card">
        <Empty icon="object.policy" text="No recorded agreements yet." />
      </section>
    );

  return groups.map(({ key, rows: list }) => {
    const current = items[key];
    const page = CONTENT_REGISTRY[key]?.page;
    const path = legalPath(key);
    const tableRows = list.map((r, i) => ({ ...r, _i: i, _id: `${r.version}-${r.acceptedAt}` }));
    return (
      <section className="ok-card" key={key}>
        <Head icon="object.policy" title={current?.title || list[0].title || key} />
        <Table
          caption={`${current?.title || key}: versions you accepted`}
          rowKey={(r) => r._id}
          rows={tableRows}
          cols={[
            {
              key: "version",
              label: "Version",
              sortable: false,
              render: (r) => (
                <span className="ov-cell-main">
                  {formatVersion(r.version)}{" "}
                  {current?.version === r.version && (
                    <Tag icon="status.done" tone="success">
                      Current
                    </Tag>
                  )}
                </span>
              ),
            },
            {
              key: "acceptedAt",
              label: "Accepted",
              sortable: false,
              render: (r) => (
                <>
                  {formatDateTime(r.acceptedAt)}
                  <span className="ov-cell-sub">{VIA_LABEL[r.via] || r.via}</span>
                </>
              ),
            },
            {
              key: "open",
              label: <span className="ok-sr">Open</span>,
              sortable: false,
              num: true,
              render: (r) => {
                // Inside the app every pending re-acceptance is already done,
                // so a newer current version can only be a minor fix.
                const minorSince = r._i === 0 && current && current.version !== r.version;
                return (
                  <span className="ov-row-actions">
                    {minorSince && path && (
                      <Btn as={Link} to={path} kind="text" size="sm" data-tip="Minor updates since you accepted">
                        View current
                      </Btn>
                    )}
                    {page && (
                      <Btn
                        as={Link}
                        to={`/legal/${page}/versions/${encodeURIComponent(r.version)}`}
                        kind="outlined"
                        size="sm"
                        iconEnd="ui.open"
                      >
                        View
                      </Btn>
                    )}
                  </span>
                );
              },
            },
          ]}
        />
      </section>
    );
  });
}
