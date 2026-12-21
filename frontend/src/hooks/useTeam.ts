import { useState, useEffect, useCallback } from "react";
import {
  supabase,
  getTeamMembers,
  getReportRecipientEmails,
  TeamMember,
  isEmailAuthorized,
} from "../lib/supabase";
import { AuthUser } from "../lib/supabaseAuth";

export function useTeam(user?: AuthUser | null) {
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [internalRecipients, setInternalRecipients] = useState<string[]>([]);
  // False until the first team fetch finishes. Signed-out visitors never fetch.
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const fetchMembers = useCallback(async () => {
    try {
      const [data, recipients] = await Promise.all([
        getTeamMembers(),
        getReportRecipientEmails(),
      ]);
      setMembers(data);
      setInternalRecipients(recipients);
      setError(null);
    } catch (err: any) {
      console.error("Failed to load team members:", err);
      setError(err);
    } finally {
      setHasLoaded(true);
    }
  }, []);

  useEffect(() => {
    // If user is explicitly passed as null, user is not authenticated yet.
    // Skip making unauthorized requests to Supabase team_members.
    if (user === null) {
      return;
    }

    fetchMembers();

    // Realtime postgres changes on public.team_members
    const channelId = `team-realtime-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const channel = supabase
      .channel(channelId)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "team_members" },
        () => {
          fetchMembers();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user, fetchMembers]);

  const checkUserAccess = useCallback(
    (email: string | null | undefined) => {
      return isEmailAuthorized(email, members, internalRecipients);
    },
    [members, internalRecipients]
  );

  // Derived during render so the access check never runs against a not-yet-fetched team list.
  const loading = user !== null && !hasLoaded;

  return {
    members,
    internalRecipients,
    loading,
    error,
    refreshMembers: fetchMembers,
    checkUserAccess,
  };
}

