import type {
  AuthStatusBundle,
  SyncSummary,
  YtecAuthStatus,
  YtecEmailSignUpResult,
} from "../types";
import { invoke, isTauriRuntime } from "./client";
export async function getAuthStatus(): Promise<AuthStatusBundle> {
  if (isTauriRuntime()) {
    return invoke<AuthStatusBundle>("get_auth_status");
  }
  return {
    frontier: {
      linked: false,
      clientIdConfigured: false,
      lastRefreshAt: null,
      nextAllowedManualSecs: 0,
      nextAllowedAutoSecs: 0,
    },
    ytec: {
      signedIn: false,
      configured: false,
      approved: false,
      role: "guest",
      cmdrName: null,
      discordHandle: null,
      supabaseUrl: null,
    },
    lastGlobalSyncAt: null,
  };
}

export async function setFrontierClientId(clientId: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("set_frontier_client_id", { clientId });
  }
}

export async function linkFrontierCapi(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("link_frontier_capi");
  }
}

export async function unlinkFrontierCapi(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("unlink_frontier_capi");
  }
}

export async function refreshFrontierCarrier(manual: boolean): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("refresh_frontier_carrier", { manual });
  }
}

export async function setYtecSupabaseConfig(
  supabaseUrl: string,
  anonKey: string
): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("set_ytec_supabase_config", { supabaseUrl, anonKey });
  }
}

export async function signInDiscordYtec(): Promise<YtecAuthStatus> {
  if (isTauriRuntime()) {
    return invoke<YtecAuthStatus>("sign_in_discord_ytec");
  }
  throw new Error("Discord OAuth requires the desktop Tauri runtime.");
}

export async function signInEmailYtec(
  email: string,
  password: string
): Promise<YtecAuthStatus> {
  if (isTauriRuntime()) {
    return invoke<YtecAuthStatus>("sign_in_email_ytec", { email, password });
  }
  throw new Error("Email sign-in requires the desktop Tauri runtime.");
}

export async function signUpEmailYtec(
  email: string,
  password: string,
  cmdrName?: string
): Promise<YtecEmailSignUpResult> {
  if (isTauriRuntime()) {
    return invoke<YtecEmailSignUpResult>("sign_up_email_ytec", {
      email,
      password,
      cmdrName: cmdrName?.trim() ? cmdrName.trim() : null,
    });
  }
  throw new Error("Account creation requires the desktop Tauri runtime.");
}

export async function verifyEmailSignupYtec(
  email: string,
  codeOrLink: string
): Promise<YtecEmailSignUpResult> {
  if (isTauriRuntime()) {
    return invoke<YtecEmailSignUpResult>("verify_email_signup_ytec", {
      email,
      codeOrLink,
    });
  }
  throw new Error("Email verification requires the desktop Tauri runtime.");
}

export async function resetPasswordYtec(email: string): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>("reset_password_ytec", { email });
  }
  throw new Error("Password reset requires the desktop Tauri runtime.");
}

export async function completePasswordResetYtec(
  email: string,
  codeOrLink: string,
  newPassword: string
): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>("complete_password_reset_ytec", {
      email,
      codeOrLink,
      newPassword,
    });
  }
  throw new Error("Password reset requires the desktop Tauri runtime.");
}

export async function updateYtecPassword(newPassword: string): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>("update_ytec_password", { newPassword });
  }
  throw new Error("Password update requires the desktop Tauri runtime.");
}

export async function signOutYtec(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("sign_out_ytec");
  }
}

export async function syncGlobalState(): Promise<SyncSummary> {
  if (isTauriRuntime()) {
    return invoke<SyncSummary>("sync_global_state");
  }
  throw new Error("Global sync requires the desktop Tauri runtime.");
}


/** Plan 88 M88.2 & Plan 102 M102.1: In-app Staff/Admin member approvals & 4-tier role management (RLS-gated). */
export interface YtecMemberAdminRow {
  userId: string;
  discordHandle: string | null;
  cmdrName: string | null;
  role: "admin" | "moderator" | "architect" | "hauler" | "pending" | string;
  approved: boolean;
  createdAt: string | null;
}

export async function listYtecMembersAdmin(): Promise<YtecMemberAdminRow[]> {
  if (!isTauriRuntime()) return [];
  return invoke<YtecMemberAdminRow[]>("list_ytec_members_admin");
}

export async function setYtecMemberApproval(
  userId: string,
  approved: boolean,
  role: "admin" | "moderator" | "architect" | "hauler"
): Promise<void> {
  return invoke<void>("set_ytec_member_approval", { userId, approved, role });
}

export async function removeYtecMemberAdmin(userId: string): Promise<void> {
  return invoke<void>("remove_ytec_member_admin", { userId });
}

