import React, { useState, useEffect } from "react";
import api from "../lib/api";
import { refreshNavBadges } from "../lib/navBadges";
import { format } from "date-fns";
import { useAuth } from "../lib/authContext";
import { orkaAuthLinks } from "../lib/orkaAuthLinks";
import { CLEARANCE_TIERS } from "../lib/clearance";
import {
  Avatar,
  Btn,
  Check,
  Confirm,
  Empty,
  ErrorState,
  Field,
  FilterBar,
  Head,
  Icon,
  IconBtn,
  Popout,
  SearchBox,
  Skeleton,
  Table,
  TabPanel,
  Tabs,
  Tag,
  Toggle,
  useConfirm,
  usePop,
} from "../components/kit";

/*
 * Users & roles (Phase 10). Page app: filter bar (search · department ·
 * Active/Deactivated · bulk select), then registrations waiting for approval
 * (when any), then the users table. Editing moved from inline selects to one
 * wide pop-out with tabs; the save still makes the same three calls in the
 * same order (role → end date → profile). Deactivate and bulk delete go
 * through Confirm and name the user(s); bulk delete keeps the typed
 * "approve". The server enforces every rule (no self role change, ADMIN
 * only); the hidden buttons here are UX.
 *
 * OrkaAuth on (Phase 11c): role (User / Manager), clearance and
 * international access are saved through OrkaAuth by the backend; admin
 * roles and departments are read-only here; deactivate, bulk delete and
 * restore give way to a portal note. Sign-up and access requests are
 * decided in the OrkaAuth console (Phase 11f): a helper line links there.
 * The backend's refusal text is shown as is.
 */

const ROLE_LABEL = { USER: "User", MANAGER: "Manager", ADMIN: "Admin" };
const ROLE_TONE = { USER: "neutral", MANAGER: "brand", ADMIN: "warning" };

export default function Users() {
  const [users, setUsers] = useState([]);
  const [collections, setCollections] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [error, setError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("");
  const [editingUser, setEditingUser] = useState(null);
  const [editTab, setEditTab] = useState("profile");
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState("");
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [bulkConfirmText, setBulkConfirmText] = useState("");
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [showBulkSelect, setShowBulkSelect] = useState(false);
  const [activeTab, setActiveTab] = useState("active"); // "active" | "deactivated"
  const { user: currentUser, orkaAuth, portalUrl } = useAuth();
  const orkaLinks = orkaAuthLinks(portalUrl);
  const confirm = useConfirm();
  const pop = usePop();

  const fail = (msg) => {
    setError(msg);
    pop(msg, { kind: "failed" });
  };

  const fetchUsersAndCollections = async () => {
    setLoadError(false);
    try {
      const [usersRes, collectionsRes, departmentsRes] = await Promise.all([
        api.get("/users"),
        api.get("/collections"),
        api.get("/departments"),
      ]);
      setUsers(usersRes.data);
      setCollections(collectionsRes.data);
      setDepartments(departmentsRes.data);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsersAndCollections();
  }, []);

  const handleApprove = async (u) => {
    setError("");
    try {
      await api.patch(`/users/${u.id}/approve`);
      await fetchUsersAndCollections();
      refreshNavBadges();
      pop(`${u.name} approved`);
    } catch {
      fail("Failed to approve user");
    }
  };

  const handleDecline = async (u) => {
    setError("");
    try {
      await api.patch(`/users/${u.id}/decline`);
      await fetchUsersAndCollections();
      refreshNavBadges();
      pop(`${u.name} declined`);
    } catch {
      fail("Failed to decline user");
    }
  };

  const handleDeactivate = async (u) => {
    if (
      !(await confirm({
        verb: "Deactivate",
        object: u.name || u.email || "this user",
        icon: "ui.lock",
        text: "They lose access at once and all their grants are revoked.",
      }))
    )
      return;
    setError("");
    try {
      await api.delete(`/users/${u.id}`);
      await fetchUsersAndCollections();
      refreshNavBadges();
      pop(`${u.name} deactivated`);
    } catch (e) {
      fail(e.response?.data?.error || "Failed to deactivate user");
    }
  };

  const handleRestore = async (u) => {
    setError("");
    try {
      await api.patch(`/users/${u.id}/approve`);
      await fetchUsersAndCollections();
      pop(`${u.name} restored`);
    } catch (e) {
      fail(e.response?.data?.error || "Failed to restore user");
    }
  };

  const openEditModal = (u) => {
    setEditError("");
    setEditTab("profile");
    setEditingUser({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      department: u.department || "",
      startDate: u.startDate ? new Date(u.startDate).toISOString().split("T")[0] : "",
      clearanceLevel: u.clearanceLevel || "",
      internationalAccess: !!u.internationalAccess,
      endDate: u.endDate ? new Date(u.endDate).toISOString().split("T")[0] : "",
      managedCollectionIds: u.managedCollections?.map((c) => c.id) || [],
    });
  };

  const handleEditSave = async () => {
    setSaving(true);
    setEditError("");
    try {
      const original = users.find((u) => u.id === editingUser.id);
      if (original.role !== editingUser.role) {
        await api.patch(`/users/${editingUser.id}/role`, { role: editingUser.role });
      }
      await api.patch(`/users/${editingUser.id}/enddate`, {
        endDate: editingUser.endDate || null,
      });
      await api.patch(`/users/${editingUser.id}/profile`, {
        // OrkaAuth: the department is OrkaHR's (the server refuses a change);
        // international access is an OrkaAuth group.
        ...(orkaAuth
          ? { internationalAccess: editingUser.internationalAccess }
          : { department: editingUser.department }),
        startDate: editingUser.startDate || null,
        clearanceLevel: editingUser.clearanceLevel || null,
        managedCollectionIds: editingUser.role === "MANAGER" ? editingUser.managedCollectionIds : [],
      });
      const name = editingUser.name;
      setEditingUser(null);
      await fetchUsersAndCollections();
      pop(`${name} saved`);
    } catch (e) {
      setEditError(e.response?.data?.error || "Failed to update user");
      pop("Couldn't save", { kind: "failed" });
    } finally {
      setSaving(false);
    }
  };

  const filteredUsers = users.filter((u) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch = u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
    const matchesDept = departmentFilter ? u.department === departmentFilter : true;
    const matchesTab = activeTab === "active" ? !u.revoked : u.revoked;
    return matchesSearch && matchesDept && matchesTab;
  });
  const pendingUsers = activeTab === "active" ? filteredUsers.filter((u) => !u.active && !u.revoked) : [];
  const listedUsers = activeTab === "active" ? filteredUsers.filter((u) => u.active || u.revoked) : filteredUsers;

  const selectableUsers = listedUsers.filter((u) => u.id !== currentUser.id);
  const allSelected = selectedIds.size > 0 && selectedIds.size === selectableUsers.length;

  const toggleSelect = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const toggleSelectAll = () =>
    setSelectedIds(allSelected ? new Set() : new Set(selectableUsers.map((u) => u.id)));

  const handleBulkDelete = async () => {
    setBulkDeleting(true);
    try {
      const n = selectedIds.size;
      await api.post("/users/bulk-delete", { userIds: [...selectedIds] });
      setSelectedIds(new Set());
      setBulkConfirmOpen(false);
      setBulkConfirmText("");
      await fetchUsersAndCollections();
      refreshNavBadges();
      pop(`${n} ${n === 1 ? "user" : "users"} deleted`);
    } catch (e) {
      setBulkConfirmOpen(false);
      fail(e.response?.data?.error || "Failed to delete selected users");
    } finally {
      setBulkDeleting(false);
    }
  };

  const switchTab = (t) => {
    setActiveTab(t);
    setSelectedIds(new Set());
    if (t === "deactivated") setShowBulkSelect(false);
  };

  const countActive = users.filter((u) => !u.revoked).length;
  const countDeactivated = users.length - countActive;
  const selectedUsers = users.filter((u) => selectedIds.has(u.id));

  const userCell = (u) => (
    <span className="ok-row-flex">
      <Avatar name={u.name} size="sm" />
      <span className="ov-mini-txt">
        <span className="ov-cell-main">{u.name}</span>
        <span className="ov-cell-sub ok-ell">{u.email}</span>
      </span>
    </span>
  );

  const cols = [
    ...(showBulkSelect
      ? [
          {
            key: "pick",
            sortable: false,
            label: (
              <Check
                label={<span className="ok-sr">Select all</span>}
                checked={allSelected}
                onChange={toggleSelectAll}
                disabled={!selectableUsers.length}
              />
            ),
            render: (u) =>
              u.id !== currentUser.id ? (
                <Check
                  label={<span className="ok-sr">Select {u.name}</span>}
                  checked={selectedIds.has(u.id)}
                  onChange={() => toggleSelect(u.id)}
                />
              ) : null,
          },
        ]
      : []),
    { key: "name", label: "User", render: userCell },
    {
      key: "role",
      label: "Role",
      render: (u) => <Tag tone={ROLE_TONE[u.role]}>{ROLE_LABEL[u.role] || u.role}</Tag>,
    },
    { key: "department", label: "Department", render: (u) => u.department || <span className="ov-sub">–</span> },
    {
      key: "createdAt",
      label: "Joined",
      sortValue: (u) => new Date(u.createdAt).getTime(),
      render: (u) => format(new Date(u.createdAt), "MMM d, yyyy"),
    },
    {
      key: "endDate",
      label: "End date",
      sortValue: (u) => (u.endDate ? new Date(u.endDate).getTime() : null),
      render: (u) => (u.endDate ? format(new Date(u.endDate), "MMM d, yyyy") : <span className="ov-sub">–</span>),
    },
    {
      key: "actions",
      label: <span className="ok-sr">Actions</span>,
      sortable: false,
      num: true,
      render: (u) => {
        // OrkaAuth: account status is OrkaAuth's, not restored from here.
        if (u.revoked)
          return orkaAuth ? (
            <span className="ov-sub">Managed in OrkaAuth</span>
          ) : (
            <Btn size="sm" kind="tonal" icon="ui.undo" onClick={() => handleRestore(u)}>
              Restore
            </Btn>
          );
        if (u.id === currentUser.id) return <span className="ov-sub">You</span>;
        return (
          <span className="ov-row-actions">
            <IconBtn icon="ui.edit" size="sm" label={`Edit ${u.name}`} tip="Edit" onClick={() => openEditModal(u)} />
            {!orkaAuth && (
              <IconBtn icon="ui.lock" size="sm" label={`Deactivate ${u.name}`} tip="Deactivate" onClick={() => handleDeactivate(u)} />
            )}
          </span>
        );
      },
    },
  ];

  const pendingCols = [
    { key: "name", label: "User", render: userCell },
    { key: "department", label: "Department", render: (u) => u.department || <span className="ov-sub">–</span> },
    {
      key: "createdAt",
      label: "Registered",
      sortValue: (u) => new Date(u.createdAt).getTime(),
      render: (u) => format(new Date(u.createdAt), "MMM d, yyyy, h:mm a"),
    },
    {
      key: "actions",
      label: <span className="ok-sr">Actions</span>,
      sortable: false,
      num: true,
      render: (u) => (
        <span className="ov-row-actions">
          <IconBtn icon="ui.edit" size="sm" label={`Edit ${u.name}`} tip="Edit" onClick={() => openEditModal(u)} />
          <IconBtn icon="ui.close" size="sm" label={`Decline ${u.name}`} tip="Decline" onClick={() => handleDecline(u)} />
          <Btn kind="filled" size="sm" icon="status.check" onClick={() => handleApprove(u)}>
            Approve
          </Btn>
        </span>
      ),
    },
  ];

  const deptOptions = departments.map((d) => ({ value: d.name, label: d.name }));
  const setEdit = (patch) => setEditingUser((e) => ({ ...e, ...patch }));

  return (
    <div className="page ov-mpage">
      <div className="page-inner">
        <FilterBar
          pills={
            <>
              <SearchBox placeholder="Search name or email" value={searchQuery} onChange={setSearchQuery} />
              <Field
                type="select"
                aria-label="Department"
                placeholder="All departments"
                options={deptOptions}
                value={departmentFilter}
                onChange={(e) => setDepartmentFilter(e.target.value)}
              />
            </>
          }
          seg={{
            label: "Show",
            value: activeTab,
            onChange: switchTab,
            items: [
              { value: "active", label: `Active ${countActive}`, icon: "object.people" },
              { value: "deactivated", label: `Deactivated ${countDeactivated}`, icon: "ui.lock" },
            ],
          }}
          actions={
            activeTab === "active" && !orkaAuth ? (
              <Toggle
                label="Bulk select"
                showLabel
                on={showBulkSelect}
                onChange={(on) => {
                  setShowBulkSelect(on);
                  if (!on) setSelectedIds(new Set());
                }}
              />
            ) : null
          }
        />

        {error && (
          <div className="ov-mpage-error" role="alert">
            <span>{error}</span>
            <IconBtn icon="ui.close" size="sm" label="Dismiss" onClick={() => setError("")} />
          </div>
        )}

        {loading ? (
          <section className="ok-card">
            <Skeleton kind="row" n={6} />
          </section>
        ) : loadError ? (
          <section className="ok-card">
            <ErrorState text="Couldn't load users." onRetry={fetchUsersAndCollections} />
          </section>
        ) : (
          <>
            {orkaAuth && (
              <p className="ov-muted-note">
                Sign-up and access requests are decided in OrkaAuth.
                {orkaLinks && (
                  <>
                    {" "}
                    <a href={orkaLinks.approvals}>Open the OrkaAuth console</a>
                  </>
                )}
              </p>
            )}
            {orkaAuth && (
              <div className="ov-note" style={{ "--tone": "var(--brand)" }}>
                <span className="ov-note-h">
                  <Icon name="ui.info" size={16} />
                  Deactivating someone happens in OrkaAuth
                </span>
                <span>
                  Disable the account in the OrkaAuth portal. That signs them out everywhere and revokes their grants here.
                  {orkaLinks && (
                    <>
                      {" "}
                      <a href={orkaLinks.home}>Open OrkaAuth</a>
                    </>
                  )}
                </span>
              </div>
            )}
            {pendingUsers.length > 0 && (
              <section className="ok-card">
                <Head
                  icon="ui.user-add"
                  tone="warning"
                  title="Waiting for approval"
                  tools={<span className="ok-count-pill">{pendingUsers.length}</span>}
                />
                <Table caption="Registrations waiting for approval" cols={pendingCols} rows={pendingUsers} n={10} />
              </section>
            )}

            <section className="ok-card">
              <Head
                icon={activeTab === "active" ? "object.people" : "ui.lock"}
                tone={activeTab === "active" ? "people" : "neutral"}
                title={activeTab === "active" ? "Users" : "Deactivated"}
                tools={
                  showBulkSelect && selectedIds.size > 0 ? (
                    <>
                      <Btn kind="text" size="sm" onClick={() => setSelectedIds(new Set())}>
                        Clear {selectedIds.size}
                      </Btn>
                      <Btn kind="danger" size="sm" icon="ui.trash" onClick={() => setBulkConfirmOpen(true)}>
                        Delete selected
                      </Btn>
                    </>
                  ) : null
                }
              />
              <Table
                caption={activeTab === "active" ? "Users" : "Deactivated users"}
                cols={cols}
                rows={listedUsers}
                n={25}
                empty={
                  <Empty
                    icon={searchQuery || departmentFilter ? "ui.filter" : "object.people"}
                    text={searchQuery || departmentFilter ? "No users match these filters." : activeTab === "active" ? "No users yet." : "No deactivated users."}
                    action={
                      searchQuery || departmentFilter
                        ? {
                            label: "Clear filters",
                            icon: "ui.close",
                            onClick: () => {
                              setSearchQuery("");
                              setDepartmentFilter("");
                            },
                          }
                        : undefined
                    }
                  />
                }
              />
            </section>
          </>
        )}
      </div>

      <Popout
        open={!!editingUser}
        onClose={() => !saving && setEditingUser(null)}
        dismissable={!saving}
        wide
        icon="ui.profile"
        tone="people"
        title={editingUser?.name || ""}
        hint={editingUser?.email}
        action="Save changes"
        actionLoading={saving}
        onAction={handleEditSave}
        foot={editError ? <span className="ov-inline-error" role="alert">{editError}</span> : null}
      >
        {editingUser && (
          <>
            <Tabs
              idBase="user-edit"
              label="Edit user"
              value={editTab}
              onChange={setEditTab}
              items={[
                { value: "profile", label: "Profile", icon: "object.id-card" },
                { value: "role", label: "Role & clearance", icon: "ui.admin" },
                { value: "collections", label: "Collections", icon: "ui.folder-open" },
                { value: "end", label: "End date", icon: "ui.calendar" },
              ]}
            />
            <TabPanel idBase="user-edit" value={editTab} className="ov-expand">
              {editTab === "profile" && (
                <div className="ov-form-grid">
                  <Field label="Name" icon="field.f-text" value={editingUser.name} readOnly />
                  <Field label="Email" icon="field.f-email" value={editingUser.email} readOnly />
                  {orkaAuth ? (
                    <Field
                      label="Department"
                      icon="object.org"
                      value={editingUser.department || "Not set"}
                      readOnly
                      hint="Comes from OrkaHR through OrkaAuth."
                    />
                  ) : (
                    <Field
                      label="Department"
                      type="select"
                      icon="object.org"
                      placeholder="Not set"
                      options={deptOptions}
                      value={editingUser.department}
                      onChange={(e) => setEdit({ department: e.target.value })}
                    />
                  )}
                  <Field
                    label="Start date"
                    type="date"
                    icon="ui.calendar"
                    value={editingUser.startDate}
                    onChange={(e) => setEdit({ startDate: e.target.value })}
                  />
                </div>
              )}
              {editTab === "role" && (
                <div className="ov-form-grid">
                  {orkaAuth && editingUser.role === "ADMIN" ? (
                    <Field
                      label="Role"
                      icon="ui.admin"
                      value="Admin"
                      readOnly
                      hint="Admin roles are managed in the OrkaAuth portal."
                    />
                  ) : (
                    <Field
                      label="Role"
                      type="select"
                      icon="ui.admin"
                      options={[
                        { value: "USER", label: "User" },
                        { value: "MANAGER", label: "Manager" },
                        ...(orkaAuth ? [] : [{ value: "ADMIN", label: "Admin" }]),
                      ]}
                      value={editingUser.role}
                      onChange={(e) => setEdit({ role: e.target.value })}
                    />
                  )}
                  <Field
                    label="Clearance level"
                    type="select"
                    icon="ui.lock"
                    placeholder="Not set"
                    options={CLEARANCE_TIERS}
                    value={editingUser.clearanceLevel}
                    onChange={(e) => setEdit({ clearanceLevel: e.target.value })}
                  />
                  {orkaAuth && (
                    <Check
                      label="International access"
                      checked={editingUser.internationalAccess}
                      onChange={(on) => setEdit({ internationalAccess: on })}
                    />
                  )}
                </div>
              )}
              {editTab === "collections" &&
                (editingUser.role !== "MANAGER" ? (
                  <Empty icon="ui.folder-open" text="Only Managers manage collections. Set the role to Manager first." />
                ) : collections.length === 0 ? (
                  <Empty icon="ui.folder-open" text="No collections exist yet." />
                ) : (
                  <div className="ov-form-stack">
                    {collections.map((c) => (
                      <Check
                        key={c.id}
                        label={c.name}
                        checked={editingUser.managedCollectionIds.includes(c.id)}
                        onChange={(on) =>
                          setEdit({
                            managedCollectionIds: on
                              ? [...editingUser.managedCollectionIds, c.id]
                              : editingUser.managedCollectionIds.filter((id) => id !== c.id),
                          })
                        }
                      />
                    ))}
                  </div>
                ))}
              {editTab === "end" && (
                <div className="ov-form-grid">
                  <Field
                    label="End date"
                    type="date"
                    icon="ui.calendar"
                    hint="Offboarding: access ends on this day."
                    value={editingUser.endDate}
                    onChange={(e) => setEdit({ endDate: e.target.value })}
                  />
                </div>
              )}
            </TabPanel>
          </>
        )}
      </Popout>

      <Confirm
        open={bulkConfirmOpen}
        verb="Delete"
        object={selectedUsers.length === 1 ? selectedUsers[0].name : `${selectedIds.size} users`}
        text="They're deactivated and all their grants revoked. Type approve to confirm."
        busy={bulkDeleting}
        actionDisabled={bulkConfirmText.trim().toLowerCase() !== "approve"}
        onCancel={() => {
          setBulkConfirmOpen(false);
          setBulkConfirmText("");
        }}
        onConfirm={handleBulkDelete}
      >
        {selectedUsers.length > 1 && (
          <p className="ov-sub" style={{ marginBottom: "var(--space-2)" }}>
            {selectedUsers.map((u) => u.name).join(", ")}
          </p>
        )}
        <Field
          label="Type approve"
          value={bulkConfirmText}
          onChange={(e) => setBulkConfirmText(e.target.value)}
          placeholder="approve"
          autoComplete="off"
        />
      </Confirm>
    </div>
  );
}
