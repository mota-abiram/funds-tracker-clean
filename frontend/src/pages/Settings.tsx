import React, { useState, useEffect } from "react";
import { Link, useOutletContext } from "react-router-dom";
import {
  Edit2,
  Trash2,
  Users,
  UserPlus,
  Shield,
  UserCheck,
  MoreVertical,
  Plus,
  Mail,
  Check,
  AlertCircle,
  Send,
  Save,
  RefreshCw,
  X,
} from "lucide-react";
import { sendZeptoMailClient, buildTestDigestHtml } from "../lib/zeptoMailClient";
import { useClients, Client, ALERT_ROLES, ClientStatus } from "../hooks/useClients";
import { useTeam } from "../hooks/useTeam";
import { getLocalAuthUser, sendTeamInviteEmail } from "../lib/supabaseAuth";
import {
  deleteSupabaseClient,
  updateClientStatus,
  saveTeamMember,
  deleteTeamMember,
  getInitialAllowedEmails,
  TeamMember,
  getReportRecipientEmails,
  saveReportRecipientEmails,
} from "../lib/supabase";
import { SettingsSkeleton } from "../components/Skeleton";
import StatusConfirmModal from "../components/StatusConfirmModal";
import InviteModal from "../components/InviteModal";
import Pagination from "../components/Pagination";

export const Settings: React.FC = () => {
  const { clients, loading } = useClients();

  // Team & Invites state
  const { members: teamMembers, refreshMembers } = useTeam();
  const [showInviteModal, setShowInviteModal] = useState(false);

  // User & Role-based Access Control
  const outletCtx = useOutletContext<{ user?: any; userMember?: any }>() || {};
  const localUser = getLocalAuthUser();
  const currentUser = outletCtx.user || localUser;
  const currentUserEmail = (currentUser?.email || "").toLowerCase();
  const memberFromTeam = teamMembers.find((m) => m.email?.toLowerCase() === currentUserEmail);
  const userMember = memberFromTeam || outletCtx.userMember;

  // Strict role enforcement: Account Manager, Pod Manager, and Automation must NEVER have edit access.
  // No email bypasses — if a user's role is Automation, Account Manager, or Pod Manager, edit access is completely revoked.
  // All other roles (Performance Marketer, PPC, PPC Lead, Management, Executive, Admin) have editing access.
  // Role-based restrictions removed: every signed-in user has full edit access.
  const isDeniedRole = false;

  const canEditSettings = !isDeniedRole;

  // Pagination states for Configured Clients & Team Members
  const [clientPage, setClientPage] = useState(1);
  const [clientPageSize, setClientPageSize] = useState(5);
  const [teamPage, setTeamPage] = useState(1);
  const [teamPageSize, setTeamPageSize] = useState(5);

  // Status 3-dots menu state
  const [openMenuClientId, setOpenMenuClientId] = useState<string | null>(null);

  // Close status menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (openMenuClientId && !(e.target as HTMLElement)?.closest(".status-menu-container")) {
        setOpenMenuClientId(null);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [openMenuClientId]);

  // Connection testing states
  const [testResult, setTestResult] = useState<{
    [id: string]: { status: "testing" | "success" | "error"; msg: string };
  }>({});
  const [statusConfirmTarget, setStatusConfirmTarget] = useState<{
    client: Client;
    targetStatus: ClientStatus;
  } | null>(null);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

  // Report Email Recipients state
  const [reportEmails, setReportEmails] = useState<string[]>([]);
  const [isLoadingEmails, setIsLoadingEmails] = useState(true);
  const [newEmailInput, setNewEmailInput] = useState("");
  const [emailInputError, setEmailInputError] = useState<string | null>(null);
  const [isSavingEmails, setIsSavingEmails] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [isSendingTestReport, setIsSendingTestReport] = useState(false);
  const [testReportStatus, setTestReportStatus] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [emailPage, setEmailPage] = useState(1);
  const [emailPageSize, setEmailPageSize] = useState(10);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingValue, setEditingValue] = useState<string>("");

  // Load report recipient emails on mount
  useEffect(() => {
    let isMounted = true;
    async function loadEmails() {
      setIsLoadingEmails(true);
      try {
        const emails = await getReportRecipientEmails();
        if (isMounted) {
          setReportEmails(emails);
        }
      } catch (err) {
        console.error("Failed to load report recipient emails:", err);
      } finally {
        if (isMounted) setIsLoadingEmails(false);
      }
    }
    loadEmails();
    return () => {
      isMounted = false;
    };
  }, []);

  const handleAddEmail = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setEmailInputError(null);
    setSaveSuccessMsg(null);
    setTestReportStatus(null);

    const raw = newEmailInput.trim();
    if (!raw) return;

    // Support comma-separated or single email
    const candidateList = raw
      .split(/[,;\s]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const toAdd: string[] = [];
    const currentLower = new Set(reportEmails.map((e) => e.toLowerCase()));

    for (const email of candidateList) {
      if (!emailRegex.test(email)) {
        setEmailInputError(`"${email}" is not a valid email address.`);
        return;
      }
      if (currentLower.has(email) || toAdd.includes(email)) {
        setEmailInputError(`"${email}" is already in the recipient list.`);
        return;
      }
      toAdd.push(email);
    }

    if (toAdd.length > 0) {
      const updated = [...reportEmails, ...toAdd];
      setReportEmails(updated);
      setNewEmailInput("");
      setIsSavingEmails(true);
      try {
        await saveReportRecipientEmails(updated);
        setHasUnsavedChanges(false);
        setSaveSuccessMsg(`Added ${toAdd.join(", ")} and saved to cloud!`);
        setTimeout(() => setSaveSuccessMsg(null), 4000);
      } catch (err: any) {
        setHasUnsavedChanges(true);
        setEmailInputError(err?.message || "Failed to save email to Supabase.");
      } finally {
        setIsSavingEmails(false);
      }
    }
  };

  const handleRemoveEmail = async (indexToRemove: number) => {
    const removedEmail = reportEmails[indexToRemove];
    const updated = reportEmails.filter((_, idx) => idx !== indexToRemove);
    setReportEmails(updated);
    setEmailInputError(null);
    setSaveSuccessMsg(null);
    if (editingIndex === indexToRemove) {
      setEditingIndex(null);
    }
    setIsSavingEmails(true);
    try {
      await saveReportRecipientEmails(updated);
      setHasUnsavedChanges(false);
      setSaveSuccessMsg(`Removed ${removedEmail} and saved to cloud!`);
      setTimeout(() => setSaveSuccessMsg(null), 4000);
    } catch (err: any) {
      setHasUnsavedChanges(true);
      setEmailInputError(err?.message || "Failed to update emails in Supabase.");
    } finally {
      setIsSavingEmails(false);
    }
  };

  const handleStartEdit = (index: number, currentEmail: string) => {
    setEditingIndex(index);
    setEditingValue(currentEmail);
    setEmailInputError(null);
  };

  const handleCancelEdit = () => {
    setEditingIndex(null);
    setEditingValue("");
  };

  const handleSaveEdit = async (indexToUpdate: number) => {
    const clean = editingValue.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(clean)) {
      setEmailInputError(`"${clean}" is not a valid email address.`);
      return;
    }

    const existsOther = reportEmails.some((e, idx) => idx !== indexToUpdate && e.toLowerCase() === clean);
    if (existsOther) {
      setEmailInputError(`"${clean}" is already in the recipient list.`);
      return;
    }

    const previousEmail = reportEmails[indexToUpdate];
    const updated = reportEmails.map((e, idx) => (idx === indexToUpdate ? clean : e));
    setReportEmails(updated);
    setEditingIndex(null);
    setEditingValue("");
    setEmailInputError(null);
    setIsSavingEmails(true);
    try {
      await saveReportRecipientEmails(updated);
      setHasUnsavedChanges(false);
      setSaveSuccessMsg(`Updated ${previousEmail} → ${clean} and saved to cloud!`);
      setTimeout(() => setSaveSuccessMsg(null), 4000);
    } catch (err: any) {
      setHasUnsavedChanges(true);
      setEmailInputError(err?.message || "Failed to update email in Supabase.");
    } finally {
      setIsSavingEmails(false);
    }
  };

  const handleSaveEmails = async () => {
    setIsSavingEmails(true);
    setEmailInputError(null);
    setSaveSuccessMsg(null);
    try {
      await saveReportRecipientEmails(reportEmails);
      setHasUnsavedChanges(false);
      setSaveSuccessMsg("Report recipient emails saved successfully!");
      setTimeout(() => setSaveSuccessMsg(null), 4000);
    } catch (err: any) {
      console.error("Error saving recipient emails:", err);
      setEmailInputError(err?.message || "Failed to save emails. Please try again.");
    } finally {
      setIsSavingEmails(false);
    }
  };

  const handleSendTestReport = async () => {
    if (reportEmails.length === 0) {
      setEmailInputError("Please add at least one recipient email before sending a test report.");
      return;
    }
    if (hasUnsavedChanges) {
      await handleSaveEmails();
    }

    setIsSendingTestReport(true);
    setTestReportStatus(null);
    try {
      const htmlBody = buildTestDigestHtml(reportEmails);
      const res = await sendZeptoMailClient({
        to: reportEmails,
        subject: `✅ Example Agency Funds Tracker: Report Delivery Verification`,
        htmlBody,
      });

      if (res.success) {
        setTestReportStatus({
          type: "success",
          message: `✅ Test report dispatched successfully to ${reportEmails.length} recipient${reportEmails.length === 1 ? "" : "s"}! Check your inbox.`,
        });
      } else {
        setTestReportStatus({
          type: "error",
          message: res.error || "Unable to dispatch test email. Please check your ZeptoMail configuration.",
        });
      }
    } catch (err: any) {
      console.error("Test report dispatch error:", err);
      setTestReportStatus({
        type: "error",
        message: err?.message || "Failed to trigger test report.",
      });
    } finally {
      setIsSendingTestReport(false);
    }
  };

  const handleApproveMember = async (member: TeamMember) => {
    try {
      await saveTeamMember({
        ...member,
        status: "active",
      });
      refreshMembers();

      // Dispatch official access approval email to member
      try {
        await sendTeamInviteEmail({
          name: member.name,
          email: member.email,
          role: member.role,
          invitedBy: currentUserEmail || "Administrator",
        });
      } catch (mailErr) {
        console.warn("Could not dispatch approval email:", mailErr);
      }
    } catch (err) {
      console.error("Failed to approve member:", err);
      alert("Failed to approve access request.");
    }
  };

  const handleRemoveMember = async (member: TeamMember) => {
    const memberEmail = (member?.email || "").toLowerCase();
    const coreEmails = getInitialAllowedEmails();
    if (memberEmail && coreEmails.includes(memberEmail)) {
      alert("Core initial members cannot be removed.");
      return;
    }
    if (!window.confirm(`Revoke dashboard access for ${member.name} (${member.email})?`)) {
      return;
    }
    try {
      await deleteTeamMember(member.id, member.email);
      refreshMembers();
    } catch (err: any) {
      console.error("Failed to remove member:", err);
      alert(err.message || "Failed to remove member.");
    }
  };

  const handleClientStatusChange = (client: Client, newStatus: ClientStatus) => {
    if (!canEditSettings) {
      alert("Access restricted: You do not have permission to change client status.");
      return;
    }
    const current = client.status || (client.isActive ? "active" : "deactivated");
    if (newStatus === current) return;
    setStatusConfirmTarget({ client, targetStatus: newStatus });
  };

  const handleConfirmStatusChange = async () => {
    if (!statusConfirmTarget || isUpdatingStatus) return;
    setIsUpdatingStatus(true);
    try {
      await updateClientStatus(statusConfirmTarget.client.id, statusConfirmTarget.targetStatus);
      setStatusConfirmTarget(null);
    } catch (err) {
      console.error("Error updating client status:", err);
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const deleteClientDoc = async (client: Client) => {
    if (!canEditSettings) {
      alert("Access restricted: Only PPC, Management, and Admin users can delete agency clients.");
      return;
    }
    if (!window.confirm(`Are you sure you want to delete "${client.name}"? This action cannot be undone.`)) {
      return;
    }
    try {
      await deleteSupabaseClient(client.id);
    } catch (err: any) {
      console.error("Error deleting client:", err);
      alert(err.message || "Failed to delete client.");
    }
  };

  // Tests Meta Token access for a given account ID directly via Graph API
  const testMetaAccount = async (adAccountId: string, client: Client) => {
    if (!adAccountId) return;
    const cleanActId = adAccountId.trim();
    const formattedActId = cleanActId.startsWith("act_") ? cleanActId : `act_${cleanActId}`;
    const token = client.metaAccessToken?.trim();

    if (!token) {
      setTestResult((prev) => ({
        ...prev,
        [adAccountId]: { status: "error", msg: "Missing Meta Access Token for this client." },
      }));
      return;
    }

    setTestResult((prev) => ({
      ...prev,
      [adAccountId]: { status: "testing", msg: "Testing API access..." },
    }));

    try {
      const res = await fetch(
        `https://graph.facebook.com/v19.0/${formattedActId}?fields=id,name,account_status,currency&access_token=${token}`
      );
      const data = await res.json();

      if (res.ok && data.name) {
        setTestResult((prev) => ({
          ...prev,
          [adAccountId]: {
            status: "success",
            msg: `Success! Connected to account "${data.name}" (Status: ${data.account_status}, Currency: ${data.currency})`,
          },
        }));
      } else {
        setTestResult((prev) => ({
          ...prev,
          [adAccountId]: {
            status: "error",
            msg: `Failed: ${data.error?.message || "Access Denied"}`,
          },
        }));
      }
    } catch (err: any) {
      setTestResult((prev) => ({
        ...prev,
        [adAccountId]: {
          status: "error",
          msg: `Error querying Graph API: ${err.message}`,
        },
      }));
    }
  };

  if (loading) {
    return <SettingsSkeleton />;
  }

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-[32px] leading-tight font-semibold tracking-2 text-ink">Settings</h1>
          <p className="text-sm font-normal tracking-2 text-sub">
            Manage agency clients, team member invitations, automated report email recipients, and diagnostics.
          </p>
        </div>

        {canEditSettings ? (
          <Link
            to="/add-client"
            className="btn-primary py-2 px-4 flex items-center justify-center gap-2 self-start sm:self-auto shadow-[2px_2px_0px_#111827]"
          >
            <Plus className="w-4 h-4 stroke-[3]" />
            <span>Add New Client</span>
          </Link>
        ) : (
          <div className="flex items-center gap-2 self-start sm:self-auto">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-md bg-off border-1.5 border-ink text-ink select-none">
              <Shield className="w-3.5 h-3.5 text-sub" />
              Role: {userMember?.role || "Team Member"} (Read-Only)
            </span>
          </div>
        )}
      </div>

      {/* Main Settings Sections */}
      <div className="space-y-6">
        {/* 1. Configured Clients List Card */}
        <div className="card p-5 sm:p-6 bg-white">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-xl font-semibold tracking-4 text-ink">
                Configured Agency Clients
              </h2>
              <p className="text-xs text-sub mt-0.5">
                {clients.length} configured client{clients.length === 1 ? "" : "s"} across Google and Meta ad accounts
              </p>
            </div>
            {canEditSettings && (
              <Link
                to="/add-client"
                className="btn-secondary text-xs py-1.5 px-3 flex items-center gap-1.5 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ Add Client</span>
              </Link>
            )}
          </div>

          <div className="divide-y-1.5 divide-line">
            {(clients || [])
              .slice((clientPage - 1) * clientPageSize, clientPage * clientPageSize)
              .map((client) => {
                if (!client) return null;
                const currentStatus: ClientStatus =
                  client.status || (client.isActive ? "active" : "deactivated");
                return (
                  <div key={client.id} className="py-4 flex items-center justify-between gap-3 flex-wrap sm:flex-nowrap">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2.5">
                        <Link
                          to={`/clients/${client.slug || client.id}`}
                          className="text-[15px] font-bold tracking-2 text-ink hover:underline"
                        >
                          {client.name}
                        </Link>
                      </div>

                      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[13px] font-normal tracking-2 text-sub">
                        {client.googleAdsCustomerId && (
                          <span>
                            Google ID:{" "}
                            <strong className="font-semibold text-ink">{client.googleAdsCustomerId}</strong>
                          </span>
                        )}
                        {client.metaAdAccountIds && client.metaAdAccountIds.length > 0 && (
                          <span>
                            Meta Accounts:{" "}
                            <strong className="font-semibold text-ink">{client.metaAdAccountIds.length}</strong>
                          </span>
                        )}
                        {(() => {
                          const roleCount = ALERT_ROLES.filter(
                            ({ key }) => client.alertContacts?.[key]
                          ).length;
                          const legacyCount = client.alertPhoneNumbers?.length ?? 0;
                          if (roleCount > 0) {
                            return (
                              <span>
                                Alert Contacts:{" "}
                                <strong className="font-semibold text-ink">{roleCount}/4 roles</strong>
                              </span>
                            );
                          }
                          if (legacyCount > 0) {
                            return (
                              <span>
                                Alert Contacts:{" "}
                                <strong className="font-semibold text-ink">
                                  {legacyCount} (unassigned)
                                </strong>
                              </span>
                            );
                          }
                          return null;
                        })()}
                      </div>
                    </div>

                    <div className="flex items-center space-x-2 shrink-0">
                      {/* Status indicator with 3-dots menu button */}
                      <div className="relative status-menu-container">
                        <div className="flex items-center bg-off border-1.5 border-ink rounded-md p-0.5">
                          {/* Active / Current Status Indicator */}
                          <span
                            className={`px-2.5 py-1 text-xs font-bold uppercase tracking-4 rounded flex items-center gap-1.5 ${
                              currentStatus === "active"
                                ? "bg-brand text-ink"
                                : currentStatus === "paused"
                                ? "bg-[#fef3c7] text-[#92400e]"
                                : "bg-line text-sub"
                            }`}
                          >
                            <span
                              className={`w-2 h-2 rounded-full ${
                                currentStatus === "active"
                                  ? "bg-[#15803d]"
                                  : currentStatus === "paused"
                                  ? "bg-[#d97706]"
                                  : "bg-sub"
                              }`}
                            />
                            <span>
                              {currentStatus === "active"
                                ? "Active"
                                : currentStatus === "paused"
                                ? "Pause"
                                : "Deactive"}
                            </span>
                          </span>

                          {/* 3 dots beside status: reveals pause and deactive (Only for users with edit access) */}
                          {canEditSettings && (
                            <button
                              type="button"
                              onClick={() =>
                                setOpenMenuClientId(openMenuClientId === client.id ? null : client.id)
                              }
                              className="p-1 hover:bg-line rounded text-ink transition-colors ml-0.5 cursor-pointer"
                              title="Options: Change client status"
                              aria-label="Status options"
                            >
                              <MoreVertical className="w-4 h-4" />
                            </button>
                          )}
                        </div>

                        {/* Hidden options menu: revealed when 3 dots are clicked */}
                        {canEditSettings && openMenuClientId === client.id && (
                          <div className="absolute right-0 top-full mt-1.5 w-44 bg-white border-2 border-ink rounded-lg shadow-[3px_3px_0px_#111827] py-1 z-30 animate-in fade-in zoom-in-95 duration-100">
                            <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-8 text-sub border-b border-line mb-1">
                              Change Status
                            </div>

                            {currentStatus !== "active" && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuClientId(null);
                                  handleClientStatusChange(client, "active");
                                }}
                                className="w-full text-left px-3 py-1.5 text-xs font-semibold hover:bg-off text-ink flex items-center gap-2 transition-colors cursor-pointer"
                              >
                                <span className="w-2 h-2 rounded-full bg-[#15803d]" />
                                <span>Active</span>
                              </button>
                            )}

                            {currentStatus !== "paused" && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuClientId(null);
                                  handleClientStatusChange(client, "paused");
                                }}
                                className="w-full text-left px-3 py-1.5 text-xs font-semibold hover:bg-off text-ink flex items-center gap-2 transition-colors cursor-pointer"
                              >
                                <span className="w-2 h-2 rounded-full bg-[#d97706]" />
                                <span>Pause</span>
                              </button>
                            )}

                            {currentStatus !== "deactivated" && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuClientId(null);
                                  handleClientStatusChange(client, "deactivated");
                                }}
                                className="w-full text-left px-3 py-1.5 text-xs font-semibold hover:bg-off text-ink flex items-center gap-2 transition-colors cursor-pointer"
                              >
                                <span className="w-2 h-2 rounded-full bg-sub" />
                                <span>Deactive</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {canEditSettings && (
                        <>
                          {/* Edit Button: Opens dedicated client page */}
                          <Link
                            to={`/add-client?id=${client.id}&from=settings`}
                            state={{ returnTo: "/settings" }}
                            className="p-2 border-1.5 border-ink rounded-md text-ink hover:bg-brand transition-colors cursor-pointer shadow-[1px_1px_0px_#111827]"
                            title="Edit client configuration"
                          >
                            <Edit2 className="w-4 h-4" />
                          </Link>

                          {/* Delete Button */}
                          <button
                            type="button"
                            onClick={() => deleteClientDoc(client)}
                            className="p-2 border-1.5 border-ink rounded-md text-ink hover:bg-danger hover:text-white hover:border-danger transition-colors cursor-pointer shadow-[1px_1px_0px_#111827]"
                            title="Delete client"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}

            {clients.length === 0 && (
              <div className="text-center py-12">
                <p className="text-sm font-medium tracking-3 text-sub mb-3">
                  No agency clients configured yet.
                </p>
                <Link to="/add-client" className="btn-primary py-2 px-4 text-xs">
                  Create First Client
                </Link>
              </div>
            )}
          </div>

          {/* Pagination for Clients */}
          <Pagination
            currentPage={clientPage}
            totalItems={(clients || []).length}
            pageSize={clientPageSize}
            onPageChange={setClientPage}
            onPageSizeChange={setClientPageSize}
            pageSizeOptions={[5, 10, 20]}
            itemName="clients"
            className="mt-4"
          />
        </div>

        {canEditSettings && (
          <>
            {/* 2. Team Access & Permissions Panel */}
        <div className="card p-5 sm:p-6 bg-white">
          <div className="flex items-center justify-between gap-3 mb-2">
            <div className="flex items-center gap-2">
              <Users className="w-5 h-5 text-ink" />
              <h2 className="text-xl font-semibold tracking-4 text-ink">
                Team Members &amp; Permissions
              </h2>
              <span className="text-xs font-semibold px-2 py-0.5 border-1.5 border-ink rounded bg-brand text-ink">
                {(teamMembers || []).length}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowInviteModal(true)}
              className="btn-primary text-xs py-1.5 px-3 flex items-center gap-1.5 cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Invite Member
            </button>
          </div>
          <p className="text-[13px] font-normal tracking-3 text-sub mb-4">
            Access is restricted to authorized team members. Initial 3 emails have direct login; all other members require an invitation with their Name, Mail, and Role.
          </p>

          {/* Pending Access Requests Banner */}
          {(teamMembers || []).filter((m) => m && m.status === "pending").length > 0 && (
            <div className="mb-4 p-4 border-2 border-danger bg-[#fef2f2] rounded-md">
              <div className="flex items-center gap-2 mb-2">
                <Shield className="w-4 h-4 text-danger" />
                <h3 className="text-sm font-bold tracking-3 text-danger uppercase">
                  Pending Access Requests ({(teamMembers || []).filter((m) => m && m.status === "pending").length})
                </h3>
              </div>
              <p className="text-xs text-sub mb-3">
                These users attempted to sign in with their Google account and requested access.
              </p>
              <div className="space-y-2">
                {(teamMembers || [])
                  .filter((m) => m && m.status === "pending")
                  .map((pending) => (
                    <div
                      key={pending.id}
                      className="bg-white border-1.5 border-ink rounded p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-ink">{pending.name}</span>
                          <span className="text-[10px] font-bold uppercase tracking-wide bg-brand px-1.5 py-0.5 border border-ink rounded">
                            {pending.role}
                          </span>
                        </div>
                        <span className="text-xs font-mono text-sub">{pending.email}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleApproveMember(pending)}
                          className="bg-brand hover:brightness-95 text-ink border-1.5 border-ink px-3 py-1 rounded text-xs font-bold flex items-center gap-1 transition-all cursor-pointer"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveMember(pending)}
                          className="bg-white hover:bg-danger hover:text-white text-sub border-1.5 border-ink px-2.5 py-1 rounded text-xs font-bold transition-all cursor-pointer"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {/* Team Members List */}
          <div className="space-y-2">
            {(teamMembers || [])
              .filter((m) => m && m.status !== "pending")
              .slice((teamPage - 1) * teamPageSize, teamPage * teamPageSize)
              .map((member) => {
                const memberEmail = (member?.email || "").toLowerCase();
                const coreEmails = getInitialAllowedEmails();
                const isCore = Boolean(memberEmail && coreEmails.includes(memberEmail));
                return (
                  <div
                    key={member.id}
                    className="border-1.5 border-ink rounded-md p-3 bg-off flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[14px] font-semibold tracking-2 text-ink truncate">
                          {member.name}
                        </span>
                        <span className="text-[10px] font-bold uppercase tracking-wider bg-white px-2 py-0.5 border border-ink rounded text-ink">
                          {member.role}
                        </span>
                        <span
                          className={`text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 border border-ink rounded ${
                            member.status === "active"
                              ? "bg-[#dcfce7] text-[#166534]"
                              : "bg-[#fef3c7] text-[#92400e]"
                          }`}
                        >
                          {member.status}
                        </span>
                      </div>
                      <p className="text-xs font-mono text-sub truncate mt-0.5">
                        {member.email}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      {!isCore && (
                        <button
                          type="button"
                          onClick={() => handleRemoveMember(member)}
                          className="p-1.5 border-1.5 border-ink rounded text-ink hover:bg-danger hover:text-white hover:border-danger transition-colors cursor-pointer"
                          title="Revoke dashboard access"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
          </div>

          {/* Pagination for Team Members */}
          <Pagination
            currentPage={teamPage}
            totalItems={(teamMembers || []).filter((m) => m && m.status !== "pending").length}
            pageSize={teamPageSize}
            onPageChange={setTeamPage}
            onPageSizeChange={setTeamPageSize}
            pageSizeOptions={[5, 10, 20]}
            itemName="members"
            className="mt-4"
          />
        </div>

        {/* 3. Automated Report Email Recipients Panel */}
        <div className="card p-5 sm:p-6 bg-white">
          <div className="flex items-center justify-between gap-3 mb-2 flex-wrap">
            <div className="flex items-center gap-2">
              <Mail className="w-5 h-5 text-ink" />
              <h2 className="text-xl font-semibold tracking-4 text-ink">
                Automated Report Email Recipients
              </h2>
              <span className="text-xs font-semibold px-2 py-0.5 border-1.5 border-ink rounded bg-brand text-ink">
                {reportEmails.length} {reportEmails.length === 1 ? "Recipient" : "Recipients"}
              </span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={handleSendTestReport}
                disabled={isSendingTestReport || reportEmails.length === 0}
                className="btn-secondary text-xs py-1.5 px-3 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                title="Send a sample digest report to all configured recipients"
              >
                {isSendingTestReport ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>{isSendingTestReport ? "Dispatching..." : "Send Test Report"}</span>
              </button>

              <button
                type="button"
                onClick={handleSaveEmails}
                disabled={isSavingEmails || !hasUnsavedChanges}
                className={`text-xs py-1.5 px-3.5 flex items-center gap-1.5 font-bold border-1.5 border-ink rounded transition-all cursor-pointer ${
                  hasUnsavedChanges
                    ? "bg-brand hover:brightness-95 text-ink shadow-[2px_2px_0px_#111827]"
                    : "bg-off text-sub border-dashed cursor-default opacity-60"
                }`}
              >
                {isSavingEmails ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                <span>{isSavingEmails ? "Saving..." : hasUnsavedChanges ? "Save Changes" : "Saved"}</span>
              </button>
            </div>
          </div>

          <p className="text-[13px] font-normal tracking-3 text-sub mb-4">
            Add email addresses that should automatically receive Daily Morning Digests, Real-time Runway &amp; Depletion Alerts, Untouched Funds warnings, and Monthly Client Performance Reports.
          </p>

          {/* Feedback Messages */}
          {saveSuccessMsg && (
            <div className="mb-4 p-3 bg-[#dcfce7] border-1.5 border-ink rounded-md flex items-center gap-2 text-xs font-semibold text-[#166534]">
              <Check className="w-4 h-4 shrink-0" />
              <span>{saveSuccessMsg}</span>
            </div>
          )}

          {testReportStatus && (
            <div
              className={`mb-4 p-3 border-1.5 border-ink rounded-md flex items-center gap-2 text-xs font-semibold ${
                testReportStatus.type === "success"
                  ? "bg-[#dcfce7] text-[#166534]"
                  : "bg-[#fee2e2] text-danger"
              }`}
            >
              {testReportStatus.type === "success" ? (
                <Check className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{testReportStatus.message}</span>
            </div>
          )}

          {emailInputError && (
            <div className="mb-4 p-3 bg-[#fee2e2] border-1.5 border-ink rounded-md flex items-center gap-2 text-xs font-semibold text-danger">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{emailInputError}</span>
            </div>
          )}

          {/* Add Email Input Bar */}
          <form onSubmit={handleAddEmail} className="flex gap-2 mb-4">
            <div className="relative flex-1">
              <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-sub pointer-events-none" />
              <input
                type="text"
                value={newEmailInput}
                onChange={(e) => {
                  setNewEmailInput(e.target.value);
                  setEmailInputError(null);
                }}
                placeholder="Enter email address (e.g. user8@example.com, user1@example.com)"
                className="w-full pl-9 pr-3 py-2 bg-off border-1.5 border-ink rounded-md text-sm text-ink placeholder:text-sub/60 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand"
              />
            </div>
            <button
              type="submit"
              disabled={!newEmailInput.trim()}
              className="btn-primary py-2 px-4 text-xs flex items-center gap-1.5 shrink-0 shadow-[2px_2px_0px_#111827] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Recipient</span>
            </button>
          </form>

          {/* Recipient Emails List */}
          {isLoadingEmails ? (
            <div className="py-8 text-center text-xs text-sub flex items-center justify-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-ink" />
              <span>Loading configured report recipients...</span>
            </div>
          ) : reportEmails.length === 0 ? (
            <div className="text-center py-8 border-1.5 border-dashed border-ink/40 rounded-md bg-off/50">
              <Mail className="w-8 h-8 text-sub/50 mx-auto mb-2" />
              <p className="text-sm font-semibold text-ink">No report recipient emails configured</p>
              <p className="text-xs text-sub mt-0.5">
                Add email addresses above to ensure team leaders and accounts stay updated.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {reportEmails
                .slice((emailPage - 1) * emailPageSize, emailPage * emailPageSize)
                .map((email, pageIndex) => {
                  const actualIndex = (emailPage - 1) * emailPageSize + pageIndex;
                  const initial = email.charAt(0).toUpperCase();
                  const isEditing = editingIndex === actualIndex;

                  if (isEditing) {
                    return (
                      <div
                        key={`editing-${actualIndex}`}
                        className="border-1.5 border-ink rounded-md p-3 bg-white flex items-center justify-between gap-3 shadow-[2px_2px_0px_#111827]"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="w-8 h-8 rounded-full bg-brand border-1.5 border-ink flex items-center justify-center font-bold text-xs text-ink shrink-0">
                            {initial}
                          </div>
                          <div className="flex-1 min-w-0">
                            <input
                              type="email"
                              value={editingValue}
                              onChange={(e) => {
                                setEditingValue(e.target.value);
                                setEmailInputError(null);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  handleSaveEdit(actualIndex);
                                } else if (e.key === "Escape") {
                                  handleCancelEdit();
                                }
                              }}
                              placeholder="user@example.com"
                              className="w-full max-w-md px-3 py-1.5 bg-off border-1.5 border-ink rounded text-sm font-mono text-ink focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand"
                            />
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleSaveEdit(actualIndex)}
                            disabled={isSavingEmails}
                            className="p-1.5 bg-brand hover:brightness-95 border-1.5 border-ink rounded text-ink cursor-pointer"
                            title="Save email changes"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={handleCancelEdit}
                            disabled={isSavingEmails}
                            className="p-1.5 bg-off hover:bg-line border-1.5 border-ink rounded text-sub cursor-pointer"
                            title="Cancel edit"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={email}
                      className="border-1.5 border-ink rounded-md p-3 bg-off flex items-center justify-between gap-3 hover:bg-white transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-full bg-brand border-1.5 border-ink flex items-center justify-center font-bold text-xs text-ink shrink-0 shadow-[1px_1px_0px_#111827]">
                          {initial}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold font-mono text-ink truncate">
                            {email}
                          </p>
                          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                            <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 border border-ink rounded bg-[#dcfce7] text-[#166534]">
                              Active Recipient
                            </span>
                            <span className="text-[11px] text-sub">
                              Receives daily digests, runway alerts &amp; monthly PDFs
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleStartEdit(actualIndex, email)}
                          className="p-1.5 border-1.5 border-ink rounded text-ink hover:bg-brand transition-colors cursor-pointer"
                          title={`Edit ${email}`}
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveEmail(actualIndex)}
                          className="p-1.5 border-1.5 border-ink rounded text-ink hover:bg-danger hover:text-white hover:border-danger transition-colors cursor-pointer"
                          title={`Remove ${email} from report recipients`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          )}

          {/* Pagination for Emails if more than pageSize */}
          {reportEmails.length > emailPageSize && (
            <Pagination
              currentPage={emailPage}
              totalItems={reportEmails.length}
              pageSize={emailPageSize}
              onPageChange={setEmailPage}
              onPageSizeChange={setEmailPageSize}
              pageSizeOptions={[5, 10, 20, 50]}
              itemName="recipients"
              className="mt-4"
            />
          )}
        </div>

        {/* 4. Connection Diagnostics Panel */}
        <div className="card p-5 sm:p-6 bg-white">
          <h2 className="text-xl font-semibold tracking-4 text-ink mb-1">
            Meta Ads Connection Diagnostics
          </h2>
          <p className="text-[13px] font-normal tracking-3 text-sub mb-4">
            Validate that the Meta System User Token can query Graph API endpoints for the client's ad accounts.
          </p>

          <div className="space-y-4">
            {(clients || [])
              .filter((c) => c && Array.isArray(c.metaAdAccountIds) && c.metaAdAccountIds.length > 0)
              .map((c) => (
                <div key={c.id} className="border-1.5 border-ink rounded-md p-4 bg-off">
                  <h3 className="text-[15px] font-semibold tracking-2 text-ink mb-2">{c.name}</h3>
                  <div className="space-y-2">
                    {(c.metaAdAccountIds || []).filter(Boolean).map((id) => (
                      <div key={id} className="flex flex-col space-y-1">
                        <div className="flex items-center justify-between gap-3 flex-wrap">
                          <code className="text-xs font-mono text-ink bg-white px-2 py-1 border-1.5 border-ink rounded">
                            {id}
                          </code>
                          <button
                            type="button"
                            onClick={() => testMetaAccount(id, c)}
                            className="text-[12px] font-semibold tracking-6 uppercase text-ink hover:text-sub transition-colors whitespace-nowrap cursor-pointer"
                          >
                            Run Diagnostic Check
                          </button>
                        </div>

                        {testResult[id] && (
                          <div
                            className={`p-2.5 rounded-md text-[13px] font-normal tracking-3 mt-1 border-1.5 ${
                              testResult[id].status === "testing"
                                ? "bg-off border-ink text-sub"
                                : testResult[id].status === "success"
                                ? "bg-brand border-ink text-ink"
                                : "bg-danger border-ink text-white"
                            }`}
                          >
                            {testResult[id].msg}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
          </div>
        </div>
      </>
    )}

    {/* Access Restriction Notice for other users */}
    {!canEditSettings && (
      <div className="p-4 bg-off border-1.5 border-line rounded-lg flex items-center justify-between text-xs text-sub">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-sub shrink-0" />
          <span>
            Full settings configuration (Team Access &amp; Permissions, Automated Report Email Recipients, and Connection Diagnostics) is restricted. Roles such as <strong>Account Manager</strong>, <strong>Pod Manager</strong>, and <strong>Automation</strong> have read-only access.
          </span>
        </div>
      </div>
    )}
  </div>

      {/* Confirmation modal before updating client status */}
      <StatusConfirmModal
        isOpen={statusConfirmTarget !== null}
        clientName={statusConfirmTarget?.client.name || ""}
        currentStatus={
          statusConfirmTarget
            ? statusConfirmTarget.client.status || (statusConfirmTarget.client.isActive ? "active" : "deactivated")
            : "active"
        }
        targetStatus={statusConfirmTarget?.targetStatus || null}
        isUpdating={isUpdatingStatus}
        onConfirm={handleConfirmStatusChange}
        onCancel={() => setStatusConfirmTarget(null)}
      />

      {/* Invite Team Member Modal */}
      <InviteModal
        isOpen={showInviteModal}
        onClose={() => setShowInviteModal(false)}
        onInvited={refreshMembers}
      />
    </div>
  );
};

export default Settings;
