import React, { useState, useEffect } from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { onAuthStateChanged, AuthUser, logout, notifyAccessRequest } from "./lib/supabaseAuth";
import { useTeam } from "./hooks/useTeam";
import { saveTeamMember, TeamMember } from "./lib/supabase";
import { Lock, LogOut, CheckCircle2, AlertCircle } from "lucide-react";
import LoginView from "./components/LoginView";
import DashboardLayout from "./components/Dashboard";
import Home from "./pages/Home";
import ClientDetail from "./pages/ClientDetail";
import Settings from "./pages/Settings";
import Reports from "./pages/Reports";
import AddClient from "./pages/AddClient";
import KeywordPlanner from "./pages/KeywordPlanner";
import OpenClient from "./pages/OpenClient";
import "./index.css";

const AccessRestrictedView: React.FC<{
  user: AuthUser;
  members: TeamMember[];
  onRefresh: () => void;
}> = ({ user, members, onRefresh }) => {
  const userEmail = (user.email || "").trim().toLowerCase();
  const existingPending = members.find(
    (m) => m && m.email.toLowerCase() === userEmail && m.status === "pending"
  );

  const [name, setName] = useState(existingPending?.name || user.displayName || "");
  const [role, setRole] = useState(existingPending?.role || "Account Manager");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasRequested, setHasRequested] = useState(Boolean(existingPending));
  const [error, setError] = useState<string | null>(null);

  const handleRequestAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Please enter your full name.");
      return;
    }
    setIsSubmitting(true);
    setError(null);
    try {
      // 1. Send via backend API server: automatically saves to Supabase and emails all administrators
      let apiSuccess = false;
      try {
        const res = await fetch("/api/request-access", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: name.trim(),
            email: user.email || "",
            role,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data.success) {
            apiSuccess = true;
          }
        }
      } catch (apiErr) {
        console.warn("Could not reach /api/request-access, attempting client-side fallback:", apiErr);
      }

      // 2. Client-side Supabase write fallback
      try {
        await saveTeamMember({
          name: name.trim(),
          email: user.email || "",
          role,
          status: "pending",
          invitedBy: "Self-Requested",
        });
      } catch (saveErr) {
        if (!apiSuccess) {
          console.warn("Client-side saveTeamMember failed:", saveErr);
        }
      }

      // 3. Client-side email notification fallback
      if (!apiSuccess) {
        try {
          await notifyAccessRequest({
            name: name.trim(),
            email: user.email || "",
            role,
          });
        } catch (notifyErr) {
          console.warn("Could not dispatch internal admin alert email:", notifyErr);
        }
      }

      setHasRequested(true);
      onRefresh();
    } catch (err: any) {
      console.error("Access request error:", err);
      setError(err.message || "Failed to submit request.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-off flex flex-col items-center justify-center py-12 px-6 font-sans">
      <div className="max-w-md w-full card p-8">
        <div className="text-center mb-6">
          <div className="w-14 h-14 bg-[#fef2f2] border-1.5 border-[#dc2626] rounded-xl flex items-center justify-center mx-auto mb-3 shadow-[2px_2px_0px_#111827]">
            <Lock className="w-7 h-7 text-[#dc2626]" />
          </div>
          <h1 className="text-2xl font-bold tracking-2 text-ink">
            Access Approval Required
          </h1>
          <p className="inline-block mt-1.5 badge bg-[#fef2f2] text-[#dc2626] border border-[#dc2626] text-[11px] font-bold uppercase">
            Internal Team Approval
          </p>
          <p className="mt-3 text-xs text-sub leading-relaxed">
            Signed in as <strong className="text-ink">{user.email}</strong>. This portal is restricted to authorized Example Agency staff and requires approval from the internal team.
          </p>
        </div>

        {hasRequested ? (
          <div className="p-4 bg-[#f0fdf4] border-1.5 border-[#15803d] rounded-lg text-center mb-6 shadow-sm">
            <CheckCircle2 className="w-6 h-6 text-[#15803d] mx-auto mb-2" />
            <p className="text-sm font-bold text-[#15803d]">Access Request Submitted!</p>
            <p className="text-xs text-sub mt-1 leading-relaxed">
              Your request has been queued for administrator approval. Once Virupaksh or the internal team approves your access, you will be logged into the dashboard automatically.
            </p>
            <div className="flex items-center justify-center gap-2 mt-3.5">
              <button
                type="button"
                onClick={onRefresh}
                className="btn-primary text-xs py-1.5 px-3.5 font-semibold cursor-pointer"
              >
                Check Status Again
              </button>
              <button
                type="button"
                onClick={() => setHasRequested(false)}
                className="btn-secondary text-xs py-1.5 px-3 font-semibold text-sub cursor-pointer"
              >
                Edit Request
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleRequestAccess} className="space-y-3.5 mb-6 bg-off p-4 rounded-lg border-1.5 border-line">
            <div className="flex items-center gap-1.5 text-xs font-bold text-ink uppercase tracking-wider mb-1">
              <AlertCircle className="w-3.5 h-3.5 text-[#d97706]" />
              <span>Request Staff Access</span>
            </div>

            {error && (
              <div className="p-2.5 rounded bg-[#fef2f2] text-[#dc2626] text-xs font-semibold border border-danger/30">
                {error}
              </div>
            )}

            <div>
              <label className="text-[11px] font-semibold text-sub block mb-1">Full Name</label>
              <input
                type="text"
                required
                placeholder="e.g. Rahul Sharma"
                value={name}
                onChange={(e) => setName(e.target.value.replace(/[^a-zA-Z\s\-'.]/g, ""))}
                maxLength={50}
                className="input-field text-xs py-2 bg-white"
                disabled={isSubmitting}
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-sub block mb-1">Your Email</label>
              <input
                type="text"
                value={user.email || ""}
                disabled
                className="input-field text-xs py-2 bg-line text-muted cursor-not-allowed"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-sub block mb-1">Assigned Role</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="input-field text-xs py-2 bg-white cursor-pointer font-medium"
                disabled={isSubmitting}
              >
                <option value="Account Manager">Account Manager</option>
                <option value="Pod Manager">Pod Manager</option>
                <option value="PPC">PPC</option>
                <option value="Performance Marketer">Performance Marketer</option>
                <option value="Performance Team Lead">Performance Team Lead</option>
                <option value="Management">Management / Executive</option>
                <option value="Automation Team">Automation Team</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="btn-primary w-full text-xs py-2 font-bold uppercase tracking-wider mt-1 cursor-pointer"
            >
              {isSubmitting ? "Submitting Request..." : "Submit Access Request"}
            </button>
          </form>
        )}

        <button
          onClick={logout}
          className="btn-secondary w-full text-xs flex items-center justify-center gap-2 py-2 cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out &amp; Use Another Account</span>
        </button>
      </div>
    </div>
  );
};

const App: React.FC = () => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const { members, loading: teamLoading, checkUserAccess, refreshMembers } = useTeam(user);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged((currentUser) => {
      setUser(currentUser);
      setAuthLoading(false);
    });
    return () => unsubscribe();
  }, []);

  if (authLoading || (user && teamLoading)) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center font-sans">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-4 border-line border-t-brand mx-auto mb-4"></div>
          <p className="text-sm font-medium tracking-3 text-sub">
            Validating agency staff credentials &amp; permissions...
          </p>
        </div>
      </div>
    );
  }

  // Multi-method login: OAuth (Google), Email + 2-Step OTP, and Passkeys
  if (!user) {
    return <LoginView />;
  }

  // Check invitation and email permissions
  const access = checkUserAccess(user.email);
  if (!access.authorized) {
    return <AccessRestrictedView user={user} members={members} onRefresh={refreshMembers} />;
  }

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<DashboardLayout user={user} userMember={access.member} />}>
          <Route index element={<Home />} />
          <Route path="reports" element={<Reports />} />
          <Route path="planner" element={<KeywordPlanner />} />
          <Route path="clients/:slug" element={<ClientDetail />} />
          <Route path="open" element={<OpenClient />} />
          <Route path="settings" element={<Settings />} />
          <Route path="add-client" element={<AddClient />} />
          <Route path="clients/new" element={<Navigate to="/add-client" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
};

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error("Dashboard caught rendering error:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-off flex flex-col items-center justify-center p-6 font-sans">
          <div className="card max-w-lg w-full p-8 text-center border-2 border-danger">
            <div className="w-12 h-12 rounded-full bg-[#fef2f2] border-1.5 border-danger flex items-center justify-center mx-auto mb-3">
              <AlertCircle className="w-6 h-6 text-danger" />
            </div>
            <h2 className="text-xl font-bold text-ink mb-1 tracking-tight">Something went wrong</h2>
            <p className="text-xs text-sub mb-4">
              An unexpected error occurred while loading this view. You can reload or return to the dashboard.
            </p>
            {this.state.error && (
              <pre className="text-[11px] font-mono text-left bg-white p-3 rounded border border-line text-danger overflow-x-auto mb-4">
                {this.state.error.message}
              </pre>
            )}
            <div className="flex gap-2 justify-center">
              <button
                onClick={() => window.location.reload()}
                className="btn-primary text-xs py-2 px-4"
              >
                Reload Page
              </button>
              <button
                onClick={() => {
                  this.setState({ hasError: false, error: null });
                  window.location.href = "/";
                }}
                className="btn-secondary text-xs py-2 px-4"
              >
                Go to Dashboard
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
