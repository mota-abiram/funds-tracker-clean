import React, { useState, useEffect, useRef, useLayoutEffect } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import {
  LayoutDashboard,
  FileText,
  Settings,
  LogOut,
  UserPlus,
  PlusCircle,
  Zap,
  Menu,
  UserCog,
  Sparkles,
} from "lucide-react";
import { logout, AuthUser } from "../lib/supabaseAuth";
import { TeamMember } from "../lib/supabase";
import { useTeam } from "../hooks/useTeam";
import InviteModal from "./InviteModal";
import QuickReportModal from "./QuickReportModal";
import AccountSettingsModal from "./AccountSettingsModal";

interface DashboardLayoutProps {
  user: AuthUser | null;
  userMember?: TeamMember;
}

const navLinkExpandedClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center space-x-3 px-3.5 py-2.5 rounded-lg text-xs font-bold uppercase tracking-wider transition-all ${
    isActive
      ? "bg-brand text-ink border-1.5 border-ink shadow-[2px_2px_0px_#111827]"
      : "text-ink hover:bg-white border-1.5 border-transparent hover:border-line"
  }`;

const navLinkCollapsedClass = ({ isActive }: { isActive: boolean }) =>
  `relative flex items-center justify-center w-10 h-10 mx-auto rounded-lg transition-all ${
    isActive
      ? "bg-brand text-ink border-1.5 border-ink shadow-[2px_2px_0px_#111827]"
      : "text-ink hover:bg-white border-1.5 border-transparent hover:border-line"
  }`;

export const DashboardLayout: React.FC<DashboardLayoutProps> = ({ user, userMember }) => {
  const location = useLocation();
  // The content pane scrolls (not the window), so reset it on every page change.
  const scrollRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    scrollRef.current?.scrollTo(0, 0);
  }, [location.pathname]);

  // Extract client slug/id if currently viewing a client's dashboard: /clients/:slug
  const currentClientSlug = location.pathname.startsWith("/clients/")
    ? decodeURIComponent(location.pathname.replace(/^\/clients\//, "").split("/")[0])
    : undefined;

  const [showInviteModal, setShowInviteModal] = useState(false);
  const [showQuickReportModal, setShowQuickReportModal] = useState(false);
  const [showAccountSettingsModal, setShowAccountSettingsModal] = useState(false);
  const [isProfileDropdownOpen, setIsProfileDropdownOpen] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => {
    if (typeof window !== "undefined") {
      return window.innerWidth >= 768;
    }
    return true;
  });

  const { members: teamMembers } = useTeam();
  const pendingRequestsCount = (teamMembers || []).filter(
    (m) => m && m.status === "pending"
  ).length;

  // Role-based restrictions removed: every signed-in user has full edit access.
  const isDeniedRole = false;

  const canEditSettings = !isDeniedRole;

  const profileDropdownRef = useRef<HTMLDivElement>(null);

  // Close profile dropdown when clicking outside
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (
        profileDropdownRef.current &&
        !profileDropdownRef.current.contains(e.target as Node)
      ) {
        setIsProfileDropdownOpen(false);
      }
    };
    if (isProfileDropdownOpen) {
      document.addEventListener("mousedown", handleOutsideClick);
    }
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
    };
  }, [isProfileDropdownOpen]);

  return (
    <div className="h-screen bg-white flex flex-col font-sans overflow-hidden">
      {/* ── Top Header Across Entire Workspace ──────────────────────────────── */}
      <header className="bg-off border-b-1.5 border-ink shrink-0 h-16 z-30">
        <div className="w-full pl-3 sm:pl-3.5 pr-3 sm:pr-6 h-full flex justify-between items-center gap-2 sm:gap-3">
          
          {/* Top Left: Clean Logo & Mobile Menu Toggle */}
          <div className="flex items-center shrink-0">
            {/* Mobile-only menu button to open drawer */}
            <button
              type="button"
              onClick={() => setIsSidebarOpen((prev) => !prev)}
              className="md:hidden w-8 h-8 flex items-center justify-center rounded-lg bg-white border-1.5 border-ink hover:bg-brand text-ink shadow-[1px_1px_0px_#111827] mr-2 cursor-pointer shrink-0"
              title="Toggle navigation menu"
              aria-label="Toggle navigation menu"
            >
              <Menu className="w-4 h-4 stroke-[2.5]" />
            </button>

            <Link
              to="/"
              className="flex items-center space-x-2.5 sm:space-x-3"
              title="Example Agency Budget Tracker"
            >
              <div className="w-9 h-9 sm:w-10 sm:h-10 bg-ink border-1.5 border-ink rounded-lg overflow-hidden flex items-center justify-center p-1.5 shrink-0 shadow-[2px_2px_0px_#111827]">
                <img
                  src="/logo-black.png"
                  alt="Example Agency"
                  className="w-full h-full object-contain"
                />
              </div>

              <div className="text-left hidden sm:block">
                <h1 className="text-sm sm:text-base font-bold tracking-10 uppercase text-ink leading-tight">
                  Example Agency
                </h1>
                <p className="text-[10px] sm:text-[11px] font-medium tracking-8 uppercase text-sub">
                  Budget Tracker
                </p>
              </div>
            </Link>
          </div>

          {/* Top Right: Action Buttons (Quick Report, Add Client) & Circular Profile Menu */}
          <div className="flex items-center space-x-1.5 sm:space-x-3 shrink-0">
            {/* Quick Report Button */}
            <button
              type="button"
              onClick={() => setShowQuickReportModal(true)}
              className="flex items-center space-x-1 sm:space-x-2 px-2 sm:px-3.5 py-1.5 sm:py-2 rounded-lg text-[11px] sm:text-xs font-bold uppercase tracking-wider text-ink bg-white border-1.5 border-ink hover:bg-brand transition-all shadow-[1.5px_1.5px_0px_#111827] sm:shadow-[2px_2px_0px_#111827] cursor-pointer whitespace-nowrap"
              title="Quick client report: Runway preview or full monthly performance report"
            >
              <Zap className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-ink fill-brand shrink-0" />
              <span><span className="hidden sm:inline">Quick </span>Report</span>
            </button>

            {/* Add Client Button (Only for PPC, PPC Lead, and Account Manager) */}
            {canEditSettings && (
              <Link
                to="/add-client"
                className="flex items-center space-x-1 sm:space-x-2 px-2 sm:px-3.5 py-1.5 sm:py-2 rounded-lg text-[11px] sm:text-xs font-bold uppercase tracking-wider text-ink bg-brand border-1.5 border-ink hover:brightness-95 transition-all shadow-[1.5px_1.5px_0px_#111827] sm:shadow-[2px_2px_0px_#111827] cursor-pointer whitespace-nowrap"
                title="Add new agency client"
              >
                <PlusCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span><span className="hidden sm:inline">Add </span>Client</span>
              </Link>
            )}

            {/* User Profile in Circle Shape with Dropdown */}
            {user && (
              <div className="relative pl-0.5 sm:pl-2" ref={profileDropdownRef}>
                {/* Circle Avatar Button */}
                <button
                  type="button"
                  onClick={() => setIsProfileDropdownOpen((prev) => !prev)}
                  className="w-9 h-9 sm:w-10 sm:h-10 rounded-full border-1.5 border-ink bg-brand overflow-hidden flex items-center justify-center font-bold text-xs text-ink shadow-[2px_2px_0px_#111827] hover:scale-105 active:scale-95 transition-all cursor-pointer focus:outline-none"
                  title={`${user.displayName || user.email} (Click for profile & settings)`}
                  aria-label="User Profile Menu"
                  aria-expanded={isProfileDropdownOpen}
                >
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={user.displayName || "User"}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-sm font-extrabold uppercase">
                      {(user.displayName || user.email || "U")[0]}
                    </span>
                  )}
                </button>

                {/* Dropdown Menu on Click */}
                {isProfileDropdownOpen && (
                  <div className="absolute right-0 mt-2.5 w-64 bg-white border-1.5 border-ink rounded-xl shadow-[4px_4px_0px_#111827] overflow-hidden z-[60] animate-in fade-in zoom-in-95 duration-150">
                    {/* User Profile Header inside dropdown */}
                    <div className="p-3.5 bg-off border-b-1.5 border-line">
                      <div className="flex items-center space-x-2.5">
                        <div className="w-9 h-9 rounded-full border-1.5 border-ink bg-brand overflow-hidden flex items-center justify-center font-bold text-xs text-ink shrink-0">
                          {user.photoURL ? (
                            <img
                              src={user.photoURL}
                              alt="Profile"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-xs font-bold uppercase">
                              {(user.displayName || user.email || "U")[0]}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-ink truncate leading-tight">
                            {user.displayName || "Staff Member"}
                          </p>
                          <p className="text-[11px] text-sub truncate leading-tight mt-0.5">
                            {user.email}
                          </p>
                        </div>
                      </div>

                      <div className="mt-2.5 flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-ink bg-brand border border-ink px-1.5 py-0.5 rounded shadow-[1px_1px_0px_#111827]">
                          {userMember?.role || "Staff Member"}
                        </span>
                        <span className="text-[10px] font-semibold text-sub">
                          Example Agency
                        </span>
                      </div>
                    </div>

                    {/* Menu Options */}
                    <div className="p-1.5 space-y-1">
                      {/* Account Settings */}
                      <button
                        type="button"
                        onClick={() => {
                          setIsProfileDropdownOpen(false);
                          setShowAccountSettingsModal(true);
                        }}
                        className="w-full flex items-center space-x-2.5 px-3 py-2 rounded-lg text-xs font-bold text-ink hover:bg-brand transition-colors text-left cursor-pointer"
                      >
                        <UserCog className="w-4 h-4 text-ink shrink-0" />
                        <span>Account Settings</span>
                      </button>

                      <div className="border-t border-line my-1" />

                      {/* Sign Out */}
                      <button
                        type="button"
                        onClick={() => {
                          setIsProfileDropdownOpen(false);
                          logout();
                        }}
                        className="w-full flex items-center space-x-2.5 px-3 py-2 rounded-lg text-xs font-bold text-danger hover:bg-danger hover:text-white transition-colors text-left cursor-pointer"
                      >
                        <LogOut className="w-4 h-4 shrink-0" />
                        <span>Sign Out</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

        </div>
      </header>

      {/* ── Main Workspace with Left Pane & Small 3-Line Box Toggle ───────────── */}
      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        {/* Mobile Backdrop when expanded */}
        {isSidebarOpen && (
          <div
            className="md:hidden fixed inset-0 top-16 bg-black/60 z-40 backdrop-blur-xs animate-in fade-in duration-150"
            onClick={() => setIsSidebarOpen(false)}
          />
        )}

        {/* ── Left Pane ──────────────────────────────────────────────────────── */}
        {isSidebarOpen ? (
          /* EXPANDED PANE (Drawer on mobile, static sidebar on desktop) */
          <aside className="fixed md:static inset-y-0 left-0 top-16 md:top-0 w-64 bg-off border-r-1.5 border-ink flex flex-col shrink-0 h-[calc(100vh-4rem)] md:h-full overflow-y-auto transition-all duration-200 z-50 shadow-2xl md:shadow-none">
            {/* Top Bar of Left Pane: Small 3-Line Box (☰) to collapse */}
            <div className="p-3.5 border-b-1.5 border-line flex items-center justify-between bg-white">
              <div className="flex items-center space-x-2.5">
                <button
                  type="button"
                  onClick={() => setIsSidebarOpen(false)}
                  className="w-9 h-9 flex items-center justify-center rounded-lg bg-white border-1.5 border-ink hover:bg-brand text-ink shadow-[1px_1px_0px_#111827] transition-all cursor-pointer"
                  title="Click 3-line box to collapse pane"
                  aria-label="Collapse navigation pane"
                >
                  <Menu className="w-4 h-4 stroke-[2.5]" />
                </button>
                <div>
                  <span className="text-xs font-extrabold uppercase tracking-wider text-ink block leading-tight">
                    Navigation
                  </span>
                  <span className="text-[10px] font-medium uppercase tracking-wider text-sub block">
                    Workspace Menu
                  </span>
                </div>
              </div>
            </div>

            <div className="p-4 space-y-6 flex-1">
              {/* Navigation Menu Links */}
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-12 text-sub block px-1 mb-2">
                  Sections
                </span>
                <nav className="space-y-1.5">
                  <NavLink
                    to="/"
                    end
                    onClick={() => {
                      if (window.innerWidth < 768) setIsSidebarOpen(false);
                    }}
                    className={navLinkExpandedClass}
                  >
                    <LayoutDashboard className="w-4 h-4 shrink-0" />
                    <span>Dashboard</span>
                  </NavLink>

                  <NavLink
                    to="/reports"
                    onClick={() => {
                      if (window.innerWidth < 768) setIsSidebarOpen(false);
                    }}
                    className={navLinkExpandedClass}
                  >
                    <FileText className="w-4 h-4 shrink-0" />
                    <span>Reports</span>
                  </NavLink>

                  <NavLink
                    to="/planner"
                    onClick={() => {
                      if (window.innerWidth < 768) setIsSidebarOpen(false);
                    }}
                    className={navLinkExpandedClass}
                  >
                    <Sparkles className="w-4 h-4 shrink-0" />
                    <span>Keyword Planner</span>
                  </NavLink>

                  <NavLink
                    to="/settings"
                    onClick={() => {
                      if (window.innerWidth < 768) setIsSidebarOpen(false);
                    }}
                    className={navLinkExpandedClass}
                  >
                    <Settings className="w-4 h-4 shrink-0" />
                    <span className="flex-1">Settings</span>
                    {pendingRequestsCount > 0 && (
                      <span
                        className="bg-[#dc2626] text-white text-[10px] font-extrabold px-1.5 py-0.2 rounded-full border border-ink shadow-[1px_1px_0px_#111827]"
                        title={`${pendingRequestsCount} pending staff access request(s)`}
                      >
                        {pendingRequestsCount}
                      </span>
                    )}
                  </NavLink>
                </nav>
              </div>

              {/* Team Actions (Only for PPC, PPC Lead, and Account Manager) */}
              {canEditSettings && (
                <div>
                  <span className="text-[10px] font-extrabold uppercase tracking-12 text-sub block px-1 mb-2">
                    Team
                  </span>
                  <div className="space-y-2">
                    {/* Invite Member Button */}
                    <button
                      type="button"
                      onClick={() => {
                        if (window.innerWidth < 768) setIsSidebarOpen(false);
                        setShowInviteModal(true);
                      }}
                      className="w-full flex items-center space-x-3 px-3.5 py-2.5 rounded-lg text-xs font-bold uppercase tracking-wider text-ink bg-white border-1.5 border-ink hover:bg-brand transition-all shadow-[2px_2px_0px_#111827] text-left cursor-pointer"
                      title="Invite a new team member with Name, Email & Role"
                    >
                      <UserPlus className="w-4 h-4 shrink-0" />
                      <span>Invite Member</span>
                    </button>
                  </div>
                </div>
              )}
            </div>


          </aside>
        ) : (
          /* COLLAPSED PANE (Desktop slim rail, hidden on mobile) */
          <aside className="hidden md:flex w-14 sm:w-16 bg-off border-r-1.5 border-ink flex-col shrink-0 h-full transition-all duration-200 z-20 items-center py-3.5 space-y-4">
            {/* The small 3-line box: Click to OPEN pane */}
            <button
              type="button"
              onClick={() => setIsSidebarOpen(true)}
              className="w-9 h-9 flex items-center justify-center rounded-lg bg-brand border-1.5 border-ink hover:brightness-95 text-ink shadow-[2px_2px_0px_#111827] transition-all cursor-pointer"
              title="Click 3-line box to open pane"
              aria-label="Open navigation pane"
            >
              <Menu className="w-4 h-4 stroke-[2.5]" />
            </button>

            <div className="w-8 border-b-1.5 border-line" />

            {/* Compact Nav icons */}
            <nav className="space-y-2 w-full px-2 flex flex-col items-center">
              <NavLink to="/" end className={navLinkCollapsedClass} title="Dashboard">
                <LayoutDashboard className="w-4 h-4 shrink-0" />
              </NavLink>

              <NavLink to="/reports" className={navLinkCollapsedClass} title="Reports">
                <FileText className="w-4 h-4 shrink-0" />
              </NavLink>

              <NavLink to="/planner" className={navLinkCollapsedClass} title="Keyword & Budget Planner">
                <Sparkles className="w-4 h-4 shrink-0" />
              </NavLink>

              <NavLink
                to="/settings"
                className={navLinkCollapsedClass}
                title={`Settings${pendingRequestsCount > 0 ? ` (${pendingRequestsCount} pending approval)` : ""}`}
              >
                <Settings className="w-4 h-4 shrink-0" />
                {pendingRequestsCount > 0 && (
                  <span className="absolute top-1 right-1 w-2.5 h-2.5 bg-[#dc2626] rounded-full border border-ink shadow-[1px_1px_0px_#111827]" />
                )}
              </NavLink>
            </nav>

            <div className="w-8 border-b-1.5 border-line" />

            {/* Compact Invite Member Icon Button */}
            <button
              type="button"
              onClick={() => setShowInviteModal(true)}
              className="w-10 h-10 flex items-center justify-center rounded-lg bg-white border-1.5 border-ink hover:bg-brand text-ink shadow-[1px_1px_0px_#111827] transition-all cursor-pointer"
              title="Invite Member"
              aria-label="Invite Member"
            >
              <UserPlus className="w-4 h-4 shrink-0" />
            </button>
          </aside>
        )}

        {/* ── Right Main Workspace Content ────────────────────────────────────── */}
        <div ref={scrollRef} className="flex-1 flex flex-col min-w-0 h-full overflow-y-auto overflow-x-hidden [overflow-anchor:none]">
          <main className="flex-1 max-w-7xl w-full mx-auto p-3.5 sm:p-6 md:p-8 pb-24 sm:pb-12">
            <Outlet context={{ user, userMember }} />
          </main>

          {/* Footer */}
          <footer className="bg-off border-t-1.5 border-ink py-4 text-center text-xs font-normal tracking-3 text-sub shrink-0">
            &copy; {new Date().getFullYear()} Example Agency. All rights reserved.
          </footer>
        </div>
      </div>

      {/* Modal for Quick Client Report */}
      <QuickReportModal
        isOpen={showQuickReportModal}
        onClose={() => setShowQuickReportModal(false)}
        activeSlug={currentClientSlug}
      />

      {/* Modal for Account Settings */}
      <AccountSettingsModal
        isOpen={showAccountSettingsModal}
        onClose={() => setShowAccountSettingsModal(false)}
        user={user}
        userMember={userMember}
      />

      {/* Modal for inviting new team members */}
      <InviteModal
        isOpen={showInviteModal}
        onClose={() => setShowInviteModal(false)}
        currentUserEmail={user?.email || ""}
      />
    </div>
  );
};

export default DashboardLayout;
