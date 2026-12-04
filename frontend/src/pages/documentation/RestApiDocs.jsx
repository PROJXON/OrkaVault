import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import api, { API_BASE_URL } from "../../lib/api";
import { useAuth } from "../../lib/authContext";
import ContentMarkdown from "../../components/ContentMarkdown";
import DocsArticle from "../../components/documentation/DocsArticle";
import { Btn, Empty, ErrorState, Field, Icon, SearchBox, Skeleton, Tag, usePop } from "../../components/kit";

// /docs/api (Phase 4d; V2 Phase 11). ADMIN only. The role check below is UX;
// the real gate is GET /api/docs/rest-api, which is also where the text
// lives, so none of it is in the public JS bundle. The audit action catalog
// is served from backend config/auditActions.ts, so it always matches the code.

const ENDPOINT = `${API_BASE_URL}/external/v1/audit`;
const CATALOG_ID = "audit-action-catalog";

function CopyButton({ text }) {
  const pop = usePop();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      pop("Copied");
    } catch {
      pop("Couldn't copy", { kind: "failed" });
    }
  };
  return (
    <Btn kind="outlined" size="sm" icon="ui.copy" onClick={copy}>
      Copy
    </Btn>
  );
}

function ActionCatalog({ groups }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");

  const rows = useMemo(
    () => groups.flatMap((g) => g.actions.map((a) => ({ ...a, category: g.category }))),
    [groups],
  );
  const q = query.trim().toLowerCase();
  const shown = rows.filter(
    (r) =>
      (!category || r.category === category) &&
      (!q ||
        r.action.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        Object.keys(r.metadata).some((k) => k.toLowerCase().includes(q))),
  );

  return (
    <section aria-labelledby={CATALOG_ID}>
      <h2 id={CATALOG_ID}>Audit action catalog</h2>
      <p>
        Every value of <code>action</code>, generated from the server's code. Metadata lists field names and what
        they hold; no field ever contains a secret.
      </p>
      <div className="ov-catalog-filters">
        <SearchBox placeholder="Search actions, descriptions or fields" value={query} onChange={setQuery} />
        <Field
          type="select"
          aria-label="Category"
          value={category}
          placeholder="All categories"
          options={groups.map((g) => g.category)}
          onChange={(e) => setCategory(e.target.value)}
        />
      </div>
      <p className="legal-meta" aria-live="polite">
        {shown.length} of {rows.length} actions
      </p>
      <div className="legal-table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Action</th>
              <th scope="col">Category</th>
              <th scope="col">Description</th>
              <th scope="col">Metadata fields</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.action}>
                <td>
                  <code>{r.action}</code>
                </td>
                <td className="ov-nowrap">{r.category}</td>
                <td>{r.description}</td>
                <td>
                  {Object.keys(r.metadata).length === 0 ? (
                    <span className="ov-sub">–</span>
                  ) : (
                    <div className="ov-meta-list">
                      {Object.entries(r.metadata).map(([k, v]) => (
                        <div key={k}>
                          <code>{k}</code>
                          {v && <span className="ov-sub ov-inline">: {v}</span>}
                        </div>
                      ))}
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={4}>
                  <Empty icon="ui.filter" text="No actions match." />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function RestApiDocs() {
  const { user } = useAuth();
  // UX only (also covers an admin previewing another role); the server
  // answers 403 to anyone who isn't really an ADMIN.
  const isAdmin = user?.role === "ADMIN";
  const [state, setState] = useState({ status: isAdmin ? "loading" : "forbidden" });

  useEffect(() => {
    if (!isAdmin) {
      setState({ status: "forbidden" });
      return undefined;
    }
    setState({ status: "loading" });
    let cancelled = false;
    api
      .get("/docs/rest-api")
      .then(({ data }) => !cancelled && setState({ status: "ready", data }))
      .catch((e) => {
        if (cancelled) return;
        setState({
          status: e.response?.status === 403 ? "forbidden" : "error",
          error: e.response?.data?.error,
        });
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  useEffect(() => {
    document.title = "REST API · OrkaVault";
    return () => {
      document.title = "OrkaVault";
    };
  }, []);

  const markdown = useMemo(
    () => (state.data ? state.data.markdown.replaceAll("{{AUDIT_BASE_URL}}", ENDPOINT) : ""),
    [state.data],
  );

  if (state.status !== "ready") {
    return (
      <div className="page ov-mpage">
        <div className="page-inner">
          {state.status === "loading" && (
            <section className="ok-card">
              <Skeleton kind="row" n={4} />
            </section>
          )}
          {state.status === "forbidden" && (
            <section className="ok-card">
              <Empty icon="ui.lock" text="Admins only. The REST API documentation is for OrkaVault administrators." />
            </section>
          )}
          {state.status === "error" && (
            <ErrorState text={state.error || "The documentation couldn't be loaded."} />
          )}
        </div>
      </div>
    );
  }

  const { data } = state;

  const tools = (
    <>
      <Tag icon="ui.lock">Read-only</Tag>
      <Tag tone="brand">{data.apiVersion}</Tag>
      <Btn as={Link} to="/legal/terms#api" kind="text" size="sm" icon="object.policy">
        Terms: API keys
      </Btn>
      <Btn as={Link} to="/settings?tab=integrations" kind="filled" size="sm" icon="ui.key">
        Generate a key
      </Btn>
    </>
  );

  const before = (
    <>
      {!data.externalApiEnabled && (
        <div role="status" className="ov-note tone-warning">
          <p className="ov-note-h">
            <Icon name="status.attention" size={16} />
            The external API is currently disabled on this server.
          </p>
          <span>Every request returns 404 until it is switched on.</span>
        </div>
      )}
      <section className="ok-card ov-baseurl">
        <span className="ok-kicker">Base URL</span>
        <code className="ov-baseurl-v">{ENDPOINT}</code>
        <CopyButton text={ENDPOINT} />
      </section>
    </>
  );

  return (
    <DocsArticle
      bodyKey={`rest-api@${data.apiVersion}`}
      tools={tools}
      before={before}
      aside={
        <li>
          <Link to={{ hash: CATALOG_ID }} replace>
            Audit action catalog
          </Link>
        </li>
      }
    >
      <ContentMarkdown>{markdown}</ContentMarkdown>
      <ActionCatalog groups={data.actions} />
    </DocsArticle>
  );
}
