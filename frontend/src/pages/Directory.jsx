import React, { useState, useEffect, useMemo } from "react";
import api from "../lib/api";
import { format } from "date-fns";
import { useAuth } from "../lib/authContext";
import { orkaAuthLinks } from "../lib/orkaAuthLinks";
import {
  Avatar,
  Btn,
  ChipIcon,
  Confirm,
  Empty,
  ErrorState,
  Facts,
  Field,
  FilterBar,
  Head,
  IconBtn,
  Popout,
  SearchBox,
  Skeleton,
  StatTile,
  StatTiles,
  Table,
  Tag,
  useConfirm,
  usePop,
} from "../components/kit";

/*
 * Directory (Phase 10, ADMIN). Page app: filter bar (search · role), the org
 * numbers + entry-health distribution, then the people table. A row opens the
 * dossier pop-out (was a slide-over): facts, devices, grants with edit-type
 * and revoke, and Deactivate (Confirm, then GAP-or-revoke). Same API calls as
 * before; alert() became pop badges.
 */

const ACCESS_TYPE_LABELS = {
  VIEW_90S: "Single view (90 s)",
  TEMP_24H: "Temporary (24 h)",
  ONGOING: "Ongoing",
};
const ACCESS_TYPE_TONE = { VIEW_90S: "insight", TEMP_24H: "warning", ONGOING: "success" };
const ROLE_LABEL = { ADMIN: "Admin", MANAGER: "Manager", USER: "User" };
const ROLE_TONE = { USER: "neutral", MANAGER: "brand", ADMIN: "warning" };

function HealthDistribution({ dist }) {
  const strong = dist?.STRONG || 0;
  const medium = dist?.MEDIUM || 0;
  const weak = dist?.WEAK || 0;
  const total = strong + medium + weak;
  const w = (n) => `${total ? (n / total) * 100 : 0}%`;
  return (
    <div>
      <div className="ov-distbar" role="img" aria-label={`${strong} strong, ${medium} medium, ${weak} weak`}>
        <span className="good" style={{ width: w(strong) }} />
        <span className="warn" style={{ width: w(medium) }} />
        <span className="bad" style={{ width: w(weak) }} />
      </div>
      <div className="ov-distkey">
        <span>
          <b>{strong}</b> strong
        </span>
        <span>
          <b>{medium}</b> medium
        </span>
        <span>
          <b>{weak}</b> weak
        </span>
      </div>
    </div>
  );
}

export default function Directory() {
  const [data, setData] = useState({ metrics: {}, users: [] });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedUser, setSelectedUser] = useState(null);
  const [filterRole, setFilterRole] = useState("All");

  const [revokeModal, setRevokeModal] = useState(null); // { grantId, accountName }
  const [revokeLoading, setRevokeLoading] = useState(false);

  const [editingGrant, setEditingGrant] = useState(null);
  const [editType, setEditType] = useState("ONGOING");
  const [editLoading, setEditLoading] = useState(false);

  // Deactivate step 2 (GAP or revoke now): { id, name }
  const [gapStep, setGapStep] = useState(null);
  const confirm = useConfirm();
  const pop = usePop();
  const { orkaAuth, portalUrl } = useAuth();
  const orkaLinks = orkaAuth ? orkaAuthLinks(portalUrl) : null;

  useEffect(() => {
    fetchDirectory();
  }, []);

  useEffect(() => {
    if (data.users.length > 0) {
      const params = new URLSearchParams(window.location.search);
      const userId = params.get("user");
      if (userId) {
        const found = data.users.find((u) => u.id === userId);
        if (found) {
          setSelectedUser(found);
          window.history.replaceState({}, document.title, window.location.pathname);
        }
      }
    }
  }, [data.users]);

  const fetchDirectory = async () => {
    setLoadError(false);
    try {
      const response = await api.get("/directory");
      setData(response.data);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  // Deactivate flow: Confirm, then GAP (extend 6 months) or revoke now.
  const finishDeactivate = (gap) => {
    const step = gapStep;
    setGapStep(null);
    if (!step) return;
    if (gap) {
      api
        .patch(`/users/${step.id}/gap-extend`)
        .then(() => {
          pop("Access extended by 6 months");
          fetchDirectory();
        })
        .catch(() => pop("Couldn't extend access", { kind: "failed" }));
    } else {
      api
        .delete(`/users/${step.id}`)
        .then(() => {
          pop("Access revoked");
          setSelectedUser(null);
          fetchDirectory();
        })
        .catch(() => pop("Couldn't revoke access", { kind: "failed" }));
    }
  };

  const confirmRevoke = async () => {
    if (!revokeModal) return;
    setRevokeLoading(true);
    try {
      await api.delete(`/grants/${revokeModal.grantId}`);
      const grantId = revokeModal.grantId;
      setSelectedUser((prev) => ({ ...prev, resources: prev.resources.filter((r) => r.id !== grantId) }));
      setData((prev) => ({
        ...prev,
        users: prev.users.map((u) => (u.id === selectedUser.id ? { ...u, resources: u.resources.filter((r) => r.id !== grantId) } : u)),
      }));
      setRevokeModal(null);
      pop("Access revoked");
    } catch {
      pop("Couldn't revoke access", { kind: "failed" });
    } finally {
      setRevokeLoading(false);
    }
  };

  const saveEditGrant = async (grantId) => {
    setEditLoading(true);
    try {
      await api.patch(`/grants/${grantId}`, { accessType: editType });
      const updateResources = (resources) => resources.map((r) => (r.id === grantId ? { ...r, accessType: editType } : r));
      setSelectedUser((prev) => ({ ...prev, resources: updateResources(prev.resources) }));
      setData((prev) => ({
        ...prev,
        users: prev.users.map((u) => (u.id === selectedUser.id ? { ...u, resources: updateResources(u.resources) } : u)),
      }));
      setEditingGrant(null);
      pop("Access type saved");
    } catch {
      pop("Couldn't save", { kind: "failed" });
    } finally {
      setEditLoading(false);
    }
  };

  const filteredUsers = useMemo(
    () =>
      data.users.filter((u) => {
        const q = search.toLowerCase();
        const matchesSearch = u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
        const matchesRole = filterRole === "All" || u.role === filterRole;
        return matchesSearch && matchesRole;
      }),
    [data.users, search, filterRole],
  );

  const m = data.metrics || {};
  const reqTotal = (m.globalRequestsCount || 0) + (m.domesticRequestsCount || 0);
  const countRole = (r) => data.users.filter((u) => u.role === r).length;

  const cols = [
    {
      key: "name",
      label: "Person",
      render: (u) => (
        <span className="ok-row-flex">
          <Avatar name={u.name} size="sm" />
          <span className="ov-mini-txt">
            <span className="ov-cell-main">{u.name}</span>
            <span className="ov-cell-sub ok-ell">{u.email}</span>
          </span>
        </span>
      ),
    },
    { key: "role", label: "Role", render: (u) => <Tag tone={ROLE_TONE[u.role]}>{ROLE_LABEL[u.role] || u.role}</Tag> },
    { key: "department", label: "Department", render: (u) => u.department || <span className="ov-sub">Unassigned</span> },
    {
      key: "internationalAccess",
      label: "Access",
      sortValue: (u) => (u.internationalAccess ? 1 : 0),
      render: (u) =>
        u.internationalAccess ? (
          <Tag icon="ui.compass" tone="warning">
            Global
          </Tag>
        ) : (
          <span className="ov-sub">Domestic</span>
        ),
    },
    { key: "grants", label: "Grants", num: true, sortValue: (u) => u.resources?.length || 0, render: (u) => u.resources?.length || 0 },
    {
      key: "lastActive",
      label: "Last active",
      sortValue: (u) => (u.lastActive ? new Date(u.lastActive).getTime() : null),
      render: (u) => (u.lastActive ? format(new Date(u.lastActive), "MMM d, yyyy") : <span className="ov-sub">–</span>),
    },
    ...(orkaLinks
      ? [
          {
            key: "orkaauth",
            label: <span className="ok-sr">OrkaAuth</span>,
            sortable: false,
            num: true,
            render: (u) => (
              <a
                href={orkaLinks.user(u.id)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Change ${u.name} in OrkaAuth`}
                onClick={(e) => e.stopPropagation()}
              >
                Change in OrkaAuth
              </a>
            ),
          },
        ]
      : []),
  ];

  const su = selectedUser;

  return (
    <div className="page ov-mpage">
      <div className="page-inner">
        <FilterBar
          pills={<SearchBox placeholder="Search people" value={search} onChange={setSearch} />}
          seg={{
            label: "Role",
            value: filterRole,
            onChange: setFilterRole,
            items: [
              { value: "All", label: "All" },
              { value: "ADMIN", label: `Admin ${countRole("ADMIN")}` },
              { value: "MANAGER", label: `Manager ${countRole("MANAGER")}` },
              { value: "USER", label: `User ${countRole("USER")}` },
            ],
          }}
        />

        {loading ? (
          <>
            <Skeleton kind="stat" n={3} />
            <section className="ok-card">
              <Skeleton kind="row" n={6} />
            </section>
          </>
        ) : loadError ? (
          <section className="ok-card">
            <ErrorState text="Couldn't load the directory." onRetry={fetchDirectory} />
          </section>
        ) : (
          <>
            <div className="ok-grid2">
              <StatTiles>
                <StatTile label="Personnel" icon="object.people" value={String(m.totalPersonnel ?? data.users.length)} />
                <StatTile
                  label="Global requests"
                  icon="ui.compass"
                  value={reqTotal ? `${Math.round(((m.globalRequestsCount || 0) / reqTotal) * 100)}%` : "–"}
                />
                <StatTile label="Audit events (7 days)" icon="ui.history" value={String(m.sevenDayAuditCount ?? 0)} />
              </StatTiles>
              <section className="ok-card">
                <Head icon="progress.shield" tone="success" title="Entry health" tools={<span className="ok-num">{m.avgHealthScore ?? 0}</span>} />
                <HealthDistribution dist={m.healthDistribution} />
              </section>
            </div>

            {orkaAuth && (
              <p className="ov-muted-note">
                Roles, clearance, international access, end dates and deactivation are changed in OrkaAuth. Use Change in
                OrkaAuth on a person to open their page there.
              </p>
            )}
            <section className="ok-card">
              <Head icon="object.people" tone="people" title="People" tools={<span className="ov-sub ok-num">{filteredUsers.length}</span>} />
              <Table
                caption="Personnel directory"
                cols={cols}
                rows={filteredUsers}
                n={25}
                onRowClick={setSelectedUser}
                empty={
                  <Empty
                    icon="ui.filter"
                    text="No people match these filters."
                    action={{
                      label: "Clear filters",
                      icon: "ui.close",
                      onClick: () => {
                        setSearch("");
                        setFilterRole("All");
                      },
                    }}
                  />
                }
              />
            </section>
          </>
        )}
      </div>

      {/* Dossier */}
      <Popout
        open={!!su && !gapStep}
        onClose={() => {
          setSelectedUser(null);
          setEditingGrant(null);
        }}
        wide
        icon="object.id-card"
        tone="people"
        title={su?.name || ""}
        hint={su?.email}
        footer={
          <footer>
            <span className="foot-x">
              {orkaAuth ? (
                orkaLinks && (
                  <Btn as="a" kind="tonal" icon="ui.admin" href={orkaLinks.user(su?.id ?? "")} target="_blank" rel="noopener noreferrer">
                    Change in OrkaAuth
                  </Btn>
                )
              ) : (
                <Btn
                  kind="danger"
                  icon="ui.lock"
                  onClick={async () => {
                    const u = su;
                    if (
                      await confirm({
                        verb: "Deactivate",
                        object: u.name,
                        icon: "ui.lock",
                        text: "Next you choose: move them to GAP, or revoke their access now.",
                      })
                    ) {
                      setGapStep({ id: u.id, name: u.name });
                    }
                  }}
                >
                  Deactivate
                </Btn>
              )}
            </span>
            <Btn
              kind="filled"
              icon="status.check"
              onClick={() => {
                setSelectedUser(null);
                setEditingGrant(null);
              }}
            >
              Done
            </Btn>
          </footer>
        }
      >
        {su && (
          <div className="ov-form-stack">
            <Facts
              rows={[
                {
                  icon: "ui.admin",
                  label: "Role",
                  value: (
                    <>
                      {ROLE_LABEL[su.role] || su.role} · {su.department || "Unassigned"}
                    </>
                  ),
                },
                {
                  icon: "ui.calendar",
                  label: "Member since",
                  value: su.createdAt ? format(new Date(su.createdAt), "MMMM yyyy") : "–",
                },
                {
                  icon: "ui.activity",
                  label: "Last active",
                  value: su.lastActive ? format(new Date(su.lastActive), "MMM d, yyyy, h:mm a") : "No recent activity",
                },
                {
                  icon: "ui.compass",
                  label: "Access",
                  value: su.internationalAccess ? (
                    <Tag icon="ui.compass" tone="warning">
                      Global: outside domestic IP ranges
                    </Tag>
                  ) : (
                    "Domestic only"
                  ),
                },
              ]}
            />

            <div>
              <Head icon="ui.phone-screen" tone="neutral" title="Known devices" tools={<span className="ov-sub ok-num">{su.devices?.length || 0}</span>} />
              {su.devices?.length > 0 ? (
                su.devices.map((dev, idx) => (
                  <div key={idx} className="ok-mini">
                    <ChipIcon icon="ui.phone-screen" tone="neutral" />
                    <span className="ok-ell">{dev}</span>
                  </div>
                ))
              ) : (
                <p className="ov-sub">No devices registered.</p>
              )}
            </div>

            <div>
              <Head icon="ui.key" tone="brand" title="Entries they can open" tools={<span className="ov-sub ok-num">{su.resources?.length || 0}</span>} />
              {su.resources?.length > 0 ? (
                su.resources.map((res) =>
                  editingGrant === res.id ? (
                    <div key={res.id} className="ok-mini">
                      <ChipIcon icon="ui.key" tone="brand" />
                      <span className="ok-grow ok-ell ov-cell-main">{res.name}</span>
                      <span className="end">
                        <Field
                          type="select"
                          aria-label={`Access type for ${res.name}`}
                          value={editType}
                          onChange={(e) => setEditType(e.target.value)}
                          options={[
                            { value: "VIEW_90S", label: "Single view (90 seconds)" },
                            { value: "TEMP_24H", label: "Temporary (24 hours)" },
                            { value: "ONGOING", label: "Ongoing assignment" },
                          ]}
                        />
                        <Btn kind="text" size="sm" onClick={() => setEditingGrant(null)}>
                          Cancel
                        </Btn>
                        <Btn kind="tonal" size="sm" icon="ui.save" loading={editLoading} onClick={() => saveEditGrant(res.id)}>
                          Save
                        </Btn>
                      </span>
                    </div>
                  ) : (
                    <div key={res.id} className="ok-mini">
                      <ChipIcon icon="ui.key" tone="brand" />
                      <span className="ok-grow ok-ell">{res.name}</span>
                      <span className="end">
                        <Tag icon="ui.clock" tone={ACCESS_TYPE_TONE[res.accessType] || "neutral"}>
                          {ACCESS_TYPE_LABELS[res.accessType] || res.accessType}
                        </Tag>
                        <IconBtn
                          icon="ui.edit"
                          size="sm"
                          label={`Edit access type for ${res.name}`}
                          tip="Edit access type"
                          onClick={() => {
                            setEditingGrant(res.id);
                            setEditType(res.accessType);
                          }}
                        />
                        <IconBtn
                          icon="ui.trash"
                          size="sm"
                          label={`Revoke access to ${res.name}`}
                          tip="Revoke access"
                          onClick={() => setRevokeModal({ grantId: res.id, accountName: res.name })}
                        />
                      </span>
                    </div>
                  ),
                )
              ) : (
                <p className="ov-sub">No active grants.</p>
              )}
            </div>
          </div>
        )}
      </Popout>

      <Confirm
        open={!!revokeModal}
        verb="Revoke access to"
        action="Revoke access"
        object={revokeModal?.accountName}
        text={`${su?.name || "This user"} loses access to it at once.`}
        keepLabel="Keep access"
        busy={revokeLoading}
        onCancel={() => setRevokeModal(null)}
        onConfirm={confirmRevoke}
      />

      {/* Deactivate: step 2, GAP or revoke now */}
      <Popout
        open={!!gapStep}
        onClose={() => setGapStep(null)}
        icon="ui.history"
        tone="warning"
        title={`Is ${gapStep?.name || "this user"} moving to GAP?`}
        hint="GAP keeps their access for 6 more months. Otherwise access is revoked now."
        footer={
          <footer>
            <Btn kind="text" onClick={() => setGapStep(null)}>
              Cancel
            </Btn>
            <Btn kind="outlined" icon="ui.clock" onClick={() => finishDeactivate(true)}>
              Yes: extend 6 months
            </Btn>
            <Btn kind="danger" icon="ui.lock" onClick={() => finishDeactivate(false)}>
              No: revoke now
            </Btn>
          </footer>
        }
      >
        <p style={{ fontSize: "var(--fs-sm)" }}>Choose what happens to their access.</p>
      </Popout>
    </div>
  );
}
