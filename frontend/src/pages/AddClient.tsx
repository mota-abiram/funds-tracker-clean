import React, { useState, useEffect } from "react";
import { useNavigate, useSearchParams, useLocation, Link, useOutletContext } from "react-router-dom";
import {
  ArrowLeft,
  Building2,
  Globe2,
  Mail,
  MessageCircle,
  CheckCircle2,
  Save,
  Sparkles,
  Lock,
  Unlock,
  Shield,
  ShieldAlert,
  Calendar,
  Eye,
  EyeOff,
} from "lucide-react";
import { useClients, Client, AlertContacts, ALERT_ROLES } from "../hooks/useClients";
import { normalizePhone, formatPhone } from "../lib/phone";
import { SavedContact, loadContacts, saveContacts } from "../lib/contacts";
import ContactSelect from "../components/ContactSelect";
import {
  saveSupabaseClient,
  updateSupabaseClient,
} from "../lib/supabase";
import { useTeam } from "../hooks/useTeam";
import { getLocalAuthUser } from "../lib/supabaseAuth";

const EMPTY_CONTACTS: Record<keyof AlertContacts, string> = {
  podManager: "",
  accountManager: "",
  performanceMarketer: "",
  performanceTeamLead: "",
};

export const AddClient: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const editId = searchParams.get("id") || searchParams.get("edit");
  const fromParam = searchParams.get("from");
  const returnToState = (location.state as any)?.returnTo;

  const { clients, loading: clientsLoading } = useClients();
  const outletCtx = useOutletContext<{ user?: any; userMember?: any }>() || {};
  const { members } = useTeam();
  const localUser = getLocalAuthUser();
  const currentUser = outletCtx.user || localUser;
  const currentUserEmail = (currentUser?.email || "").toLowerCase();
  const memberFromTeam = members.find((m) => m.email?.toLowerCase() === currentUserEmail);
  const userMember = memberFromTeam || outletCtx.userMember;

  // Strict role enforcement: Account Manager, Pod Manager, and Automation must NEVER have edit access.
  // No email bypasses — if a user's role is Automation, Account Manager, or Pod Manager, edit access is completely revoked.
  // All other roles (Performance Marketer, PPC, PPC Lead, Management, Executive, Admin) have editing access.
  // Role-based restrictions removed: every signed-in user has full edit access.
  const isDeniedRole = false;

  const canEditConnections = !isDeniedRole;

  // Form states
  const [name, setName] = useState("");
  const [googleAdsCustomerId, setGoogleAdsCustomerId] = useState("");
  const [metaAdAccountIdsRaw, setMetaAdAccountIdsRaw] = useState("");
  const [metaAccessTokenRaw, setMetaAccessTokenRaw] = useState("");
  const [showMetaToken, setShowMetaToken] = useState(false);
  const [alertThresholdDays, setAlertThresholdDays] = useState(10);
  const [lowBalanceThreshold, setLowBalanceThreshold] = useState(5);
  const [clientEmailsRaw, setClientEmailsRaw] = useState("");
  const [contacts, setContacts] = useState<Record<keyof AlertContacts, string>>({
    ...EMPTY_CONTACTS,
  });
  const [contactErrors, setContactErrors] = useState<
    Partial<Record<keyof AlertContacts, string>>
  >({});
  const [editingClient, setEditingClient] = useState<Client | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Determine back navigation target dynamically based on where user came from
  const getBackDestination = () => {
    if (returnToState) return returnToState;
    if (fromParam === "settings") return "/settings";
    if (editingClient) return `/clients/${editingClient.slug || editingClient.id}`;
    return "/";
  };

  const handleBack = () => {
    navigate(getBackDestination());
  };

  // If editing an existing client, prefill the form
  useEffect(() => {
    if (editId && clients.length > 0) {
      const found = clients.find((c) => c.id === editId);
      if (found) {
        setEditingClient(found);
        setName(found.name);
        setGoogleAdsCustomerId(found.googleAdsCustomerId || "");
        setMetaAdAccountIdsRaw(
          found.metaAdAccountIds ? found.metaAdAccountIds.join(", ") : ""
        );
        setMetaAccessTokenRaw(found.metaAccessToken || "");
        setClientEmailsRaw((found.clientEmails || []).join(", "));
        setAlertThresholdDays(found.alertThresholdDays || 10);
        setLowBalanceThreshold(found.lowBalanceThreshold ?? 5);
        setContacts({
          podManager: found.alertContacts?.podManager || "",
          accountManager: found.alertContacts?.accountManager || "",
          performanceMarketer: found.alertContacts?.performanceMarketer || "",
          performanceTeamLead: found.alertContacts?.performanceTeamLead || "",
        });
      }
    }
  }, [editId, clients]);

  // Saved contact directory (agency_settings). First load seeds it from numbers already used on clients.
  const [savedContacts, setSavedContacts] = useState<SavedContact[]>([]);
  const [contactsLoaded, setContactsLoaded] = useState(false);
  useEffect(() => {
    if (contactsLoaded || clientsLoading) return;
    loadContacts()
      .then((stored) => {
        if (stored) return setSavedContacts(stored);
        const seen = new Map<string, SavedContact>();
        for (const c of clients) {
          for (const { key, label } of ALERT_ROLES) {
            const n = c.alertContacts?.[key];
            if (n && !seen.has(n)) seen.set(n, { id: crypto.randomUUID(), name: `${label} · ${c.name}`, phone: n });
          }
        }
        setSavedContacts([...seen.values()]);
      })
      .catch((e) => console.warn("Could not load saved contacts:", e))
      .finally(() => setContactsLoaded(true));
  }, [clients, clientsLoading, contactsLoaded]);

  const updateContacts = async (next: SavedContact[]) => {
    await saveContacts(next);
    setSavedContacts(next);
  };
  const addContact = (role: string) => (name: string, phone: string) =>
    updateContacts([...savedContacts.filter((c) => !(c.phone === phone && c.role === role)), { id: crypto.randomUUID(), name, phone, role }]);
  const deleteContact = (c: SavedContact) => updateContacts(savedContacts.filter((x) => x.id !== c.id));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setErrorMsg("Please enter a client name.");
      return;
    }

    // Validate filled-in phone numbers
    const errors: Partial<Record<keyof AlertContacts, string>> = {};
    const alertContacts: AlertContacts = {};
    for (const { key, label } of ALERT_ROLES) {
      const raw = contacts[key].trim();
      if (!raw) continue;
      const normalized = normalizePhone(raw);
      if (!normalized) {
        errors[key] = `${label}: not a valid Indian mobile number`;
        continue;
      }
      alertContacts[key] = normalized;
    }

    if (Object.keys(errors).length > 0) {
      setContactErrors(errors);
      setErrorMsg("Please correct the phone number formatting errors below.");
      return;
    }
    setContactErrors({});
    setErrorMsg(null);
    setIsSubmitting(true);

    const slug = name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");

    const metaAdAccountIds = metaAdAccountIdsRaw
      .split(",")
      .map((id) => id.trim())
      .filter((id) => id.length > 0);

    const clientEmails = clientEmailsRaw
      .split(",")
      .map((em) => em.trim().toLowerCase())
      .filter((em) => em.includes("@"));

    // Only allow updating ad platform credentials if user has PPC or Admin permission
    const finalGoogleId = canEditConnections
      ? googleAdsCustomerId.replace(/-/g, "").trim()
      : editingClient
      ? editingClient.googleAdsCustomerId || ""
      : googleAdsCustomerId.replace(/-/g, "").trim();

    const finalMetaAdAccountIds = canEditConnections
      ? metaAdAccountIds
      : editingClient
      ? editingClient.metaAdAccountIds || []
      : metaAdAccountIds;

    const finalMetaAccessToken = canEditConnections
      ? metaAccessTokenRaw.trim()
      : editingClient
      ? editingClient.metaAccessToken || ""
      : metaAccessTokenRaw.trim();

    const clientPayload = {
      name: name.trim(),
      slug,
      googleAdsCustomerId: finalGoogleId,
      metaAdAccountIds: finalMetaAdAccountIds,
      metaAccessToken: finalMetaAccessToken,
      clientEmails,
      alertThresholdDays: Number(alertThresholdDays),
      lowBalanceThreshold: Number(lowBalanceThreshold),
      alertContacts,
      isActive: editingClient ? editingClient.isActive : true,
    };

    try {
      if (editingClient) {
        await updateSupabaseClient(editingClient.id, clientPayload as any);
      } else {
        await saveSupabaseClient(clientPayload as any);
      }

      setSuccessMsg(
        editingClient
          ? `Client "${name}" updated successfully!`
          : `Client "${name}" created successfully!`
      );

      const targetDest = getBackDestination();
      setTimeout(() => {
        navigate(targetDest);
      }, 1200);
    } catch (err: any) {
      console.error("Error saving client:", err);
      setErrorMsg(err.message || "Failed to save client. Please check permissions.");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Block unauthorized non-PPC/Management/Admin users from adding or modifying clients
  if (!canEditConnections) {
    return (
      <div className="card max-w-xl mx-auto p-6 sm:p-8 text-center my-12 bg-white">
        <div className="w-12 h-12 rounded-full bg-amber-100 border-2 border-ink flex items-center justify-center mx-auto mb-4">
          <Shield className="w-6 h-6 text-amber-800" />
        </div>
        <h2 className="text-xl font-bold tracking-2 text-ink uppercase mb-2">
          Access Restricted
        </h2>
        <p className="text-xs sm:text-sm text-sub mb-6 leading-relaxed">
          Agency client configuration and ad connections are restricted.
          Roles such as <strong>Account Manager</strong>, <strong>Pod Manager</strong>, and <strong>Automation</strong> do not have access to edit settings.
          <br />
          Your current role is <strong className="text-ink">{userMember?.role || "Staff Member"}</strong>.
        </p>
        <button
          onClick={handleBack}
          className="btn-primary py-2 px-6 text-xs uppercase tracking-4 font-bold inline-flex items-center gap-2 cursor-pointer shadow-[2px_2px_0px_#111827]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Settings</span>
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-12">
      {/* Top Navigation & Header */}
      <div className="flex items-center justify-between gap-4 border-b-1.5 border-ink pb-4">
        <div className="flex items-center space-x-3">
          <button
            type="button"
            onClick={handleBack}
            className="w-9 h-9 flex items-center justify-center rounded-lg bg-white border-1.5 border-ink hover:bg-brand text-ink shadow-[2px_2px_0px_#111827] transition-all cursor-pointer"
            title={editingClient ? `Back to ${editingClient.name}` : "Back to Dashboard"}
          >
            <ArrowLeft className="w-4 h-4 stroke-[2.5]" />
          </button>
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-ink uppercase flex items-center gap-2">
              <Sparkles className="w-6 h-6 text-ink fill-brand" />
              <span>{editingClient ? "Modify Client" : "Add New Client"}</span>
            </h1>
            <p className="text-xs sm:text-sm font-medium text-sub">
              {editingClient
                ? `Update configuration and alert credentials for ${editingClient.name}`
                : "Register a new client, configure ad platforms, and set up alert rules"}
            </p>
          </div>
        </div>

        {editingClient ? (
          <button
            type="button"
            onClick={handleBack}
            className="text-xs font-bold uppercase tracking-wider text-ink hover:underline hidden sm:flex items-center gap-1 cursor-pointer"
          >
            <span>&larr; Back to {editingClient.name}</span>
          </button>
        ) : (
          <Link
            to="/"
            className="text-xs font-bold uppercase tracking-wider text-ink hover:underline hidden sm:block"
          >
            All Clients Dashboard &rarr;
          </Link>
        )}
      </div>

      {/* Notifications */}
      {successMsg && (
        <div className="p-4 bg-[#f0fdf4] border-2 border-[#15803d] rounded-xl text-[#15803d] flex items-center space-x-2.5 font-bold text-sm shadow-[3px_3px_0px_#15803d] animate-in fade-in">
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <span>{successMsg} Redirecting...</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-4 bg-[#fef2f2] border-2 border-danger rounded-xl text-danger font-bold text-sm shadow-[3px_3px_0px_#dc2626] animate-in fade-in">
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Main Form */}
      <form
        onSubmit={handleSave}
        className="space-y-6"
        autoComplete="off"
        data-lpignore="true"
        data-form-type="other"
      >
        {/* Section 1: Basic Information */}
        <div className="card p-6 bg-white space-y-4">
          <div className="flex items-center space-x-2.5 border-b-1.5 border-line pb-3">
            <Building2 className="w-5 h-5 text-ink" />
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-ink">
              1. Client Identity
            </h2>
          </div>

          <div>
            <label className="form-label">
              Client Name <span className="text-danger">*</span>
            </label>
            <input
              type="text"
              required
              name="agency_client_entity_name"
              id="agency_client_entity_name"
              autoComplete="off"
              data-lpignore="true"
              placeholder="e.g. Acme Corp, Example Agency, Nike India"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="input-field text-sm font-semibold"
            />
            <p className="text-[11px] text-sub mt-1">
              The agency client or brand name displayed across dashboards and alerts.
            </p>
          </div>
        </div>

        {/* Section 2: Advertising Platforms (Google & Meta) */}
        <div className={`card p-6 bg-white space-y-4 transition-all ${!canEditConnections ? "opacity-95" : ""}`}>
          <div className="flex items-center justify-between border-b-1.5 border-line pb-3">
            <div className="flex items-center space-x-2.5">
              <Globe2 className="w-5 h-5 text-ink" />
              <h2 className="text-sm font-extrabold uppercase tracking-wider text-ink">
                2. Advertising Platform Connections
              </h2>
            </div>
            {canEditConnections ? (
              <span className="text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-300 px-2 py-0.5 rounded flex items-center gap-1">
                <Unlock className="w-3 h-3 text-emerald-600" />
                PPC / Admin Access
              </span>
            ) : (
              <span className="text-[11px] font-bold text-[#b45309] bg-amber-50 border border-amber-300 px-2 py-0.5 rounded flex items-center gap-1">
                <Lock className="w-3 h-3 text-[#b45309]" />
                Restricted (PPC &amp; Admin Only)
              </span>
            )}
          </div>

          {!canEditConnections && (
            <div className="bg-amber-50/80 border border-amber-200 rounded-md p-3 text-xs text-amber-900 flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 text-[#b45309] shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-semibold text-amber-950">
                  Editing Restricted to Performance Marketers (PPC) &amp; Administrators
                </p>
                <p className="text-[11px] text-amber-800">
                  Google Ads IDs, Meta Ad Accounts, and System User Tokens can only be modified by PPC / Performance and Admin team members to safeguard live campaign tracking.
                  {userMember?.role && (
                    <span className="ml-1">Your current role: <strong>{userMember.role}</strong>.</span>
                  )}
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="form-label flex items-center justify-between">
                <span>Google Ads Customer ID</span>
                {!canEditConnections && <Lock className="w-3 h-3 text-sub" />}
              </label>
              <input
                type="text"
                placeholder={canEditConnections ? "e.g. 123-456-7890" : "Restricted (PPC/Admin only)"}
                value={googleAdsCustomerId}
                onChange={(e) => canEditConnections && setGoogleAdsCustomerId(e.target.value)}
                disabled={!canEditConnections}
                className={`input-field font-mono text-xs ${
                  !canEditConnections ? "bg-off text-sub cursor-not-allowed border-line select-none" : ""
                }`}
              />
              <p className="text-[11px] text-sub mt-1">
                Standard 10-digit Google Ads account identifier.
              </p>
            </div>

            <div>
              <label className="form-label flex items-center justify-between">
                <span>Meta Ad Account ID(s)</span>
                {!canEditConnections && <Lock className="w-3 h-3 text-sub" />}
              </label>
              <input
                type="text"
                placeholder={canEditConnections ? "act_000000000, act_000000000 (comma separated)" : "Restricted (PPC/Admin only)"}
                value={metaAdAccountIdsRaw}
                onChange={(e) => canEditConnections && setMetaAdAccountIdsRaw(e.target.value)}
                disabled={!canEditConnections}
                className={`input-field font-mono text-xs ${
                  !canEditConnections ? "bg-off text-sub cursor-not-allowed border-line select-none" : ""
                }`}
              />
              <p className="text-[11px] text-sub mt-1">
                One or more Meta account IDs starting with <code className="bg-off px-1">act_</code>.
              </p>
            </div>
          </div>

          <div>
            <label className="form-label flex items-center justify-between">
              <span>Meta Graph API System User Token</span>
              <div className="flex items-center gap-2">
                {canEditConnections && metaAccessTokenRaw && (
                  <button
                    type="button"
                    onClick={() => setShowMetaToken(!showMetaToken)}
                    className="text-[11px] font-semibold text-sub hover:text-ink flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    {showMetaToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{showMetaToken ? "Mask Token" : "View Token"}</span>
                  </button>
                )}
                {!canEditConnections && <Lock className="w-3 h-3 text-sub" />}
              </div>
            </label>
            <div className="relative">
              <input
                type="text"
                name="meta_graph_api_system_user_token"
                id="meta_graph_api_system_user_token"
                autoComplete="new-password"
                data-lpignore="true"
                data-1p-ignore="true"
                data-bwignore="true"
                data-form-type="other"
                placeholder={canEditConnections ? "EAAI... (Never-expiring System User Token)" : "••••••••••••••••••••••••••••••••"}
                value={canEditConnections ? metaAccessTokenRaw : (metaAccessTokenRaw ? "••••••••••••••••••••••••" : "")}
                onChange={(e) => canEditConnections && setMetaAccessTokenRaw(e.target.value)}
                disabled={!canEditConnections}
                className={`input-field font-mono text-xs pr-10 ${
                  !showMetaToken ? "text-security-disc" : ""
                } ${
                  !canEditConnections ? "bg-off text-sub cursor-not-allowed border-line select-none" : ""
                }`}
              />
              {canEditConnections && metaAccessTokenRaw && (
                <button
                  type="button"
                  onClick={() => setShowMetaToken(!showMetaToken)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-sub hover:text-ink p-1 rounded transition-colors cursor-pointer"
                  title={showMetaToken ? "Mask token" : "View token"}
                >
                  {showMetaToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              )}
            </div>
            <p className="text-[11px] text-sub mt-1">
              Required to fetch real-time ad account balances, campaign spends, and running days.
            </p>
          </div>
        </div>

        {/* Section 3: Automated Monthly Report Recipients */}
        <div className="card p-6 bg-white space-y-4">
          <div className="flex items-center justify-between border-b-1.5 border-line pb-3">
            <div className="flex items-center space-x-2.5">
              <Mail className="w-5 h-5 text-ink" />
              <h2 className="text-sm font-extrabold uppercase tracking-wider text-ink">
                3. Automated Monthly Performance Reports
              </h2>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-sub bg-off border border-line px-2 py-0.5 rounded-full">
              <Calendar className="w-3 h-3 text-sub shrink-0" />
              Scheduled: 30th monthly
            </span>
          </div>

          <div>
            <label className="form-label">Client Notification Emails</label>
            <input
              type="text"
              placeholder="user2@example.com, user3@example.com, user4@example.com (comma separated)"
              value={clientEmailsRaw}
              onChange={(e) => setClientEmailsRaw(e.target.value)}
              className="input-field"
            />
            <p className="text-[11px] text-sub mt-1 leading-relaxed">
              On the 30th of each month (strictly 28th in February), an executive performance and budget report containing <strong>ONLY this client's data</strong> (ad spends, burn rates, campaigns, and funds) is automatically delivered to these email addresses via Zoho ZeptoMail.
            </p>

            {clientEmailsRaw.trim() && (
              <div className="mt-2.5 flex flex-wrap gap-1.5 items-center">
                <span className="text-[11px] font-semibold text-sub mr-1">Recipients ({clientEmailsRaw.split(/[,;\s]+/).filter((e) => e.includes("@")).length}):</span>
                {clientEmailsRaw
                  .split(/[,;\s]+/)
                  .map((e) => e.trim().toLowerCase())
                  .filter((e) => e && e.includes("@"))
                  .map((email, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-off border border-ink text-ink"
                    >
                      <Mail className="w-3 h-3 text-sub" />
                      {email}
                    </span>
                  ))}
              </div>
            )}
          </div>
        </div>

        {/* Section 4: WhatsApp Contacts & Alert Thresholds */}
        <div className="card p-6 bg-white space-y-4">
          <div className="flex items-center justify-between border-b-1.5 border-line pb-3">
            <div className="flex items-center space-x-2.5">
              <MessageCircle className="w-5 h-5 text-ink" />
              <h2 className="text-sm font-extrabold uppercase tracking-wider text-ink">
                4. WhatsApp Alerts &amp; Runway Thresholds
              </h2>
            </div>
            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-brand border border-ink text-ink">
              Daily Digest
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="form-label">Critical Alert Threshold (Days)</label>
              <input
                type="number"
                min={1}
                max={90}
                value={lowBalanceThreshold}
                onChange={(e) => setLowBalanceThreshold(Number(e.target.value))}
                className="input-field"
              />
              <p className="text-[11px] text-sub mt-1">
                Trigger urgent notifications when remaining balance drops below this number of days (default: 5).
              </p>
            </div>

            <div>
              <label className="form-label">Warning Threshold (Days)</label>
              <input
                type="number"
                min={1}
                max={90}
                value={alertThresholdDays}
                onChange={(e) => setAlertThresholdDays(Number(e.target.value))}
                className="input-field"
              />
              <p className="text-[11px] text-sub mt-1">
                Show warning badge when ad balance has fewer days remaining (default: 10).
              </p>
            </div>
          </div>

          <div className="pt-2 border-t-1.5 border-line space-y-3">
            <label className="text-xs font-bold uppercase tracking-wider text-ink block">
              Team WhatsApp Alert Contacts (Indian Mobile Numbers)
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {ALERT_ROLES.map(({ key, label }) => (
                <div key={key}>
                  <label className="text-[11px] font-bold text-sub uppercase tracking-wider block mb-1">
                    {label}
                  </label>
                  <ContactSelect
                    value={contacts[key]}
                    contacts={savedContacts}
                    onChange={(phone) => setContacts((prev) => ({ ...prev, [key]: phone }))}
                    role={key}
                    onAdd={addContact(key)}
                    onDelete={deleteContact}
                    hasError={!!contactErrors[key]}
                  />
                  {contactErrors[key] && (
                    <p className="mt-1 text-[11px] font-medium text-danger">
                      {contactErrors[key]}
                    </p>
                  )}
                </div>
              ))}
            </div>

            {/* Legacy contacts info */}
            {editingClient?.alertPhoneNumbers?.length &&
              !Object.values(contacts).some((v) => v.trim()) && (
                <div className="bg-brand border-1.5 border-ink rounded-lg p-3 text-xs font-medium text-ink">
                  Currently alerting {editingClient.alertPhoneNumbers.length} number(s) from earlier setup:{" "}
                  {editingClient.alertPhoneNumbers.map(formatPhone).join(", ")}. Fill in the role fields above to migrate them.
                </div>
              )}
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center justify-end space-x-3 pt-2">
          <Link
            to="/settings"
            className="px-5 py-2.5 rounded-lg border-1.5 border-ink bg-white hover:bg-off text-xs font-bold uppercase tracking-wider text-ink transition-all shadow-[2px_2px_0px_#111827]"
          >
            Cancel
          </Link>

          <button
            type="submit"
            disabled={isSubmitting}
            className="px-6 py-2.5 rounded-lg border-1.5 border-ink bg-brand hover:brightness-95 disabled:opacity-50 text-xs font-bold uppercase tracking-wider text-ink transition-all shadow-[3px_3px_0px_#111827] flex items-center space-x-2 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>{isSubmitting ? "Saving..." : editingClient ? "Update Client" : "Save New Client"}</span>
          </button>
        </div>
      </form>
    </div>
  );
};

export default AddClient;
