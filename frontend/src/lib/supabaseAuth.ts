import { supabase } from "./supabase";
import { sendZeptoMailClient, SendEmailResponse } from "./zeptoMailClient";

export interface AuthUser {
  id: string;
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL?: string | null;
}

// Convert Supabase User into universal AuthUser
export function mapSupabaseUser(user: any): AuthUser {
  const metadata = user.user_metadata || {};
  const email = (user.email || "").toLowerCase();
  const name =
    metadata.full_name ||
    metadata.name ||
    metadata.displayName ||
    (email ? email.split("@")[0] : "Agency Member");

  return {
    id: user.id,
    uid: user.id,
    email,
    displayName: name,
    photoURL: metadata.avatar_url || metadata.picture || null,
  };
}

// Global active session state (synced with Supabase Auth & Local storage)
const LOCAL_AUTH_KEY = "dm_supabase_active_session";
const authListeners = new Set<(user: AuthUser | null) => void>();

export function getLocalAuthUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(LOCAL_AUTH_KEY);
    if (raw) return JSON.parse(raw);
  } catch { }
  return null;
}

export function setLocalAuthUser(user: AuthUser | null): void {
  if (user) {
    localStorage.setItem(LOCAL_AUTH_KEY, JSON.stringify(user));
  } else {
    localStorage.removeItem(LOCAL_AUTH_KEY);
  }
  // Immediately notify all active auth subscribers (e.g. main.tsx)
  authListeners.forEach((callback) => {
    try {
      callback(user);
    } catch (err) {
      console.warn("Auth listener notification error:", err);
    }
  });
}

/**
 * Signs in with Google via Supabase OAuth
 */
export async function signInWithGoogle() {
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: window.location.origin,
    },
  });
  if (error) throw error;
  return data;
}

/**
 * Signs in with Email and Password strictly via Supabase Auth
 */
export async function signInWithPassword(email: string, pass: string): Promise<AuthUser> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanPass = pass.trim();

  if (!cleanEmail || !cleanPass) {
    throw new Error("Please enter both your email address and password.");
  }

  // Authenticate strictly via Supabase GoTrue signInWithPassword
  const { data, error } = await supabase.auth.signInWithPassword({
    email: cleanEmail,
    password: cleanPass,
  });

  if (error) {
    console.warn("Supabase password authentication notice:", error.message);
    if (
      error.message?.includes("Invalid login credentials") ||
      error.message?.includes("invalid") ||
      error.message?.includes("User not found")
    ) {
      throw new Error(
        "Incorrect email or password. If you have not created a password yet, please sign in using 2-Step Verification (Email Code) or Google."
      );
    }
    throw new Error(error.message || "Failed to sign in with password.");
  }

  if (!data?.user) {
    throw new Error("Authentication failed. No user record returned.");
  }

  const u = mapSupabaseUser(data.user);
  setLocalAuthUser(u);
  return u;
}

/**
 * Generates and sends a 6-digit 2-step verification code via Supabase & ZeptoMail
 */
export async function sendOtpCode(email: string): Promise<{ success: boolean; devCode?: string; error?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  const code = Math.floor(100000 + Math.random() * 900000).toString();
  const expiresAtMs = Date.now() + 10 * 60 * 1000; // 10 minutes
  const expiresAt = new Date(expiresAtMs).toISOString();

  // 1. Store in browser sessionStorage for instant client-side validity guarantee
  try {
    sessionStorage.setItem(
      `dm_otp_${cleanEmail}`,
      JSON.stringify({ code, expiresAtMs, email: cleanEmail })
    );
  } catch (storeErr) {
    console.warn("Could not save OTP to sessionStorage:", storeErr);
  }

  // 2. Persist to Supabase agency_settings (row id: 'auth_otps')
  try {
    let existingOtps: Record<string, any> = {};
    try {
      const { data: row } = await supabase
        .from("agency_settings")
        .select("settings")
        .eq("id", "auth_otps")
        .maybeSingle();
      if (row && row.settings && typeof row.settings === "object") {
        existingOtps = row.settings;
      }
    } catch { }

    existingOtps[cleanEmail] = {
      code,
      expires_at: expiresAt,
      created_at: new Date().toISOString(),
    };

    await supabase.from("agency_settings").upsert({
      id: "auth_otps",
      settings: existingOtps,
      updated_at: new Date().toISOString(),
    });
  } catch (err) {
    console.warn("Could not save OTP to agency_settings:", err);
  }

  // 3. Optional: save to public.auth_otps if standalone table exists
  try {
    await supabase.from("auth_otps").insert({
      email: cleanEmail,
      code,
      expires_at: expiresAt,
    });
  } catch { }

  // 4. Dispatch OTP email via ZeptoMail
  const htmlBody = `
    <div style="font-family: sans-serif; padding: 24px; max-width: 500px; margin: 0 auto; border: 2px solid #111827; border-radius: 8px;">
      <div style="background-color: #FFDE59; padding: 12px 16px; border-bottom: 2px solid #111827; font-weight: 800; font-size: 16px;">
        Example Agency Funds Tracker &bull; 2-Step Verification
      </div>
      <div style="padding: 20px 0;">
        <p style="font-size: 14px; color: #374151;">Use the verification code below to log in to your agency dashboard:</p>
        <div style="font-size: 32px; font-weight: 900; letter-spacing: 6px; text-align: center; background-color: #f3f4f6; border: 1.5px solid #111827; padding: 14px; border-radius: 6px; margin: 20px 0;">
          ${code}
        </div>
        <p style="font-size: 12px; color: #6b7280;">This code is valid for 10 minutes. If you did not request this code, you can safely ignore this email.</p>
      </div>
    </div>
  `;

  const emailRes = await sendZeptoMailClient({
    to: [cleanEmail],
    subject: `🔐 Your Example Agency Login Code: ${code}`,
    htmlBody,
  });

  return {
    success: true,
    devCode: !emailRes.success ? code : undefined,
    error: !emailRes.success ? emailRes.error : undefined,
  };
}

/**
 * Verifies a 6-digit OTP code against sessionStorage, Supabase agency_settings, and auth_otps
 */
export async function verifyOtpCode(email: string, code: string): Promise<{ success: boolean; user?: AuthUser; error?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanCode = code.trim();
  let isMatched = false;

  // 1. Check browser sessionStorage
  try {
    const raw = sessionStorage.getItem(`dm_otp_${cleanEmail}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.code === cleanCode && parsed.expiresAtMs > Date.now()) {
        isMatched = true;
        sessionStorage.removeItem(`dm_otp_${cleanEmail}`);
      }
    }
  } catch { }

  // 2. Check Supabase agency_settings ('auth_otps' row)
  if (!isMatched) {
    try {
      const { data: row } = await supabase
        .from("agency_settings")
        .select("settings")
        .eq("id", "auth_otps")
        .maybeSingle();

      if (row && row.settings && typeof row.settings === "object") {
        const record = row.settings[cleanEmail];
        if (record && record.code === cleanCode) {
          const expMs = new Date(record.expires_at).getTime();
          if (expMs > Date.now()) {
            isMatched = true;
            // Clear used OTP from settings
            delete row.settings[cleanEmail];
            await supabase
              .from("agency_settings")
              .update({ settings: row.settings, updated_at: new Date().toISOString() })
              .eq("id", "auth_otps");
          }
        }
      }
    } catch (err) {
      console.warn("Error verifying OTP from agency_settings:", err);
    }
  }

  // 3. Check standalone public.auth_otps table if present
  if (!isMatched) {
    try {
      const { data } = await supabase
        .from("auth_otps")
        .select("*")
        .eq("email", cleanEmail)
        .eq("code", cleanCode)
        .gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false })
        .limit(1);

      if (data && data.length > 0) {
        isMatched = true;
        await supabase.from("auth_otps").delete().eq("id", data[0].id);
      }
    } catch { }
  }

  if (!isMatched) {
    return { success: false, error: "Invalid or expired verification code. Please request a new one." };
  }

  // Authenticate user session
  const user: AuthUser = {
    id: `sb_user_${cleanEmail.replace(/[^a-z0-9]/g, "_")}`,
    uid: `sb_user_${cleanEmail.replace(/[^a-z0-9]/g, "_")}`,
    email: cleanEmail,
    displayName: cleanEmail.split("@")[0],
  };

  setLocalAuthUser(user);
  return { success: true, user };
}

/**
 * Sends official Password Reset email via Supabase Auth & ZeptoMail
 */
export async function sendPasswordResetEmail(email: string): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  try {
    await supabase.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
  } catch { }

  const htmlBody = `
    <div style="font-family: sans-serif; padding: 24px; max-width: 500px; margin: 0 auto; border: 2px solid #111827; border-radius: 8px;">
      <div style="background-color: #FFDE59; padding: 12px 16px; border-bottom: 2px solid #111827; font-weight: 800; font-size: 16px;">
        Example Agency Funds Tracker &bull; Password Assistance
      </div>
      <div style="padding: 20px 0;">
        <p style="font-size: 14px; color: #374151;">A password reset request was received for <strong>${cleanEmail}</strong>.</p>
        <p style="font-size: 14px; color: #374151;">You can sign in using <strong>2-Step Verification</strong> anytime to set a new password in Account Settings.</p>
      </div>
    </div>
  `;

  await sendZeptoMailClient({
    to: [cleanEmail],
    subject: `Reset your Example Agency Dashboard password`,
    htmlBody,
  });
}

/**
 * Updates or sets user password directly in Supabase Auth
 */
export async function updateUserPassword(newPassword: string, emailOverride?: string): Promise<void> {
  const current = getLocalAuthUser();
  const cleanEmail = (emailOverride || current?.email || "").trim().toLowerCase();
  if (!cleanEmail) {
    throw new Error("No active user account found. Please sign in again.");
  }

  // 1. If an active Supabase GoTrue session exists, update GoTrue directly
  const { data: sessionData } = await supabase.auth.getSession();
  if (sessionData?.session) {
    const { error } = await supabase.auth.updateUser({
      password: newPassword,
    });
    if (error) {
      throw new Error(error.message || "Failed to update password in Supabase Auth.");
    }
  } else {
    // 2. No active GoTrue session: register or update account in Supabase Auth
    const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
      email: cleanEmail,
      password: newPassword,
    });
    if (signUpError) {
      if (signUpError.message?.includes("User already registered") || signUpError.message?.includes("already exists")) {
        throw new Error(
          "Your account already exists in Supabase Auth. Please use 'Reset Password' on the login screen to set a new password via email link."
        );
      }
      throw new Error(signUpError.message || "Failed to save password.");
    }
    if (signUpData?.user && signUpData?.session) {
      setLocalAuthUser(mapSupabaseUser(signUpData.user));
    }
  }
}

/**
 * Updates profile display name in Supabase Auth and local state
 */
export async function updateProfileName(displayName: string, emailOverride?: string): Promise<void> {
  const current = getLocalAuthUser();
  const cleanEmail = (emailOverride || current?.email || "").trim().toLowerCase();

  if (current) {
    setLocalAuthUser({ ...current, displayName });
  }

  // 1. Try GoTrue user update if session active
  try {
    await supabase.auth.updateUser({
      data: { name: displayName, full_name: displayName },
    });
  } catch { }

  // 2. Sync to Supabase team_members table
  if (cleanEmail) {
    try {
      await supabase
        .from("team_members")
        .update({ name: displayName, updated_at: new Date().toISOString() })
        .eq("email", cleanEmail);
    } catch { }

    try {
      const { data: row } = await supabase
        .from("agency_settings")
        .select("settings")
        .eq("id", "team_members")
        .maybeSingle();

      if (row && row.settings && Array.isArray(row.settings.members)) {
        const updated = row.settings.members.map((m: any) =>
          m.email?.toLowerCase() === cleanEmail ? { ...m, name: displayName, updatedAt: new Date().toISOString() } : m
        );
        await supabase
          .from("agency_settings")
          .update({ settings: { members: updated }, updated_at: new Date().toISOString() })
          .eq("id", "team_members");
      }
    } catch { }
  }
}

/**
 * Sign out from all Supabase sessions
 */
export async function logout(): Promise<void> {
  setLocalAuthUser(null);
  await supabase.auth.signOut();
}

/**
 * Listens for auth state changes across Supabase
 */
export function onAuthStateChanged(callback: (user: AuthUser | null) => void): () => void {
  authListeners.add(callback);

  // 1. Initial check: Local session or Supabase session
  const local = getLocalAuthUser();
  if (local) {
    callback(local);
  }

  supabase.auth.getSession().then(({ data: { session } }) => {
    if (session?.user) {
      const u = mapSupabaseUser(session.user);
      setLocalAuthUser(u);
      callback(u);
    } else {
      // No real Supabase session: a leftover local-only (old email-code) login can't pass RLS, so drop it.
      if (local) localStorage.removeItem(LOCAL_AUTH_KEY);
      callback(null);
    }
  });

  const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
    if (session?.user) {
      const u = mapSupabaseUser(session.user);
      setLocalAuthUser(u);
      callback(u);
    } else {
      const currentLocal = getLocalAuthUser();
      if (!currentLocal) {
        callback(null);
      }
    }
  });

  return () => {
    authListeners.delete(callback);
    subscription.unsubscribe();
  };
}

/**
 * Dispatches an access request notification to all management administrators via ZeptoMail
 */
export async function notifyAccessRequest(req: { name: string; email: string; role: string }): Promise<void> {
  const recipients = [
    "user4@example.com",
    "user5@example.com",
    "user3@example.com",
    "user6@example.com",
    "user7@example.com",
  ];

  const htmlBody = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; padding: 24px; max-width: 580px; margin: 0 auto; border: 2px solid #111827; border-radius: 8px; background: #ffffff; color: #111827;">
      <div style="background-color: #ffc61a; padding: 14px 18px; border-radius: 6px; border: 2px solid #111827; margin-bottom: 20px;">
        <span style="font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px; color: #111827;">
          SpendFlow &bull; Access Approval Request
        </span>
        <h1 style="margin: 4px 0 0 0; font-size: 18px; font-weight: 800; text-transform: uppercase; color: #111827;">
          New Staff Access Request
        </h1>
      </div>

      <p style="font-size: 14px; color: #374151; margin: 0 0 16px 0;">
        A team member has requested access to the <strong>Example Agency Funds Tracker (SpendFlow)</strong> dashboard:
      </p>

      <div style="background-color: #f9fafb; border: 1.5px solid #111827; padding: 16px; border-radius: 6px; margin: 0 0 20px 0; font-size: 13px;">
        <div style="margin-bottom: 8px;"><strong>Full Name:</strong> ${req.name}</div>
        <div style="margin-bottom: 8px;"><strong>Work Email:</strong> <code style="background: #e5e7eb; padding: 2px 6px; border-radius: 4px;">${req.email}</code></div>
        <div style="margin-bottom: 8px;"><strong>Requested Role:</strong> <span style="background: #ffc61a; font-weight: 700; padding: 2px 8px; border-radius: 4px; border: 1px solid #111827;">${req.role}</span></div>
        <div><strong>Request Time:</strong> ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</div>
      </div>

      <p style="font-size: 13px; color: #374151; margin: 0 0 20px 0;">
        To review and approve this request, visit the <strong>Settings &gt; Team Members</strong> panel in the dashboard:
      </p>

      <div style="text-align: center; margin: 24px 0;">
        <a href="https://spendflow.example.com/settings" target="_blank" style="display: inline-block; background-color: #ffc61a; color: #111827; text-decoration: none; font-weight: 800; font-size: 13px; text-transform: uppercase; letter-spacing: 0.05em; padding: 12px 24px; border-radius: 6px; border: 2px solid #111827; box-shadow: 3px 3px 0px #111827;">
          Review &amp; Approve in Settings &rarr;
        </a>
      </div>

      <p style="font-size: 11px; color: #9ca3af; margin: 24px 0 0 0; text-align: center; border-top: 1px solid #e5e7eb; padding-top: 12px;">
        Example Agency Funds Tracker &bull; Automated Staff Access Controller
      </p>
    </div>
  `;

  await sendZeptoMailClient({
    to: recipients,
    subject: `🔔 Staff Access Request: ${req.name} (${req.role})`,
    htmlBody,
  });
}

/**
 * Dispatches an official invitation email to an invited team member via ZeptoMail
 */
export async function sendTeamInviteEmail(opts: {
  name: string;
  email: string;
  role: string;
  invitedBy?: string;
}): Promise<SendEmailResponse> {
  const loginUrl =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "https://spendflow.example.com";
  const inviter = opts.invitedBy || "Example Agency Management";

  const htmlBody = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; padding: 24px; max-width: 580px; margin: 0 auto; border: 2px solid #111827; border-radius: 12px; background-color: #ffffff; color: #111827;">
      <!-- Header Banner -->
      <div style="background-color: #ffc61a; padding: 18px 20px; border-radius: 8px; border: 2px solid #111827; margin-bottom: 24px; text-align: center;">
        <h1 style="margin: 0; font-size: 20px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; color: #111827;">
          Example Agency &bull; SpendFlow
        </h1>
        <p style="margin: 4px 0 0 0; font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.08em; color: #111827;">
          Funds Tracker &amp; Runway Management System
        </p>
      </div>

      <!-- Main Body -->
      <div style="padding: 0 4px;">
        <h2 style="font-size: 18px; font-weight: 700; margin: 0 0 12px 0; color: #111827;">
          Hello ${opts.name},
        </h2>
        <p style="font-size: 14px; line-height: 1.6; color: #374151; margin: 0 0 16px 0;">
          You have been granted official access to the <strong>Example Agency Funds Tracker</strong> dashboard by <strong>${inviter}</strong>.
        </p>

        <!-- Credentials / Role Box -->
        <div style="background-color: #f9fafb; border: 1.5px solid #111827; border-radius: 8px; padding: 16px; margin: 20px 0;">
          <div style="margin-bottom: 8px; font-size: 13px;">
            <span style="color: #6b7280; font-weight: 600; text-transform: uppercase; font-size: 11px; display: block;">Authorized Login Email</span>
            <strong style="color: #111827; font-size: 14px;">${opts.email}</strong>
          </div>
          <div style="margin-bottom: 8px; font-size: 13px;">
            <span style="color: #6b7280; font-weight: 600; text-transform: uppercase; font-size: 11px; display: block;">Assigned Role</span>
            <span style="display: inline-block; background-color: #ffc61a; border: 1px solid #111827; border-radius: 4px; padding: 2px 8px; font-weight: 700; font-size: 12px; color: #111827; margin-top: 2px;">
              ${opts.role}
            </span>
          </div>
          <div style="font-size: 13px;">
            <span style="color: #6b7280; font-weight: 600; text-transform: uppercase; font-size: 11px; display: block;">Access Status</span>
            <strong style="color: #15803d; font-size: 13px;">&bull; Active / Approved</strong>
          </div>
        </div>

        <p style="font-size: 14px; line-height: 1.6; color: #374151; margin: 0 0 24px 0;">
          You can now log in using your Google account associated with <strong>${opts.email}</strong> to monitor client ad spends, budget pacing, and runway metrics.
        </p>

        <!-- Call to action button -->
        <div style="text-align: center; margin: 28px 0;">
          <a href="${loginUrl}" target="_blank" style="display: inline-block; background-color: #ffc61a; color: #111827; text-decoration: none; font-weight: 800; font-size: 14px; text-transform: uppercase; letter-spacing: 0.05em; padding: 14px 28px; border-radius: 6px; border: 2px solid #111827; box-shadow: 3px 3px 0px #111827;">
            Log In to SpendFlow Dashboard &rarr;
          </a>
        </div>

        <p style="font-size: 12px; color: #6b7280; border-top: 1px solid #e5e7eb; padding-top: 16px; margin-top: 24px; text-align: center;">
          If you have any questions or require role adjustments, please contact your administrator.
        </p>
      </div>
    </div>
  `;

  return sendZeptoMailClient({
    to: [{ email: opts.email, name: opts.name }],
    subject: `🎉 You've been invited to Example Agency Funds Tracker (${opts.role})`,
    htmlBody,
  });
}

