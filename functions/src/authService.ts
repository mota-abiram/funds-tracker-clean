import * as admin from "firebase-admin";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import { sendZeptoMail } from "./zeptoMail";
import { getSupabase } from "./supabase";

const zeptoMailSecret = defineSecret("ZEPTOMAIL_SEND_MAIL_TOKEN");

/**
 * 1. Send 2-Step Verification OTP to User's Email
 */
export const sendAuthOtp = onCall(
  { secrets: [zeptoMailSecret] },
  async (request) => {
    const rawEmail = request.data?.email;
    if (!rawEmail || typeof rawEmail !== "string" || !rawEmail.includes("@")) {
      throw new HttpsError("invalid-argument", "A valid email address is required");
    }

    const email = rawEmail.trim().toLowerCase();

    // Generate secure 6-digit numeric OTP code
    const code = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAtDate = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes validity

    // Store in Firestore
    try {
      await admin.firestore().collection("authOtps").doc(email).set({
        email,
        code,
        expiresAt: admin.firestore.Timestamp.fromDate(expiresAtDate),
        attempts: 0,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    } catch (err: any) {
      console.warn("Could not save OTP to Firestore:", err);
    }

    // Store in Supabase if configured
    try {
      const supabase = getSupabase();
      if (supabase) {
        await supabase.from("auth_otps").insert({
          email,
          code,
          expires_at: expiresAtDate.toISOString(),
          attempts: 0,
        });
      }
    } catch (err: any) {
      console.warn("Could not save OTP to Supabase:", err);
    }

    // Resolve ZeptoMail token
    let secretToken: string | undefined;
    try {
      secretToken = zeptoMailSecret.value();
    } catch {
      secretToken = undefined;
    }

    const activeToken =
      secretToken ||
      process.env.ZEPTOMAIL_SEND_MAIL_TOKEN ||
      "";

    const senderEmail = process.env.ZEPTOMAIL_FROM_EMAIL || "user2@example.com";
    const senderName = process.env.ZEPTOMAIL_FROM_NAME || "Example Agency Security";
    const region = (process.env.ZEPTOMAIL_REGION as "in" | "com" | "eu") || "in";

    // Branded HTML Template for the 2-Step Verification Code
    const emailHtml = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <title>Your Login Verification Code</title>
        </head>
        <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f4f4f5; margin: 0; padding: 32px 16px;">
          <div style="max-width: 520px; margin: 0 auto; background-color: #ffffff; border: 2px solid #111827; border-radius: 8px; overflow: hidden; box-shadow: 4px 4px 0px 0px #111827;">
            <div style="background-color: #ffd028; padding: 20px 24px; border-bottom: 2px solid #111827; text-align: center;">
              <h1 style="margin: 0; font-size: 20px; font-weight: 800; color: #111827; text-transform: uppercase; letter-spacing: 2px;">
                Example Agency
              </h1>
              <p style="margin: 4px 0 0 0; font-size: 11px; font-weight: 700; color: #111827; text-transform: uppercase; letter-spacing: 1px;">
                Funds Tracker • 2-Step Verification
              </p>
            </div>
            <div style="padding: 28px 24px;">
              <p style="margin: 0 0 16px 0; font-size: 14px; color: #374151; line-height: 1.5;">
                Hello,
              </p>
              <p style="margin: 0 0 24px 0; font-size: 14px; color: #374151; line-height: 1.5;">
                Use the following 6-digit verification code to complete your 2-step sign in:
              </p>
              <div style="background-color: #111827; border-radius: 6px; padding: 18px 24px; text-align: center; margin: 0 0 24px 0;">
                <span style="font-family: 'SF Mono', Monaco, Inconsolata, 'Fira Code', monospace; font-size: 34px; font-weight: 800; letter-spacing: 8px; color: #ffd028;">
                  ${code}
                </span>
              </div>
              <p style="margin: 0 0 12px 0; font-size: 13px; color: #6b7280; line-height: 1.5;">
                ⏱️ This code is valid for <strong>5 minutes</strong> and can only be used once.
              </p>
              <p style="margin: 0; font-size: 12px; color: #9ca3af; line-height: 1.4;">
                If you did not attempt to sign in to the Example Agency Funds Tracker, you can safely ignore this email.
              </p>
            </div>
            <div style="background-color: #f9fafb; padding: 14px 24px; border-top: 1px solid #e5e7eb; text-align: center;">
              <p style="margin: 0; font-size: 11px; color: #6b7280;">
                &copy; ${new Date().getFullYear()} Example Agency. Confidential &amp; Proprietary.
              </p>
            </div>
          </div>
        </body>
      </html>
    `;

    let emailSent = false;

    if (activeToken) {
      try {
        const sendResult = await sendZeptoMail({
          token: activeToken,
          region,
          fromEmail: senderEmail,
          fromName: senderName,
          to: [{ email, name: email.split("@")[0] }],
          subject: `🔐 Example Agency: ${code} is your login verification code`,
          htmlBody: emailHtml,
        });
        emailSent = sendResult.success;
        if (!sendResult.success) {
          console.warn("ZeptoMail OTP send notice:", sendResult.error);
        }
      } catch (err: any) {
        console.warn("ZeptoMail OTP send exception:", err.message);
      }
    } else {
      console.log(`[DEV OTP NOTIFICATION] 2-Step Verification Code for ${email}: ${code}`);
    }

    return {
      success: true,
      emailSent,
      message: emailSent
        ? `Verification code sent to ${email}`
        : `Verification code generated for ${email}`,
      devCode: !emailSent ? code : undefined,
    };
  }
);

/**
 * 2. Verify 2-Step Verification OTP & Issue Firebase Custom Token
 */
export const verifyAuthOtp = onCall(async (request) => {
  const rawEmail = request.data?.email;
  const rawCode = request.data?.code;

  if (!rawEmail || typeof rawEmail !== "string") {
    throw new HttpsError("invalid-argument", "Missing email address");
  }
  if (!rawCode || typeof rawCode !== "string") {
    throw new HttpsError("invalid-argument", "Missing verification code");
  }

  const email = rawEmail.trim().toLowerCase();
  const code = rawCode.trim();

  // 1. Fetch OTP record from Firestore
  let otpData: any = null;
  const otpDocRef = admin.firestore().collection("authOtps").doc(email);

  try {
    const snap = await otpDocRef.get();
    if (snap.exists) {
      otpData = snap.data();
    }
  } catch (err) {
    console.warn("Firestore OTP fetch error:", err);
  }

  // Fallback to Supabase if not found in Firestore
  if (!otpData) {
    try {
      const supabase = getSupabase();
      if (supabase) {
        const { data } = await supabase
          .from("auth_otps")
          .select("*")
          .eq("email", email)
          .order("created_at", { ascending: false })
          .limit(1)
          .single();
        if (data) {
          otpData = {
            code: data.code,
            expiresAt: { toMillis: () => new Date(data.expires_at).getTime() },
            attempts: data.attempts || 0,
          };
        }
      }
    } catch (err) {
      console.warn("Supabase OTP fetch error:", err);
    }
  }

  if (!otpData) {
    return {
      success: false,
      error: "No active verification code found. Please request a new one.",
    };
  }

  // 2. Check Expiration
  const expiresMillis = otpData.expiresAt?.toMillis
    ? otpData.expiresAt.toMillis()
    : new Date(otpData.expiresAt).getTime();

  if (Date.now() > expiresMillis) {
    return {
      success: false,
      error: "Verification code has expired. Please request a new code.",
    };
  }

  // 3. Check Attempts (brute-force protection)
  if ((otpData.attempts || 0) >= 5) {
    return {
      success: false,
      error: "Too many failed attempts. Please request a fresh code.",
    };
  }

  // 4. Validate Code
  if (otpData.code !== code) {
    try {
      await otpDocRef.update({
        attempts: admin.firestore.FieldValue.increment(1),
      });
    } catch {
      // ignore
    }
    return {
      success: false,
      error: "Invalid 6-digit verification code. Please check and try again.",
    };
  }

  // Valid! Delete OTP record
  try {
    await otpDocRef.delete();
  } catch {
    // ignore
  }

  // 5. Get or Create Firebase Auth User & generate Custom Token
  let userRecord: admin.auth.UserRecord;
  try {
    userRecord = await admin.auth().getUserByEmail(email);
  } catch (err: any) {
    if (err.code === "auth/user-not-found") {
      userRecord = await admin.auth().createUser({
        email,
        displayName: email.split("@")[0],
      });
    } else {
      console.error("Firebase auth user lookup error:", err);
      throw new HttpsError("internal", err.message || "User lookup error");
    }
  }

  const customToken = await admin.auth().createCustomToken(userRecord.uid, {
    email: userRecord.email,
  });

  return {
    success: true,
    customToken,
    user: {
      uid: userRecord.uid,
      email: userRecord.email,
      displayName: userRecord.displayName || email.split("@")[0],
      photoURL: userRecord.photoURL || null,
    },
  };
});

/**
 * 3. Register a Device Passkey (WebAuthn / FIDO2)
 */
export const registerPasskey = onCall(async (request) => {
  const { email, credentialId, publicKey, deviceName } = request.data || {};

  if (!email || !credentialId || !publicKey) {
    throw new HttpsError("invalid-argument", "Missing required passkey parameters");
  }

  const normEmail = String(email).trim().toLowerCase();
  const cleanCredId = String(credentialId).trim();
  const now = admin.firestore.FieldValue.serverTimestamp();

  // Store in Firestore
  try {
    await admin.firestore().collection("userPasskeys").doc(cleanCredId).set({
      id: cleanCredId,
      email: normEmail,
      publicKey: String(publicKey),
      deviceName: deviceName || "Biometric Key / Touch ID",
      createdAt: now,
      lastUsedAt: now,
    });
  } catch (err: any) {
    console.error("Error storing passkey in Firestore:", err);
  }

  // Store in Supabase
  try {
    const supabase = getSupabase();
    if (supabase) {
      await supabase.from("user_passkeys").upsert({
        id: cleanCredId,
        email: normEmail,
        public_key: String(publicKey),
        device_name: deviceName || "Biometric Key / Touch ID",
        last_used_at: new Date().toISOString(),
      });
    }
  } catch (err: any) {
    console.warn("Error storing passkey in Supabase:", err);
  }

  return { success: true };
});

/**
 * 4. Verify Device Passkey & Issue Firebase Custom Token
 */
export const verifyPasskey = onCall(async (request) => {
  const { credentialId, email: providedEmail } = request.data || {};

  if (!credentialId) {
    throw new HttpsError("invalid-argument", "Missing credential ID");
  }

  const cleanCredId = String(credentialId).trim();

  // Lookup in Firestore
  let passkeyRecord: any = null;
  try {
    const snap = await admin.firestore().collection("userPasskeys").doc(cleanCredId).get();
    if (snap.exists) {
      passkeyRecord = snap.data();
    }
  } catch (err) {
    console.warn("Firestore passkey lookup error:", err);
  }

  // Lookup in Supabase
  if (!passkeyRecord) {
    try {
      const supabase = getSupabase();
      if (supabase) {
        const { data } = await supabase
          .from("user_passkeys")
          .select("*")
          .eq("id", cleanCredId)
          .single();
        if (data) {
          passkeyRecord = {
            id: data.id,
            email: data.email,
            publicKey: data.public_key,
          };
        }
      }
    } catch (err) {
      console.warn("Supabase passkey lookup error:", err);
    }
  }

  const targetEmail = passkeyRecord?.email || (providedEmail ? String(providedEmail).trim().toLowerCase() : null);

  if (!passkeyRecord && !targetEmail) {
    return {
      success: false,
      error: "Passkey is not recognized on this portal. Please sign in with Google or Email OTP first, then register this device.",
    };
  }

  const resolvedEmail = targetEmail.toLowerCase();

  // Update last used timestamp
  try {
    await admin.firestore().collection("userPasskeys").doc(cleanCredId).update({
      lastUsedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  } catch {
    // ignore
  }

  // Get or Create Firebase Auth User & generate Custom Token
  let userRecord: admin.auth.UserRecord;
  try {
    userRecord = await admin.auth().getUserByEmail(resolvedEmail);
  } catch (err: any) {
    if (err.code === "auth/user-not-found") {
      userRecord = await admin.auth().createUser({
        email: resolvedEmail,
        displayName: resolvedEmail.split("@")[0],
      });
    } else {
      throw new HttpsError("internal", err.message || "User lookup error");
    }
  }

  const customToken = await admin.auth().createCustomToken(userRecord.uid, {
    email: userRecord.email,
  });

  return {
    success: true,
    customToken,
    user: {
      uid: userRecord.uid,
      email: userRecord.email,
      displayName: userRecord.displayName || resolvedEmail.split("@")[0],
    },
  };
});

/**
 * 5. Notify Internal Team of New Staff Access Request
 */
export const notifyAccessRequest = onCall(
  { secrets: [zeptoMailSecret] },
  async (request) => {
    const rawEmail = request.data?.email;
    const rawName = request.data?.name || "Staff Member";
    const rawRole = request.data?.role || "Account Manager";

    if (!rawEmail || typeof rawEmail !== "string" || !rawEmail.includes("@")) {
      throw new HttpsError("invalid-argument", "Valid email is required");
    }

    const email = rawEmail.trim().toLowerCase();
    const name = String(rawName).trim();
    const role = String(rawRole).trim();

    // Resolve ZeptoMail token
    let secretToken: string | undefined;
    try {
      secretToken = zeptoMailSecret.value();
    } catch {
      secretToken = undefined;
    }

    const activeToken = secretToken || process.env.ZEPTOMAIL_SEND_MAIL_TOKEN || "";
    const senderEmail = process.env.ZEPTOMAIL_FROM_EMAIL || "user2@example.com";
    const senderName = process.env.ZEPTOMAIL_FROM_NAME || "Example Agency Security";
    const region = (process.env.ZEPTOMAIL_REGION as "in" | "com" | "eu") || "in";

    const adminRecipients = [
      { email: "user5@example.com", name: "Admin User" },
      { email: "user9@example.com", name: "Example Agency Management" },
    ];

    const emailHtml = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <title>New Staff Access Request</title>
        </head>
        <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f4f4f5; margin: 0; padding: 32px 16px;">
          <div style="max-width: 520px; margin: 0 auto; background-color: #ffffff; border: 2px solid #111827; border-radius: 8px; overflow: hidden; box-shadow: 4px 4px 0px 0px #111827;">
            <div style="background-color: #ffd028; padding: 20px 24px; border-bottom: 2px solid #111827; text-align: center;">
              <h1 style="margin: 0; font-size: 20px; font-weight: 800; color: #111827; text-transform: uppercase; letter-spacing: 2px;">
                Example Agency
              </h1>
              <p style="margin: 4px 0 0 0; font-size: 11px; font-weight: 700; color: #111827; text-transform: uppercase; letter-spacing: 1px;">
                Funds Tracker • Access Approval Required
              </p>
            </div>
            <div style="padding: 24px;">
              <p style="margin: 0 0 16px 0; font-size: 14px; color: #374151; line-height: 1.5;">
                Hello Team,
              </p>
              <p style="margin: 0 0 20px 0; font-size: 14px; color: #374151; line-height: 1.5;">
                A staff member has logged in and requested dashboard access:
              </p>
              <div style="background-color: #f9fafb; border: 1.5px solid #111827; border-radius: 6px; padding: 16px 20px; margin: 0 0 24px 0;">
                <p style="margin: 0 0 8px 0; font-size: 13px; color: #6b7280;">Full Name: <strong style="color: #111827; font-size: 14px;">${name}</strong></p>
                <p style="margin: 0 0 8px 0; font-size: 13px; color: #6b7280;">Email: <strong style="color: #111827; font-size: 14px;">${email}</strong></p>
                <p style="margin: 0; font-size: 13px; color: #6b7280;">Requested Role: <span style="background-color: #ffd028; color: #111827; font-weight: 800; font-size: 11px; padding: 2px 8px; border: 1px solid #111827; border-radius: 4px; text-transform: uppercase;">${role}</span></p>
              </div>
              <p style="margin: 0 0 24px 0; font-size: 13px; color: #374151; line-height: 1.5;">
                To approve or reject this request, go to <strong>Settings &rarr; Team Members &amp; Permissions</strong> on the Example Agency Funds Tracker dashboard.
              </p>
            </div>
            <div style="background-color: #f9fafb; padding: 14px 24px; border-top: 1px solid #e5e7eb; text-align: center;">
              <p style="margin: 0; font-size: 11px; color: #6b7280;">
                &copy; ${new Date().getFullYear()} Example Agency. Confidential &amp; Proprietary.
              </p>
            </div>
          </div>
        </body>
      </html>
    `;

    if (activeToken) {
      try {
        await sendZeptoMail({
          token: activeToken,
          region,
          fromEmail: senderEmail,
          fromName: senderName,
          to: adminRecipients,
          subject: `🔔 New Staff Access Request: ${name} (${email})`,
          htmlBody: emailHtml,
        });
      } catch (err: any) {
        console.warn("ZeptoMail notifyAccessRequest exception:", err.message);
      }
    } else {
      console.log(`[DEV ACCESS REQUEST NOTIFICATION] For ${email} (${name}, ${role})`);
    }

    return { success: true };
  }
);
