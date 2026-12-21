import React, { useState, useEffect } from "react";
import { AuthUser, updateProfileName, updateUserPassword, sendPasswordResetEmail } from "../lib/supabaseAuth";
import { TeamMember } from "../lib/supabase";
import {
  X,
  User as UserIcon,
  Mail,
  Shield,
  Check,
  Save,
  Globe,
  Sliders,
  Lock,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
} from "lucide-react";

interface AccountSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: AuthUser | null;
  userMember?: TeamMember;
}

export const AccountSettingsModal: React.FC<AccountSettingsModalProps> = ({
  isOpen,
  onClose,
  user,
  userMember,
}) => {
  const [displayName, setDisplayName] = useState(user?.displayName || "");
  const [isUpdatingName, setIsUpdatingName] = useState(false);
  const [nameSavedSuccess, setNameSavedSuccess] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  // Add / Update Password states
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSettingPassword, setIsSettingPassword] = useState(false);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  // Basic Account Preferences (persisted locally)
  const [emailAlerts, setEmailAlerts] = useState<boolean>(() => {
    const saved = localStorage.getItem("dm_pref_email_alerts");
    return saved !== null ? saved === "true" : true;
  });
  const [dailyDigest, setDailyDigest] = useState<boolean>(() => {
    const saved = localStorage.getItem("dm_pref_daily_digest");
    return saved !== null ? saved === "true" : true;
  });
  const [currency, setCurrency] = useState<string>(() => {
    return localStorage.getItem("dm_pref_currency") || "INR";
  });
  const [numberFormat, setNumberFormat] = useState<string>(() => {
    return localStorage.getItem("dm_pref_number_format") || "inr_lakhs";
  });
  const [prefsSaved, setPrefsSaved] = useState(false);

  useEffect(() => {
    if (user?.displayName) {
      setDisplayName(user.displayName);
    }
  }, [user]);

  if (!isOpen) return null;

  const handleSaveProfileName = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = displayName.trim();
    if (!trimmed) {
      setNameError("Display name is required.");
      return;
    }

    // Require character-only limitation: alphabetic characters, spaces, hyphens, periods
    if (!/^[a-zA-Z\s\-'.]+$/.test(trimmed)) {
      setNameError("Display name can only contain alphabetic characters (no numbers or special symbols).");
      return;
    }

    const letters = trimmed.match(/[a-zA-Z]/g) || [];
    if (letters.length < 2) {
      setNameError("Display name must contain at least 2 alphabetic letters.");
      return;
    }

    if (trimmed.length > 50) {
      setNameError("Display name cannot exceed 50 characters.");
      return;
    }

    setNameError(null);
    setIsUpdatingName(true);
    setNameSavedSuccess(false);
    try {
      await updateProfileName(trimmed, user?.email || undefined);
      setNameSavedSuccess(true);
      setTimeout(() => setNameSavedSuccess(false), 3000);
    } catch (err) {
      console.error("Failed to update profile name:", err);
      setNameError("Failed to update profile name. Please try again.");
    } finally {
      setIsUpdatingName(false);
    }
  };

  const handleSetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    if (newPassword.length < 6) {
      setPasswordError("Password must be at least 6 characters long.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("Passwords do not match. Please re-enter.");
      return;
    }

    setIsSettingPassword(true);
    setPasswordError(null);
    setPasswordSuccess(null);

    try {
      await updateUserPassword(newPassword, user?.email || undefined);
      setPasswordSuccess("Password saved successfully! You can use this password to sign in next time.");
      setNewPassword("");
      setConfirmPassword("");
      setTimeout(() => setPasswordSuccess(null), 4000);
    } catch (err: any) {
      console.error("Failed to update password:", err);
      setPasswordError(err.message || "Failed to set password. Please try again.");
    } finally {
      setIsSettingPassword(false);
    }
  };

  const handleSendPasswordLink = async () => {
    if (!user?.email) return;
    setIsSettingPassword(true);
    setPasswordError(null);
    setPasswordSuccess(null);
    try {
      await sendPasswordResetEmail(user.email);
      setPasswordSuccess(`Password assistance email sent to ${user.email}!`);
      setTimeout(() => setPasswordSuccess(null), 4000);
    } catch (err: any) {
      setPasswordError(err.message || "Failed to send password assistance email.");
    } finally {
      setIsSettingPassword(false);
    }
  };

  const handleSavePreferences = () => {
    localStorage.setItem("dm_pref_email_alerts", String(emailAlerts));
    localStorage.setItem("dm_pref_daily_digest", String(dailyDigest));
    localStorage.setItem("dm_pref_currency", currency);
    localStorage.setItem("dm_pref_number_format", numberFormat);
    setPrefsSaved(true);
    setTimeout(() => setPrefsSaved(false), 3000);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-white border-2 border-ink rounded-2xl w-full max-w-lg shadow-[6px_6px_0px_#111827] overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="bg-brand border-b-2 border-ink p-4 sm:p-5 flex justify-between items-center shrink-0">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-full border-1.5 border-ink bg-white flex items-center justify-center font-bold text-ink shadow-[1px_1px_0px_#111827]">
              {user?.photoURL ? (
                <img
                  src={user.photoURL}
                  alt="Profile"
                  className="w-full h-full rounded-full object-cover"
                />
              ) : (
                <UserIcon className="w-5 h-5 text-ink" />
              )}
            </div>
            <div>
              <h2 className="text-base font-extrabold uppercase tracking-tight text-ink leading-tight">
                Account Settings
              </h2>
              <p className="text-xs font-semibold text-ink/80">
                Personal profile, password &amp; basic preferences
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-white border-1.5 border-ink flex items-center justify-center hover:bg-danger hover:text-white transition-colors shadow-[1px_1px_0px_#111827] cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4 stroke-[2.5]" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-6">
          {/* Profile Name Form */}
          <form onSubmit={handleSaveProfileName} className="space-y-4">
            <div className="flex items-center space-x-2 border-b-1.5 border-line pb-2">
              <UserIcon className="w-4 h-4 text-ink" />
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-ink">
                Profile Information
              </h3>
            </div>

            <div>
              <label className="text-[11px] font-bold text-ink uppercase tracking-wider block mb-1.5">
                Display Name (Characters Only)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => {
                    const rawVal = e.target.value;
                    // Strict character limitation: letters, spaces, hyphens, apostrophes, and periods only
                    const filtered = rawVal.replace(/[^a-zA-Z\s\-'.]/g, "");
                    setDisplayName(filtered);
                    if (rawVal !== filtered) {
                      setNameError("Numbers and special symbols are not allowed in display name.");
                    } else if (nameError) {
                      setNameError(null);
                    }
                  }}
                  maxLength={50}
                  placeholder="e.g. Rahul Sharma"
                  className="flex-1 px-3 py-2 text-xs font-semibold bg-off border-1.5 border-ink rounded-lg focus:outline-none focus:bg-white focus:shadow-[2px_2px_0px_#111827] transition-all"
                />
                <button
                  type="submit"
                  disabled={isUpdatingName || !displayName.trim() || (displayName.match(/[a-zA-Z]/g) || []).length < 2}
                  className="px-3.5 py-2 bg-brand border-1.5 border-ink rounded-lg text-xs font-bold uppercase tracking-wider hover:brightness-95 disabled:opacity-50 transition-all shadow-[2px_2px_0px_#111827] flex items-center space-x-1.5 cursor-pointer shrink-0"
                >
                  {nameSavedSuccess ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-green-700 stroke-[3]" />
                      <span>Saved</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-3.5 h-3.5" />
                      <span>{isUpdatingName ? "Saving..." : "Save"}</span>
                    </>
                  )}
                </button>
              </div>
              {nameError && (
                <p className="text-[11px] font-bold text-danger mt-1.5 animate-in fade-in flex items-center gap-1">
                  <span>{nameError}</span>
                </p>
              )}
            </div>

            {/* Email (Read Only) */}
            <div>
              <label className="text-[11px] font-bold text-ink uppercase tracking-wider block mb-1.5">
                Email Address
              </label>
              <div className="flex items-center space-x-2 px-3 py-2 bg-off border-1.5 border-line rounded-lg text-xs font-semibold text-sub">
                <Mail className="w-4 h-4 text-sub shrink-0" />
                <span className="truncate">{user?.email || "No email"}</span>
                <span className="ml-auto text-[10px] font-bold uppercase tracking-wider text-green-700 bg-green-50 border border-green-600 px-1.5 py-0.5 rounded">
                  Verified
                </span>
              </div>
            </div>

            {/* Assigned Role & Workspace */}
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <label className="text-[10px] font-bold text-sub uppercase tracking-wider block mb-1">
                  Assigned Role
                </label>
                <div className="flex items-center space-x-1.5 px-2.5 py-1.5 bg-off border-1.5 border-line rounded-lg text-xs font-bold text-ink">
                  <Shield className="w-3.5 h-3.5 text-ink shrink-0" />
                  <span className="truncate">{userMember?.role || "Staff Member"}</span>
                </div>
              </div>
              <div>
                <label className="text-[10px] font-bold text-sub uppercase tracking-wider block mb-1">
                  Organization
                </label>
                <div className="flex items-center space-x-1.5 px-2.5 py-1.5 bg-off border-1.5 border-line rounded-lg text-xs font-bold text-ink">
                  <Globe className="w-3.5 h-3.5 text-ink shrink-0" />
                  <span className="truncate">Example Agency</span>
                </div>
              </div>
            </div>
          </form>

          {/* ── Add / Create Account Password Section ────────────────────────────── */}
          <div className="space-y-4 pt-2">
            <div className="flex items-center justify-between border-b-1.5 border-line pb-2">
              <div className="flex items-center space-x-2">
                <Lock className="w-4 h-4 text-ink" />
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-ink">
                  Account Password
                </h3>
              </div>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-brand border border-ink text-ink">
                Sign-In Password
              </span>
            </div>

            <p className="text-xs text-sub leading-relaxed -mt-2">
              Create a password for your account so you can sign in directly using email &amp; password next time.
            </p>

            {passwordError && (
              <div className="p-2.5 rounded-lg bg-[#fef2f2] border-1.5 border-danger text-danger text-xs font-semibold">
                {passwordError}
              </div>
            )}

            {passwordSuccess && (
              <div className="p-2.5 rounded-lg bg-[#f0fdf4] border-1.5 border-[#15803d] text-[#15803d] text-xs font-semibold flex items-center gap-2">
                <Check className="w-4 h-4 text-[#15803d] shrink-0" />
                <span>{passwordSuccess}</span>
              </div>
            )}

            <form onSubmit={handleSetPassword} className="space-y-3 bg-off p-3.5 rounded-xl border-1.5 border-line">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-ink uppercase tracking-wider block mb-1">
                    New Password
                  </label>
                  <div className="relative flex items-center">
                    <input
                      type={showPassword ? "text" : "password"}
                      placeholder="Min 6 characters"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full px-3 py-2 pr-8 text-xs font-semibold bg-white border-1.5 border-ink rounded-lg focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-2 text-sub hover:text-ink cursor-pointer p-0.5"
                      aria-label="Toggle password visibility"
                    >
                      {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-ink uppercase tracking-wider block mb-1">
                    Confirm Password
                  </label>
                  <input
                    type={showPassword ? "text" : "password"}
                    placeholder="Confirm new password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-semibold bg-white border-1.5 border-ink rounded-lg focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleSendPasswordLink}
                  disabled={isSettingPassword}
                  className="text-[11px] font-bold text-sub hover:text-ink underline cursor-pointer"
                >
                  Send password setup link to email
                </button>

                <button
                  type="submit"
                  disabled={isSettingPassword || !newPassword}
                  className="px-4 py-2 bg-brand border-1.5 border-ink rounded-lg text-xs font-bold uppercase tracking-wider text-ink hover:brightness-95 disabled:opacity-50 transition-all shadow-[2px_2px_0px_#111827] flex items-center space-x-1.5 cursor-pointer ml-auto"
                >
                  {isSettingPassword ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>Save Password</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>

          {/* Basic Preferences Section */}
          <div className="space-y-4 pt-2">
            <div className="flex items-center space-x-2 border-b-1.5 border-line pb-2">
              <Sliders className="w-4 h-4 text-ink" />
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-ink">
                Basic Preferences
              </h3>
            </div>

            {/* Notification Toggles */}
            <div className="space-y-3 bg-off p-3.5 rounded-xl border-1.5 border-line">
              <label className="flex items-center justify-between cursor-pointer">
                <div className="pr-4">
                  <span className="text-xs font-bold text-ink block">
                    Email Alert Notifications
                  </span>
                  <span className="text-[11px] text-sub block">
                    Receive urgent balance alerts when ad funds are low
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={emailAlerts}
                  onChange={(e) => setEmailAlerts(e.target.checked)}
                  className="w-4 h-4 accent-brand border-1.5 border-ink rounded cursor-pointer"
                />
              </label>

              <div className="border-t border-line/60" />

              <label className="flex items-center justify-between cursor-pointer">
                <div className="pr-4">
                  <span className="text-xs font-bold text-ink block">
                    Daily Spend Digest
                  </span>
                  <span className="text-[11px] text-sub block">
                    Receive morning email summaries of active campaign spend
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={dailyDigest}
                  onChange={(e) => setDailyDigest(e.target.checked)}
                  className="w-4 h-4 accent-brand border-1.5 border-ink rounded cursor-pointer"
                />
              </label>
            </div>

            {/* Regional & Format Settings */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-bold text-ink uppercase tracking-wider block mb-1">
                  Default Currency
                </label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-semibold bg-off border-1.5 border-ink rounded-lg focus:outline-none focus:bg-white cursor-pointer"
                >
                  <option value="INR">INR (₹) - Indian Rupee</option>
                  <option value="USD">USD ($) - US Dollar</option>
                  <option value="EUR">EUR (€) - Euro</option>
                  <option value="GBP">GBP (£) - British Pound</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-bold text-ink uppercase tracking-wider block mb-1">
                  Number Format
                </label>
                <select
                  value={numberFormat}
                  onChange={(e) => setNumberFormat(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-semibold bg-off border-1.5 border-ink rounded-lg focus:outline-none focus:bg-white cursor-pointer"
                >
                  <option value="inr_lakhs">Indian (₹1.50 Lakh / Cr)</option>
                  <option value="standard">Standard (150,000 / 1.5M)</option>
                </select>
              </div>
            </div>

            {/* Save Preferences Button */}
            <div className="pt-2 flex items-center justify-end">
              <button
                type="button"
                onClick={handleSavePreferences}
                className="px-4 py-2 bg-ink text-white hover:bg-ink/90 border-1.5 border-ink rounded-lg text-xs font-bold uppercase tracking-wider transition-all shadow-[2px_2px_0px_#111827] flex items-center space-x-1.5 cursor-pointer"
              >
                {prefsSaved ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-brand stroke-[3]" />
                    <span>Preferences Saved!</span>
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Preferences</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="bg-off border-t-1.5 border-line p-3.5 px-5 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 bg-white border-1.5 border-ink rounded-lg text-xs font-bold uppercase tracking-wider hover:bg-brand transition-all shadow-[1px_1px_0px_#111827] cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

export default AccountSettingsModal;
