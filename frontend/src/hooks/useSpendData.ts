import { useState, useEffect } from "react";
import { SpendSnapshot } from "./useClients";
import {
  getSupabaseClientSnapshots,
  supabase,
} from "../lib/supabase";

export const useSpendData = (clientId: string | undefined) => {
  const [history, setHistory] = useState<SpendSnapshot[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!clientId) {
      setLoading(false);
      return;
    }

    // ── Supabase Provider ──────────────────────────────────────────────────
    const loadHistory = async () => {
      try {
        const data = await getSupabaseClientSnapshots(clientId, 60);
        setHistory(data);
        setLoading(false);
      } catch (err) {
        console.error("Error fetching historical spend data from Supabase:", err);
        setLoading(false);
      }
    };

    loadHistory();

    // Realtime subscription for this client's snapshots
    const channelId = `history-${clientId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const channel = supabase
      .channel(channelId)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "spend_snapshots",
          filter: `client_id=eq.${clientId}`,
        },
        () => {
          loadHistory();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [clientId]);

  return { history, loading };
};
