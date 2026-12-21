import React, { useState } from "react";
import { UserPlus, X, Mail, User, Shield, CheckCircle2 } from "lucide-react";
import { saveTeamMember, TeamMember } from "../lib/supabase";
import { sendTeamInviteEmail } from "../lib/supabaseAuth";

interface InviteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onInvited?: (member: TeamMember) => void;
  currentUserEmail?: string;
}

const AVAILABLE_ROLES = [
  { value: "Pod Manager", label: "Pod Manager" },
  { value: "Account Manager", label: "Account Manager" },
  { value: "Performance Marketer", label: "Performance Marketer" },
  { value: "Performance Team Lead", label: "Performance Team Lead" },
];

export const InviteModal: React.FC<InviteModalProps> = ({
  isOpen,
  onClose,
  onInvited,
  currentUserEmail,
}) => {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("Account Manager");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();

    if (!trimmedName) {
      setError("Please provide the member's full name.");
      return;
    }

    if (!trimmedEmail || !trimmedEmail.includes("@") || !trimmedEmail.includes(".")) {
      setError("Please provide a valid email address.");
      return;
    }

    setIsSubmitting(true);
    try {
      const saved = await saveTeamMember({
        name: trimmedName,
        email: trimmedEmail,
        role,
        status: "active",
        invitedBy: currentUserEmail || "Administrator",
      });

      // Send official invitation email to the invited person
      let emailSent = false;
      try {
        const mailRes = await sendTeamInviteEmail({
          name: trimmedName,
          email: trimmedEmail,
          role,
          invitedBy: currentUserEmail || "Administrator",
        });
        emailSent = mailRes.success;
      } catch (mailErr) {
        console.warn("Could not dispatch invite email:", mailErr);
      }

      setSuccessMsg(
        emailSent
          ? `Invitation email sent and access granted for ${trimmedName} (${trimmedEmail})!`
          : `Access granted for ${trimmedName} (${trimmedEmail})!`
      );

      if (onInvited) {
        onInvited(saved);
      }

      setTimeout(() => {
        setName("");
        setEmail("");
        setRole("Account Manager");
        setSuccessMsg(null);
        onClose();
      }, 1600);
    } catch (err: any) {
      console.error("Invite error:", err);
      setError(err.message || "Failed to save invite.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-white border-2 border-ink shadow-[5px_5px_0px_#111827] rounded-lg max-w-md w-full p-6 relative"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          disabled={isSubmitting}
          className="absolute top-4 right-4 text-muted hover:text-ink p-1 rounded transition-colors"
          title="Close"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-start gap-3.5 mb-5">
          <div className="p-2.5 rounded-lg border-1.5 border-ink bg-brand shrink-0">
            <UserPlus className="w-6 h-6 text-ink" />
          </div>
          <div>
            <h2 className="text-xl font-bold tracking-2 text-ink">
              Invite Team Member
            </h2>
            <p className="text-xs font-normal text-sub mt-0.5">
              Grant dashboard and client budget management access.
            </p>
          </div>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-md bg-[#fef2f2] border-1.5 border-[#dc2626] text-xs font-semibold text-[#dc2626]">
            {error}
          </div>
        )}

        {successMsg && (
          <div className="mb-4 p-3 rounded-md bg-[#f0fdf4] border-1.5 border-[#15803d] text-xs font-semibold text-[#15803d] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Question 1: Name */}
          <div>
            <label className="form-label flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-sub" />
              <span>Full Name</span>
            </label>
            <input
              type="text"
              required
              placeholder="e.g. Rohit Mehta"
              value={name}
              onChange={(e) => setName(e.target.value.replace(/[^a-zA-Z\s\-'.]/g, ""))}
              maxLength={50}
              className="input-field"
              disabled={isSubmitting}
            />
          </div>

          {/* Question 2: Mail */}
          <div>
            <label className="form-label flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-sub" />
              <span>Google / Work Email</span>
            </label>
            <input
              type="email"
              required
              placeholder="e.g. user1@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="input-field"
              disabled={isSubmitting}
            />
            <p className="text-[11px] font-normal text-sub mt-1">
              User can directly log in with this Google email.
            </p>
          </div>

          {/* Question 3: Role */}
          <div>
            <label className="form-label flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-sub" />
              <span>Assigned Role</span>
            </label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="input-field bg-white font-medium cursor-pointer"
              disabled={isSubmitting}
            >
              {AVAILABLE_ROLES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>

          <div className="pt-2 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="btn-secondary text-xs py-2 px-3.5 text-center"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="btn-primary text-xs py-2 px-4 flex items-center justify-center gap-1.5 font-bold uppercase tracking-4"
            >
              <UserPlus className="w-4 h-4" />
              <span>{isSubmitting ? "Inviting..." : "Send Invite & Grant Access"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default InviteModal;

