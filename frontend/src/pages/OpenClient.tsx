import React from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useClients, Client } from "../hooks/useClients";

/**
 * Deep-link entry from the trackr (QC Sheet) dashboard's Google / Meta buttons:
 *   /open?google=<customer id>&meta=<ad account id>&name=<client name>&tab=google|meta
 *
 * trackr only knows a client's ad-account IDs and its own client name, never
 * this app's slug, so the match happens here, behind sign-in, then redirects
 * to the client page. Match order mirrors trackr's useFundsRunway: Google ID,
 * then Meta ID (often shared across a client's projects, so narrowed by name),
 * then name alone. An ambiguous match is never guessed.
 */

const digits = (v?: string | null) => (v || "").replace(/\D/g, "");
const normaliseName = (v?: string | null) => (v || "").toLowerCase().replace(/[^a-z0-9]/g, "");

export const findClient = (
  clients: Client[],
  google: string,
  meta: string,
  names: string[]
): Client | undefined => {
  const g = digits(google);
  const m = digits(meta);
  const wanted = names.map(normaliseName).filter(Boolean);
  const nameMatches = (c: Client) => wanted.includes(normaliseName(c.name));

  if (g) {
    const byGoogle = clients.find((c) => digits(c.googleAdsCustomerId) === g);
    if (byGoogle) return byGoogle;
  }
  const byMeta = m ? clients.filter((c) => (c.metaAdAccountIds || []).some((id) => digits(id) === m)) : [];
  return byMeta.find(nameMatches) ?? clients.find(nameMatches) ?? (byMeta.length === 1 ? byMeta[0] : undefined);
};

export const OpenClient: React.FC = () => {
  const [params] = useSearchParams();
  const { clients, loading } = useClients();

  if (loading) {
    return <p className="py-20 text-center text-sub font-medium">Opening client…</p>;
  }

  const tab = params.get("tab") === "meta" ? "meta" : "google";
  const client = findClient(clients, params.get("google") || "", params.get("meta") || "", params.getAll("name"));

  if (client) {
    return <Navigate to={`/clients/${client.slug}?tab=${tab}`} replace />;
  }

  return (
    <div className="text-center py-20 card">
      <h3 className="text-lg font-semibold text-ink mb-2">Client not found</h3>
      <p className="text-sub mb-6 font-medium">
        This client isn't set up in SpendFlow yet, or its ad account IDs don't match.
      </p>
      <Link to="/" className="btn-primary">
        <ArrowLeft className="w-4 h-4 mr-2" /> Back to Dashboard
      </Link>
    </div>
  );
};

export default OpenClient;
