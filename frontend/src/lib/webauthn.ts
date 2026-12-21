/**
 * WebAuthn (Passkeys / FIDO2) Helper Library for Example Agency Funds Tracker
 * Supports Touch ID, Face ID, Windows Hello, and Hardware Security Keys.
 */

export interface StoredPasskey {
  id: string; // Base64URL credential ID
  email: string;
  deviceName: string;
  createdAt: string;
}

const STORAGE_KEY = "dm_user_passkeys_v1";

export function isPasskeySupported(): boolean {
  try {
    return (
      typeof window !== "undefined" &&
      Boolean(window.isSecureContext) &&
      typeof window.PublicKeyCredential !== "undefined" &&
      typeof window.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable === "function"
    );
  } catch {
    return false;
  }
}

export function bufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window
    .btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function base64UrlToBuffer(base64url: string): ArrayBuffer {
  const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (base64.length % 4)) % 4;
  const padded = base64 + "=".repeat(padLen);
  const binary = window.atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Prompt user to create a Passkey (Touch ID, Face ID, Windows Hello)
 */
export async function createPasskeyCredential(
  email: string,
  displayName?: string
): Promise<{ credentialId: string; publicKey: string }> {
  if (!isPasskeySupported()) {
    throw new Error("Passkeys and WebAuthn are not supported on this browser or platform.");
  }

  const challenge = new Uint8Array(32);
  window.crypto.getRandomValues(challenge);

  const userIdBytes = new TextEncoder().encode(email.toLowerCase());

  // Detect platform name (e.g. Mac / iPhone / Windows)
  const isMac = navigator.userAgent.includes("Mac");
  const isMobile = /iPhone|iPad|Android/i.test(navigator.userAgent);
  const deviceName = isMobile
    ? "Mobile Biometric Key"
    : isMac
    ? "Mac Touch ID / Passkey"
    : "Windows Hello / Security Key";

  const createOptions: CredentialCreationOptions = {
    publicKey: {
      challenge,
      rp: {
        name: "Example Agency Funds Tracker",
        id: window.location.hostname === "localhost" ? "localhost" : window.location.hostname,
      },
      user: {
        id: userIdBytes,
        name: email.toLowerCase(),
        displayName: displayName || email.split("@")[0],
      },
      pubKeyCredParams: [
        { alg: -7, type: "public-key" }, // ES256 (P-256)
        { alg: -257, type: "public-key" }, // RS256
      ],
      authenticatorSelection: {
        authenticatorAttachment: "platform",
        userVerification: "preferred",
        requireResidentKey: false,
      },
      timeout: 60000,
      attestation: "none",
    },
  };

  const credential = (await navigator.credentials.create(createOptions)) as PublicKeyCredential | null;

  if (!credential) {
    throw new Error("Passkey creation was cancelled or failed.");
  }

  const credentialId = bufferToBase64Url(credential.rawId);
  const rawResponse = credential.response as AuthenticatorAttestationResponse;
  const publicKey = rawResponse.attestationObject
    ? bufferToBase64Url(rawResponse.attestationObject)
    : credentialId;

  // Save to local device storage
  saveDevicePasskey({
    id: credentialId,
    email: email.toLowerCase(),
    deviceName,
    createdAt: new Date().toISOString(),
  });

  return { credentialId, publicKey };
}

/**
 * Prompt user to authenticate using their Passkey (Touch ID, Face ID, Windows Hello)
 */
export async function getPasskeyCredential(
  allowedCredentialId?: string
): Promise<{ credentialId: string }> {
  if (!isPasskeySupported()) {
    throw new Error("Passkeys are not supported on this browser.");
  }

  const challenge = new Uint8Array(32);
  window.crypto.getRandomValues(challenge);

  const getOptions: CredentialRequestOptions = {
    publicKey: {
      challenge,
      rpId: window.location.hostname === "localhost" ? "localhost" : window.location.hostname,
      userVerification: "preferred",
      timeout: 60000,
    },
  };

  if (allowedCredentialId) {
    getOptions.publicKey!.allowCredentials = [
      {
        id: base64UrlToBuffer(allowedCredentialId),
        type: "public-key",
      },
    ];
  } else {
    // Try using any saved local passkeys
    const saved = getDevicePasskeys();
    if (saved.length > 0) {
      getOptions.publicKey!.allowCredentials = saved.map((p) => ({
        id: base64UrlToBuffer(p.id),
        type: "public-key",
      }));
    }
  }

  const assertion = (await navigator.credentials.get(getOptions)) as PublicKeyCredential | null;

  if (!assertion) {
    throw new Error("Passkey verification was cancelled.");
  }

  const credentialId = bufferToBase64Url(assertion.rawId);
  return { credentialId };
}

/**
 * Local device passkey storage utilities
 */
export function getDevicePasskeys(): StoredPasskey[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveDevicePasskey(passkey: StoredPasskey): void {
  try {
    const list = getDevicePasskeys().filter((p) => p.id !== passkey.id);
    list.unshift(passkey);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage error
  }
}

export function removeDevicePasskey(id: string): void {
  try {
    const list = getDevicePasskeys().filter((p) => p.id !== id);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

