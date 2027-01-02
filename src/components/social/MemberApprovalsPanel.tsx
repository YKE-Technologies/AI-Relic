/**
 * Plan 88 M88.2 — In-App Architect Member Approvals & Role Manager.
 *
 * Strictly visible only when `canManage === true` (YTEC Architects). Reads and
 * updates `public.ytec_members` using the Architect's authenticated JWT under
 * `0014_rls_hardening.sql` RLS policies (`is_ytec_architect()`), with zero
 * service keys ever touching the client. Includes 1-click E2EE channel key
 * wrapping right after approving a new member.
 */

import { useCallback, useEffect, useState } from "react";
import {
  Check,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
  Users,
} from "lucide-react";
import {
  listYtecMembersAdmin,
  removeYtecMemberAdmin,
  rotateSquadronChannelKey,
  setYtecMemberApproval,
  syncGlobalState,
  type YtecMemberAdminRow,
} from "../../lib/ipc";
import {
  ASSIGNABLE_ROLES,
  ROLE_META,
  hasYtecCapability,
  normalizeYtecRole,
  roleBadgeClasses,
  type YtecAssignableRole,
} from "../../lib/auth/roles";
import { useAppStore } from "../../store/appStore";

function shortTs(iso: string | null | undefined): string {
  if (!iso) return "--";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function MemberApprovalsPanel({ canManage }: { canManage: boolean }) {
  const localOnlyMode = useAppStore((s) => s.snapshot?.localOnlyMode ?? false);
  const signedIn = useAppStore((s) => s.authStatus?.ytec.signedIn ?? false);
  const approved = useAppStore((s) => s.authStatus?.ytec.approved ?? false);
  const selfRole = useAppStore((s) => s.authStatus?.ytec.role ?? "guest");
  const selfUserId = useAppStore((s) => s.snapshot?.activeProfile?.userId ?? null);
  const isAdmin = hasYtecCapability("manage_roles", selfRole, approved);
  const canRotateKeys = hasYtecCapability("rotate_channel_keys", selfRole, approved);

  const [members, setMembers] = useState<YtecMemberAdminRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [wrappingKeys, setWrappingKeys] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!canManage || localOnlyMode || !signedIn || !approved) return;
    setLoading(true);
    setErr(null);
    try {
      const rows = await listYtecMembersAdmin();
      setMembers(rows);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [canManage, localOnlyMode, signedIn, approved]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!canManage) return null;

  const pending = members.filter((m) => !m.approved);
  const active = members.filter((m) => m.approved);

  const handleUpdate = async (
    row: YtecMemberAdminRow,
    nextApproved: boolean,
    nextRole: YtecAssignableRole
  ) => {
    setBusyId(row.userId);
    setConfirmRemoveId(null);
    setErr(null);
    setMsg(null);
    try {
      await setYtecMemberApproval(row.userId, nextApproved, nextRole);
      let rotatedSuffix = "";
      if (!nextApproved) {
        try {
          const info = await rotateSquadronChannelKey();
          rotatedSuffix = ` Channel E2EE rotated to Epoch #${info.epoch} automatically.`;
        } catch {
          rotatedSuffix = " Click Rotate E2EE Keys to lock out future dispatches.";
        }
      }
      await load();
      window.dispatchEvent(new CustomEvent("airelic:approvals-changed"));
      setMsg(
        nextApproved
          ? `Approved ${row.cmdrName || row.discordHandle || row.userId} as ${nextRole}. E2EE keys will distribute automatically once they sign in.`
          : `Revoked approval for ${row.cmdrName || row.discordHandle || row.userId}.${rotatedSuffix}`
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (row: YtecMemberAdminRow) => {
    setBusyId(row.userId);
    setConfirmRemoveId(null);
    setErr(null);
    setMsg(null);
    try {
      const wasApproved = row.approved;
      await removeYtecMemberAdmin(row.userId);
      let rotatedSuffix = "";
      if (wasApproved) {
        try {
          const info = await rotateSquadronChannelKey();
          rotatedSuffix = ` Channel E2EE rotated to Epoch #${info.epoch} automatically.`;
        } catch {
          rotatedSuffix = " Click Rotate E2EE Keys to lock out future dispatches.";
        }
      }
      await load();
      window.dispatchEvent(new CustomEvent("airelic:approvals-changed"));
      setMsg(
        `Removed ${row.cmdrName || row.discordHandle || row.userId} from the YTEC member directory.${rotatedSuffix}`
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId(null);
    }
  };

  const handleWrapKeys = async () => {
    setWrappingKeys(true);
    setErr(null);
    setMsg(null);
    try {
      await syncGlobalState();
      const info = await rotateSquadronChannelKey();
      setMsg(
        `Rotated & wrapped Squadron E2EE channel key (Epoch ${info.epoch}) for ${info.wrappedMembers} approved member${info.wrappedMembers === 1 ? "" : "s"}.`
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setWrappingKeys(false);
    }
  };

  return (
    <section className="relic-panel relic-hud-frame p-4 space-y-3 font-mono-tabular">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2">
        <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink font-semibold">
          <UserCheck className="w-4 h-4 text-accent-hi" />
          <span>{isAdmin ? "Admin Member Approvals & Roles" : "Staff Member Approvals"}</span>
          {pending.length > 0 && (
            <span className="px-1.5 py-0.2 text-micro border border-status-active/60 bg-status-active/15 text-status-active">
              {pending.length} pending
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 text-micro uppercase">
          {canRotateKeys && (
            <button
              type="button"
              disabled={wrappingKeys || localOnlyMode || !signedIn}
              onClick={() => void handleWrapKeys()}
              title="Sync roster public keys and wrap the Squadron E2EE channel key for newly approved members"
              className="px-2 py-1 border border-status-complete/55 bg-status-complete/12 text-status-complete hover:bg-status-complete/22 inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
            >
              <KeyRound className="w-3 h-3" />
              <span>{wrappingKeys ? "Wrapping..." : "Wrap E2EE Keys"}</span>
            </button>
          )}
          <button
            type="button"
            disabled={loading || localOnlyMode || !signedIn}
            onClick={() => void load()}
            className="px-2 py-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi hover:border-accent/55 inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {localOnlyMode || !signedIn ? (
        <div className="text-caption text-ink-secondary">
          Sign in to YKE Technologies Cloud (with Local-Only Mode off) to review and approve pending squadron applicants in-app.
        </div>
      ) : (
        <>
          {msg && (
            <div className="px-2.5 py-1.5 border border-status-complete/50 bg-status-complete/10 text-caption text-status-complete">
              {msg}
            </div>
          )}
          {err && (
            <div className="px-2.5 py-1.5 border border-status-critical/50 bg-status-critical/10 text-caption text-status-warning">
              {err}
            </div>
          )}

          {/* Pending Applicants */}
          <div className="space-y-1.5">
            <div className="text-micro uppercase tracking-[0.14em] text-ink-secondary">
              Pending Approval Queue ({pending.length})
            </div>
            {pending.length === 0 ? (
              <div className="bg-surface-canvas border border-hairline px-3 py-2 text-caption text-ink-tertiary">
                No pending applicants right now. New Discord or email sign-ups appear here automatically.
              </div>
            ) : (
              <div className="space-y-1.5">
                {pending.map((m) => (
                  <div
                    key={m.userId}
                    className="bg-surface-canvas border border-status-active/45 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-caption"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-ink font-semibold truncate">
                        {m.cmdrName || m.discordHandle || "New Applicant"}
                        {m.discordHandle && m.cmdrName && (
                          <span className="ml-1.5 text-accent-hi font-normal">
                            @{m.discordHandle}
                          </span>
                        )}
                      </div>
                      <div className="text-micro text-ink-tertiary truncate">
                        ID: {m.userId} · Requested {shortTs(m.createdAt)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 text-micro uppercase">
                      <button
                        type="button"
                        disabled={busyId === m.userId}
                        onClick={() => void handleUpdate(m, true, "hauler")}
                        className="px-2 py-1 border border-status-complete/55 bg-status-complete/15 text-status-complete hover:bg-status-complete/25 inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                      >
                        <Check className="w-3 h-3" />
                        <span>Approve (Pilot)</span>
                      </button>
                      {isAdmin && (
                        <>
                          <button
                            type="button"
                            disabled={busyId === m.userId}
                            onClick={() => void handleUpdate(m, true, "architect")}
                            className="px-2 py-1 border border-accent/55 bg-accent/15 text-accent-hi hover:bg-accent/25 inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                          >
                            <ShieldCheck className="w-3 h-3" />
                            <span>Architect</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyId === m.userId}
                            onClick={() => void handleUpdate(m, true, "moderator")}
                            className="px-2 py-1 border border-status-complete/45 bg-surface-panel text-status-complete hover:bg-status-complete/15 inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                          >
                            <span>Moderator</span>
                          </button>
                        </>
                      )}
                      {confirmRemoveId === m.userId ? (
                        <button
                          type="button"
                          disabled={busyId === m.userId}
                          onClick={() => void handleRemove(m)}
                          className="px-2 py-1 border border-status-critical bg-status-critical/20 text-status-warning uppercase cursor-pointer disabled:opacity-40"
                        >
                          Confirm Remove
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === m.userId}
                          onClick={() => setConfirmRemoveId(m.userId)}
                          title="Reject and remove from member queue"
                          className="p-1 border border-hairline bg-surface-panel text-ink-tertiary hover:text-status-warning hover:border-status-critical/55 cursor-pointer disabled:opacity-40"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Approved Directory */}
          {active.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <div className="text-micro uppercase tracking-[0.14em] text-ink-secondary inline-flex items-center gap-1.5">
                <Users className="w-3 h-3 text-accent-hi" />
                <span>Approved YTEC Accounts ({active.length})</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                {active.map((m) => {
                  const currentNorm = normalizeYtecRole(m.role);
                  const currentAssignable: YtecAssignableRole =
                    currentNorm === "admin" ||
                    currentNorm === "moderator" ||
                    currentNorm === "architect"
                      ? currentNorm
                      : "hauler";
                  const canModifyTarget = isAdmin || currentAssignable === "hauler";
                  return (
                  <div
                    key={m.userId}
                    className="bg-surface-canvas border border-hairline px-3 py-2 flex items-center justify-between gap-2 text-caption"
                  >
                    <div className="min-w-0">
                      <div className="text-ink font-semibold truncate flex items-center gap-1.5">
                        <span className="truncate">
                          {m.cmdrName || m.discordHandle || m.userId.slice(0, 8)}
                        </span>
                        <span
                          className={`px-1.5 py-0.2 text-micro border uppercase shrink-0 ${roleBadgeClasses(currentAssignable)}`}
                        >
                          {ROLE_META[currentAssignable].shortLabel}
                        </span>
                      </div>
                      <div className="text-micro text-ink-tertiary truncate">
                        {ROLE_META[currentAssignable].label} · Joined {shortTs(m.createdAt)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 text-micro uppercase shrink-0">
                      {isAdmin && (
                        <select
                          aria-label={`Role for ${m.cmdrName || m.userId}`}
                          disabled={busyId === m.userId || m.userId === selfUserId}
                          value={currentAssignable}
                          onChange={(e) =>
                            void handleUpdate(m, true, e.target.value as YtecAssignableRole)
                          }
                          className="px-1.5 py-0.5 border border-hairline bg-surface-panel text-ink text-micro uppercase focus:outline-none focus:border-accent disabled:opacity-40 cursor-pointer"
                        >
                          {ASSIGNABLE_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {ROLE_META[r].label}
                            </option>
                          ))}
                        </select>
                      )}
                      {canModifyTarget && (
                        <button
                          type="button"
                          disabled={busyId === m.userId || m.userId === selfUserId}
                          onClick={() => void handleUpdate(m, false, "hauler")}
                          title={
                            m.userId === selfUserId
                              ? "You cannot revoke your own active approval"
                              : "Revoke approval (moves back to Pending)"
                          }
                          className="p-1 border border-hairline bg-surface-panel text-ink-tertiary hover:text-status-warning hover:border-status-critical/55 cursor-pointer disabled:opacity-30"
                        >
                          <UserX className="w-3 h-3" />
                        </button>
                      )}
                      {canModifyTarget && m.userId !== selfUserId && (
                        confirmRemoveId === m.userId ? (
                          <button
                            type="button"
                            disabled={busyId === m.userId}
                            onClick={() => void handleRemove(m)}
                            className="px-1.5 py-0.5 border border-status-critical bg-status-critical/20 text-status-warning uppercase cursor-pointer disabled:opacity-40"
                          >
                            Confirm
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busyId === m.userId}
                            onClick={() => setConfirmRemoveId(m.userId)}
                            title="Remove member from YTEC directory"
                            className="p-1 border border-hairline bg-surface-panel text-ink-tertiary hover:text-status-warning hover:border-status-critical/55 cursor-pointer disabled:opacity-40"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )
                      )}
                    </div>
                  </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
