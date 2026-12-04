import React, { useState } from "react";
import { Link } from "react-router-dom";
import { Trash2 } from "lucide-react";
import { useTheme } from "../lib/themeContext";
import { APP_VERSION, DS_VERSION } from "../lib/appInfo";
import {
  Icon, ChipIcon, AppMark, Status, Health, Heart, Avatar, Tag,
  Btn, IconBtn, Field, Check, Toggle, Seg, Chips, FilterBar, SearchBox,
  Row, RowList, Tile, ShowAll, Facts, Table,
  Popout, Confirm, Menu, usePop, useConfirm,
  Loader, Skeleton, Empty, ErrorState,
  Head, Tabs, TabPanel, Progress, BandForm, FormHead, FormFoot, scoreBands,
  Dial, Ring, StatTile, StatTiles, LoopRing, LoopCard, LoopSlot, NextStep,
} from "../components/kit";

/*
 * /dev/kit — the kit gallery (plan Phase 6 §3). Dev builds only: App.jsx
 * registers the route behind import.meta.env.DEV, so production never ships
 * it. Every part in every state; the theme / Accessibility switches at the
 * top drive the real themeContext. The `is-hover` / `is-pressed` /
 * `is-focus` classes are the DS's pinned states for review without a mouse.
 * Sample data only — no API calls.
 */

const Section = ({ id, icon, tone = "brand", title, children }) => (
  <section id={id} className="ok-card" style={{ display: "flex", flexDirection: "column", gap: "var(--space-4)" }}>
    <Head icon={icon} tone={tone} title={title} as="h2" />
    {children}
  </section>
);
const Line = ({ label, children }) => (
  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "var(--space-3)" }}>
    {label && <span className="ok-kicker" style={{ minWidth: 110 }}>{label}</span>}
    {children}
  </div>
);

const SAMPLE_ROWS = [
  { id: 1, name: "AWS root", owner: "Platform", health: 92, uses: 41 },
  { id: 2, name: "Stripe dashboard", owner: "Finance", health: 64, uses: 17 },
  { id: 3, name: "GitHub org owner", owner: "Engineering", health: 38, uses: 88 },
  { id: 4, name: "Google Workspace admin", owner: "IT", health: 81, uses: 5 },
  { id: 5, name: "Figma team", owner: "Design", health: 75, uses: 23 },
  { id: 6, name: "Zendesk", owner: "Support", health: 55, uses: 12 },
];

export default function KitGallery() {
  const { theme, themeSetting, setThemeSetting, a11y, setA11y } = useTheme();
  const pop = usePop();
  const confirm = useConfirm();

  const [seg, setSeg] = useState("list");
  const [chips, setChips] = useState(["login"]);
  const [check, setCheck] = useState(true);
  const [sw, setSw] = useState(false);
  const [fav, setFav] = useState(true);
  const [sel, setSel] = useState(2);
  const [tab, setTab] = useState("details");
  const [search, setSearch] = useState("");
  const [email, setEmail] = useState("");
  const [popOpen, setPopOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: "", url: "", user: "", notes: "" });
  const [lastConfirm, setLastConfirm] = useState("—");

  const setF = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const sections = [
    {
      title: "Basics",
      tone: "brand",
      hint: "What it is",
      needs: [{ label: "Name", filled: !!form.name.trim() }, { label: "URL", filled: !!form.url.trim() }],
      body: (
        <div className="ok-grid2">
          <Field label="Name" icon="field.f-text" need value={form.name} onChange={setF("name")} />
          <Field label="URL" icon="ui.link" need type="url" value={form.url} onChange={setF("url")} />
        </div>
      ),
    },
    {
      title: "Sign-in",
      tone: "work",
      hint: "Who signs in",
      needs: [{ label: "Username", filled: !!form.user.trim() }],
      body: <Field label="Username" icon="object.person" need value={form.user} onChange={setF("user")} />,
    },
    {
      title: "Notes",
      tone: "knowledge",
      filled: !!form.notes.trim(),
      body: <Field label="Notes" icon="field.f-long" type="textarea" value={form.notes} onChange={setF("notes")} />,
    },
  ];
  const score = scoreBands(sections);

  return (
    <div style={{ minHeight: "100vh", background: "var(--bg-canvas)", color: "var(--text-primary)" }}>
      <header
        style={{
          position: "sticky", top: 0, zIndex: 5, display: "flex", flexWrap: "wrap", alignItems: "center", gap: "var(--space-3)",
          padding: "var(--space-3) var(--space-5)", background: "var(--bg-chrome)", borderBottom: "1px solid var(--hairline)",
        }}
      >
        <AppMark size="lg" />
        <div>
          <div className="ok-kicker">Dev only · DS {DS_VERSION} · app {APP_VERSION}</div>
          <h1 className="ok-h2">OrkaVault kit gallery</h1>
        </div>
        <span className="ok-grow" />
        <Seg
          label="Theme"
          items={[
            { value: "light", label: "Light", icon: "ui.sun" },
            { value: "dark", label: "Dark", icon: "ui.moon" },
            { value: "system", label: "System", icon: "ui.present" },
          ]}
          value={themeSetting}
          onChange={setThemeSetting}
        />
        <Toggle label="Accessibility mode" showLabel on={a11y} onChange={setA11y} />
        <Btn as={Link} to="/vault" kind="text" icon="ui.left">Back to app</Btn>
      </header>

      <main style={{ maxWidth: 1180, margin: "0 auto", padding: "var(--space-5)", display: "flex", flexDirection: "column", gap: "var(--space-5)" }}>
        <p className="ok-muted" style={{ fontSize: "var(--fs-sm)" }}>
          Showing <b>{theme}</b>{a11y ? " · Accessibility on" : ""}. Check at 1440 px and 390 px. Keyboard pass: Popout, Confirm, Menu, Tabs, Seg.
        </p>

        {/* ---------- Marks ---------- */}
        <Section id="marks" icon="ui.patterns" title="Marks: icon, chip, app mark, status, health, heart, avatar, tag">
          <Line label="Icon sizes">
            {[12, 14, 16, 18, 20, 24, 32].map((s) => <Icon key={s} name="ui.key" size={s} label={`${s} px`} />)}
            <Icon name={Trash2} size={18} label="Lucide component" />
            <Icon name="ui.does-not-exist" label="Unknown key (circle)" />
          </Line>
          <Line label="Chip icon">
            {["brand", "neutral", "success", "warning", "error", "people", "work", "knowledge", "growth", "insight"].map((t) => (
              <ChipIcon key={t} icon="ui.lock" tone={t} />
            ))}
          </Line>
          <Line label="Chip tiles">
            <ChipIcon icon="ui.key" tone="brand" size="lg" />
            <ChipIcon icon="object.people" tone="people" size="lg" />
            <ChipIcon icon="ui.history" tone="work" size="xl" />
          </Line>
          <Line label="App mark">
            <AppMark size="sm" /><AppMark /><AppMark size="md" /><AppMark size="lg" /><AppMark size="xl" />
            <AppMark app="orkaos" size="lg" /><AppMark app="orca" size="lg" />
          </Line>
          <Line label="Status">
            {["done", "attention", "broken", "progress", "todo"].map((k) => <Status key={k} kind={k} />)}
          </Line>
          <Line label="Status icon-only">
            {["done", "attention", "broken", "progress", "todo"].map((k) => <Status key={k} kind={k} iconOnly />)}
          </Line>
          <Line label="Health">
            <Health value={95} /><Health value={70} /><Health value={30} />
            <Health value={95} variant="bar" /><Health value={70} variant="bar" /><Health value={30} variant="bar" />
          </Line>
          <Line label="Heart">
            <Heart on={fav} onChange={(v) => { setFav(v); pop(v ? "Added to favorites" : "Removed from favorites", v ? {} : { kind: "removed", onUndo: () => setFav(true) }); }} />
            <Heart on={false} /><Heart on disabled />
          </Line>
          <Line label="Avatar">
            <Avatar name="Ada Lovelace" size="sm" /><Avatar name="Grace Hopper" /><Avatar name="Alan Turing" size="lg" />
            <Avatar name="Katherine Johnson" size="xl" /><Avatar name="Former User" faded />
          </Line>
          <Line label="Tag">
            <Tag>Login</Tag><Tag icon="ui.key" tone="brand">API key</Tag><Tag icon="status.attention" tone="warning">Rotation due</Tag>
            <Tag tone="error">Weak</Tag><Tag tone="success">Strong</Tag>
          </Line>
        </Section>

        {/* ---------- Controls ---------- */}
        <Section id="buttons" icon="ui.component" title="Buttons and icon buttons">
          {["filled", "tonal", "outlined", "text", "danger"].map((k) => (
            <Line key={k} label={k}>
              <Btn kind={k} icon={k === "danger" ? "ui.trash" : "ui.save"}>Default</Btn>
              <Btn kind={k} className="is-hover">Hover</Btn>
              <Btn kind={k} className="is-pressed">Pressed</Btn>
              <Btn kind={k} className="is-focus">Focus</Btn>
              <Btn kind={k} disabled>Disabled</Btn>
              <Btn kind={k} loading>Loading</Btn>
            </Line>
          ))}
          <Line label="Sizes">
            <Btn kind="filled" size="sm">Small 30</Btn><Btn kind="filled">Medium 36</Btn><Btn kind="filled" size="lg" iconEnd="ui.next">Large 42</Btn>
          </Line>
          <Line label="Icon button">
            <IconBtn icon="ui.add" label="Add credential" />
            <IconBtn icon="ui.bell" label="Alerts" dot />
            <IconBtn icon="ui.edit" label="Edit" className="is-hover" />
            <IconBtn icon="ui.edit" label="Edit" className="is-pressed" />
            <IconBtn icon="ui.edit" label="Edit" className="is-focus" />
            <IconBtn icon="ui.edit" label="Edit" disabled />
            <IconBtn icon="ui.more" label="More" size="sm" />
          </Line>
        </Section>

        <Section id="fields" icon="field.f-input" title="Fields, checkbox, switch">
          <div className="ok-grid2">
            <Field label="Default" icon="field.f-text" placeholder="Type here" hint="A hint under the field." />
            <Field label="Validated on blur" icon="ui.mail" type="email" value={email} onChange={(e) => setEmail(e.target.value)}
              validate={(v) => (!v ? "Enter an email address." : /^[^@\s]+@[^@\s]+$/.test(v) ? null : "That doesn't look like an email address.")}
              placeholder="name@company.com" />
            <Field label="Error (forced)" icon="ui.key" defaultValue="hunter2" error="Too short: use at least 12 characters." />
            <Field label="OK" icon="ui.key" defaultValue="correct-horse-battery" ok hint="Strong." />
            <Field label="Need (counts in a banded form)" icon="ui.link" need placeholder="https://" />
            <Field label="Disabled" icon="ui.lock" defaultValue="Read only" disabled />
            <Field label="Select" icon="field.f-choice" type="select" placeholder="Choose a type" options={["Login", "API key", "Secure note"]} defaultValue="" />
            <Field label="Text area" icon="field.f-long" type="textarea" placeholder="Notes" />
          </div>
          <Line label="Checkbox">
            <Check label="Checked" checked={check} onChange={setCheck} />
            <Check label="Unchecked" checked={false} />
            <Check label="Disabled" checked disabled />
          </Line>
          <Line label="Switch">
            <Toggle label="Email alerts" on={sw} onChange={setSw} showLabel />
            <Toggle label="On" on /><Toggle label="Off" on={false} /><Toggle label="Disabled" on disabled />
          </Line>
        </Section>

        <Section id="filters" icon="ui.filter" title="Segmented control, chips, filter bar, search">
          <Line label="Seg">
            <Seg label="View" items={[{ value: "list", label: "List", icon: "ui.list" }, { value: "grid", label: "Grid", icon: "ui.grid" }, { value: "table", label: "Table", icon: "ui.table" }]} value={seg} onChange={setSeg} />
            <Seg label="View" iconsOnly items={[{ value: "list", label: "List", icon: "ui.list" }, { value: "grid", label: "Grid", icon: "ui.grid" }, { value: "table", label: "Table", icon: "ui.table" }]} value={seg} onChange={setSeg} />
          </Line>
          <Line label="Chips">
            <Chips
              items={[
                { value: "login", label: "Logins", icon: "ui.key", n: 24 },
                { value: "api", label: "API keys", icon: "ui.wrench", n: 6 },
                { value: "note", label: "Notes", icon: "object.note", n: 0 },
                { value: "weak", label: "Weak", tone: "error", icon: "status.broken", n: 3 },
              ]}
              selected={chips}
              onToggle={(v) => setChips((c) => (c.includes(v) ? c.filter((x) => x !== v) : [...c, v]))}
            />
          </Line>
          <FilterBar
            pills={
              <Menu
                align="left"
                label="Collection"
                trigger={(p) => <button type="button" className="ok-chip" {...p}><Icon name="object.layers" size={14} />Collection<Icon name="ui.down" size={14} /></button>}
                items={[{ label: "All", onSelect: () => pop("All collections", { kind: "info" }) }, { label: "Finance", onSelect: () => pop("Finance", { kind: "info" }) }]}
              />
            }
            chips={{ items: [{ value: "fav", label: "Favorites", icon: "ui.heart", n: 4 }, { value: "due", label: "Rotation due", icon: "ui.clock", n: 2 }], selected: chips, onToggle: (v) => setChips((c) => (c.includes(v) ? c.filter((x) => x !== v) : [...c, v])) }}
            seg={{ label: "View", iconsOnly: true, items: [{ value: "list", label: "List", icon: "ui.list" }, { value: "grid", label: "Grid", icon: "ui.grid" }], value: seg === "table" ? "list" : seg, onChange: setSeg }}
            actions={<IconBtn icon="ui.add" label="Add credential" />}
          />
          <SearchBox placeholder="Search credentials" value={search} onChange={setSearch} />
        </Section>

        {/* ---------- Catalog ---------- */}
        <Section id="catalog" icon="ui.catalog" title="Catalog: rows, tiles, show all, facts, table">
          <RowList label="Credentials">
            {SAMPLE_ROWS.slice(0, 3).map((r) => (
              <Row
                key={r.id}
                icon="ui.key"
                tone={r.health >= 80 ? "success" : r.health >= 60 ? "warning" : "error"}
                title={r.name}
                status={r.health >= 80 ? "done" : r.health >= 60 ? "attention" : "broken"}
                meta={<Tag>{r.owner}</Tag>}
                health={r.health}
                fav={r.id === 1 ? fav : false}
                onFav={r.id === 1 ? setFav : () => {}}
                selected={sel === r.id}
                onSelect={() => setSel(r.id)}
              />
            ))}
          </RowList>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(200px,1fr))", gap: "var(--space-3)" }}>
            {SAMPLE_ROWS.slice(0, 4).map((r) => (
              <Tile key={r.id} icon="ui.key" tone="brand" title={r.name} meta={<Tag>{r.owner}</Tag>} health={r.health} fav={r.id === 1 && fav} onFav={() => {}} onSelect={() => pop(`Opened ${r.name}`, { kind: "info" })} />
            ))}
          </div>
          <div>
            <ShowAll n={3} noun="people">
              {SAMPLE_ROWS.map((r) => (
                <div key={r.id} className="ok-row-flex" style={{ padding: "6px 0" }}><Avatar name={r.owner} size="sm" />{r.owner}</div>
              ))}
            </ShowAll>
          </div>
          <Facts
            rows={[
              { icon: "object.person", label: "Owner", value: "Platform team" },
              { icon: "ui.clock", label: "Last rotated", value: "12 days ago" },
              { icon: "ui.link", label: "URL", value: <span className="ok-ell">https://console.aws.amazon.com</span> },
            ]}
          />
          <Table
            caption="Credentials"
            n={4}
            cols={[
              { key: "name", label: "Name", icon: "ui.key" },
              { key: "owner", label: "Owner", icon: "object.team" },
              { key: "health", label: "Health", num: true, render: (r) => <Health value={r.health} /> },
              { key: "uses", label: "Uses", num: true },
              { key: "act", label: "", sortable: false, render: () => <IconBtn icon="ui.more" label="More" size="sm" /> },
            ]}
            rows={SAMPLE_ROWS}
          />
        </Section>

        {/* ---------- Overlays ---------- */}
        <Section id="overlays" icon="ui.panel-right" title="Overlays and notices: pop-out, confirm, menu, tooltip, pop badge">
          <Line label="Pop-out">
            <Btn kind="outlined" icon="ui.edit" onClick={() => setPopOpen(true)}>Edit pop-out</Btn>
            <Btn kind="filled" icon="ui.add" onClick={() => setFormOpen(true)}>Banded add form (wide)</Btn>
          </Line>
          <Line label="Confirm">
            <Btn kind="danger" icon="ui.trash" onClick={() => setConfirmOpen(true)}>Delete (component)</Btn>
            <Btn kind="danger" icon="ui.trash" onClick={async () => setLastConfirm((await confirm({ verb: "Revoke", object: "CI deploy key", text: "Anything using this key stops working at once." })) ? "confirmed" : "kept")}>
              Revoke (useConfirm)
            </Btn>
            <span className="ok-muted" style={{ fontSize: "var(--fs-sm)" }}>useConfirm result: {lastConfirm}</span>
          </Line>
          <Line label="Menu">
            <Menu
              label="Credential actions"
              trigger={(p) => <IconBtn icon="ui.more" label="More actions" {...p} />}
              items={[
                { label: "Edit", icon: "ui.edit", onSelect: () => setPopOpen(true) },
                { label: "Copy link", icon: "ui.copy", onSelect: () => pop("Link copied", { kind: "info" }) },
                { label: "Archived (disabled)", icon: "ui.archive", disabled: true },
                "-",
                { label: "Delete", icon: "ui.trash", danger: true, onSelect: () => setConfirmOpen(true) },
              ]}
            />
            <span className="ok-muted" style={{ fontSize: "var(--fs-sm)" }}>Arrow keys, Home/End, Escape returns focus.</span>
          </Line>
          <Line label="Tooltip">
            <span data-tip="Raised white tooltip after 400 ms, on hover and keyboard focus" tabIndex={0} className="ok-chip">Hover or Tab to me</span>
            <IconBtn icon="ui.help" label="Icon buttons tip their label" />
          </Line>
          <Line label="Pop badge">
            <Btn onClick={() => pop("Saved")}>done</Btn>
            <Btn onClick={() => pop("Link copied", { kind: "info" })}>info</Btn>
            <Btn onClick={() => pop("Couldn't save. Check your connection.", { kind: "failed" })}>failed</Btn>
            <Btn onClick={() => pop("Credential removed", { kind: "removed", onUndo: () => pop("Restored") })}>removed + Undo</Btn>
          </Line>
        </Section>

        {/* ---------- States ---------- */}
        <Section id="states" icon="ui.activity" title="States: loader, skeleton, empty, error">
          <Line label="Loader"><Loader /><Loader lg /></Line>
          <Skeleton kind="row" n={2} />
          <Skeleton kind="tile" n={3} />
          <Skeleton kind="stat" n={3} />
          <Empty icon="ui.filter" text="No credentials match these filters." action={{ label: "Clear filters", icon: "ui.close", onClick: () => setChips([]) }} />
          <ErrorState text="Couldn't load credentials." onRetry={() => { setBusy(true); setTimeout(() => setBusy(false), 900); }} busy={busy} />
        </Section>

        {/* ---------- Forms ---------- */}
        <Section id="forms" icon="field.f-choice" title="Section head, tabs, progress, banded form">
          <Head icon="ui.settings" tone="neutral" title="A section head with tools" tools={<Btn kind="text" size="sm" icon="ui.edit">Edit</Btn>} />
          <Tabs
            idBase="kit-tabs"
            label="Credential views"
            value={tab}
            onChange={setTab}
            items={[
              { value: "details", label: "Details", icon: "ui.info" },
              { value: "history", label: "History", icon: "ui.history", count: 12 },
              { value: "access", label: "Access", icon: "object.people", count: 0 },
            ]}
          />
          <TabPanel idBase="kit-tabs" value={tab}>
            <p className="ok-muted" style={{ fontSize: "var(--fs-sm)" }}>Panel for “{tab}”. Left/Right/Home/End switch tabs.</p>
          </TabPanel>
          <Progress label="Import" icon="ui.upload" value={62} />
          <Progress label="Section complete" value={100} tone="good" />
          <div style={{ padding: "0 24px", border: "1px solid var(--hairline)", borderRadius: "var(--radius-md)", overflow: "hidden" }}>
            <BandForm sections={sections} />
          </div>
          <Line label="Form head / foot">
            <FormHead pct={score.pct} />
            <FormFoot missing={score.missing} />
          </Line>
        </Section>

        {/* ---------- Dashboard ---------- */}
        <Section id="dashboard" icon="ui.dashboard" title="Dashboard: dial, ring, stat tiles, progress layer">
          <Line>
            <Dial value={78} target={90} label="Vault health" history={[74, 70, 66]} />
            <Dial value={null} label="No data yet" />
            <Ring value={100} size={72} label="Done" done />
            <Ring value={45} target={80} size={72} label="Rotations current" caption="rotated" />
          </Line>
          <StatTiles>
            <StatTile label="Credentials" icon="ui.key" value="128" delta={4} series={[110, 114, 118, 121, 124, 128]} />
            <StatTile label="Weak passwords" icon="status.broken" value="6" delta={-25} goodWhen="down" series={[11, 10, 9, 8, 8, 6]} />
            <StatTile label="Pending approvals" icon="object.approval" value="3" delta={0} unit="" />
          </StatTiles>
          <Line label="Loop ring (Mgr/Admin)">
            <LoopRing done={2} total={4} />
            <LoopRing done={4} total={4} />
            <LoopRing done={1} total={4} size={56} />
          </Line>
          <div style={{ maxWidth: 320 }}>
            <LoopCard
              done={2}
              total={4}
              chain="Approve → Rotate → Fix → Review"
              steps={[
                { label: "Approvals cleared", done: true },
                { label: "Rotations current", done: true },
                { label: "Weak passwords fixed", done: false },
                { label: "Workspace alerts reviewed", done: false },
              ]}
            />
          </div>
          <Line label="Loop slot (sidebar)">
            <div style={{ width: 240 }}>
              <LoopSlot done={3} total={4} />
            </div>
            <div style={{ width: 240 }}>
              <LoopSlot done={4} total={4} complete="Week complete" />
            </div>
          </Line>
          <NextStep title="Reveal AWS root before 3:00 PM" text="Your approved access ends if you don't view it in time." action="Open it" />
          <NextStep kicker="Your next step" title="All clear" text="Nothing needs you right now." />
        </Section>
      </main>

      <Popout
        open={popOpen}
        onClose={() => setPopOpen(false)}
        title="Edit AWS root"
        hint="Changes are saved to the vault."
        action="Save"
        actionLoading={busy}
        onAction={() => {
          setBusy(true);
          setTimeout(() => { setBusy(false); setPopOpen(false); pop("Saved"); }, 700);
        }}
      >
        <Field label="Name" icon="field.f-text" defaultValue="AWS root" />
        <Field label="URL" icon="ui.link" defaultValue="https://console.aws.amazon.com" />
        <Field label="Notes" icon="field.f-long" type="textarea" />
      </Popout>

      <Popout
        open={formOpen}
        onClose={() => setFormOpen(false)}
        wide
        icon="ui.add"
        title="Add a credential"
        hint="Fields with a star count toward ready."
        head={<FormHead pct={score.pct} />}
        foot={<FormFoot missing={score.missing} />}
        action="Save"
        actionDisabled={score.missing.some((m) => m.label === "Name")}
        onAction={() => { setFormOpen(false); pop("Credential added"); }}
      >
        <BandForm sections={sections} />
      </Popout>

      <Confirm
        open={confirmOpen}
        verb="Delete"
        object="GitHub org owner"
        text="Its history stays in the audit log. This can't be undone."
        busy={busy}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => {
          setBusy(true);
          setTimeout(() => { setBusy(false); setConfirmOpen(false); pop("Credential removed", { kind: "removed", onUndo: () => pop("Restored") }); }, 700);
        }}
      />
    </div>
  );
}
