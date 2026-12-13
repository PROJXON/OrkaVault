import React, { useCallback, useEffect, useState } from "react";
import { format } from "date-fns";
import api from "../lib/api";
import { refreshNavBadges } from "../lib/navBadges";
import { Btn, Confirm, Empty, ErrorState, Field, Head, Skeleton, Table, Tag, usePop } from "./kit";

/*
 * Self-sign-ups waiting in OrkaAuth (Phase 11c, OrkaAuth on; Users page).
 * GET /api/users/signups → {configured: false} | {configured: true, items}.
 * Approve only when `ready` (email confirmed, MFA set); approval grants no
 * role, so the reply tells the admin to grant one next. Decline asks for an
 * optional reason through the kit Confirm. ADMIN only; the server enforces it.
 */

const REASON_MAX = 500;

export default function SignupsCard() {
  const [state, setState] = useState({ loading: true, error: false, configured: true, items: [] });
  const [busyId, setBusyId] = useState(null);
  const [declining, setDeclining] = useState(null);
  const [reason, setReason] = useState("");
  const [declineBusy, setDeclineBusy] = useState(false);
  const pop = usePop();

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: false }));
    try {
      const { data } = await api.get("/users/signups");
      setState({
        loading: false,
        error: false,
        configured: Boolean(data?.configured),
        items: Array.isArray(data?.items) ? data.items : [],
      });
    } catch {
      setState((s) => ({ ...s, loading: false, error: true }));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const approve = async (s) => {
    setBusyId(s.id);
    try {
      const { data } = await api.post(`/users/signups/${s.id}/approve`);
      pop(data?.message || "Approved. Grant their OrkaVault role next.");
      await load();
      refreshNavBadges();
    } catch (e) {
      pop(e.response?.data?.error || "Couldn't approve", { kind: "failed" });
    } finally {
      setBusyId(null);
    }
  };

  const decline = async () => {
    setDeclineBusy(true);
    try {
      const trimmed = reason.trim();
      await api.post(`/users/signups/${declining.id}/decline`, trimmed ? { reason: trimmed } : {});
      pop("Sign-up declined");
      setDeclining(null);
      setReason("");
      await load();
      refreshNavBadges();
    } catch (e) {
      pop(e.response?.data?.error || "Couldn't decline", { kind: "failed" });
    } finally {
      setDeclineBusy(false);
    }
  };

  if (state.loading && state.items.length === 0) {
    return (
      <section className="ok-card">
        <Skeleton kind="row" n={2} />
      </section>
    );
  }

  if (state.error) {
    return (
      <section className="ok-card">
        <ErrorState text="Couldn't load sign-ups from OrkaAuth." onRetry={load} />
      </section>
    );
  }

  if (!state.configured) {
    return (
      <section className="ok-card">
        <Head icon="ui.user-add" tone="neutral" title="Sign-ups" />
        <p className="ov-muted-note">Sign-up approvals start after cutover.</p>
      </section>
    );
  }

  const who = (s) => (
    <span className="ov-mini-txt">
      <span className="ov-cell-main">{s.displayName || s.email}</span>
      {s.displayName && <span className="ov-cell-sub ok-ell">{s.email}</span>}
    </span>
  );

  const cols = [
    { key: "email", label: "Person", render: who },
    {
      key: "requestedAt",
      label: "Requested",
      sortValue: (s) => new Date(s.requestedAt).getTime(),
      render: (s) => format(new Date(s.requestedAt), "MMM d, yyyy, h:mm a"),
    },
    {
      key: "emailConfirmed",
      label: "Email",
      render: (s) => (s.emailConfirmed ? <Tag tone="success">Confirmed</Tag> : <Tag tone="warning">Not confirmed</Tag>),
    },
    {
      key: "ready",
      label: "Ready",
      render: (s) =>
        s.ready ? (
          <Tag tone="success">Ready</Tag>
        ) : (
          <span data-tip="They haven't finished setting up their account yet.">
            <Tag tone="neutral">Not yet</Tag>
          </span>
        ),
    },
    {
      key: "actions",
      label: <span className="ok-sr">Actions</span>,
      sortable: false,
      num: true,
      render: (s) => (
        <span className="ov-row-actions">
          <Btn size="sm" kind="text" disabled={busyId === s.id} onClick={() => setDeclining(s)}>
            Decline
          </Btn>
          <span data-tip={s.ready ? undefined : "Approve once they're ready."}>
            <Btn
              size="sm"
              kind="filled"
              icon="status.check"
              disabled={!s.ready}
              loading={busyId === s.id}
              onClick={() => approve(s)}
            >
              Approve
            </Btn>
          </span>
        </span>
      ),
    },
  ];

  return (
    <section className="ok-card">
      <Head
        icon="ui.user-add"
        tone={state.items.length ? "warning" : "neutral"}
        title="Sign-ups waiting for approval"
        tools={state.items.length ? <span className="ok-count-pill">{state.items.length}</span> : null}
      />
      <Table
        caption="Sign-ups waiting for approval"
        cols={cols}
        rows={state.items}
        n={10}
        empty={<Empty icon="ui.user-add" text="No sign-ups waiting." />}
      />
      <Confirm
        open={!!declining}
        verb="Decline"
        icon="ui.close"
        object={declining ? declining.displayName || declining.email : ""}
        text="They can't sign in to OrkaVault. The reason, if you give one, is kept in the audit log."
        busy={declineBusy}
        onCancel={() => {
          setDeclining(null);
          setReason("");
        }}
        onConfirm={decline}
      >
        <Field
          label="Reason (optional)"
          maxLength={REASON_MAX}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          autoComplete="off"
        />
      </Confirm>
    </section>
  );
}
