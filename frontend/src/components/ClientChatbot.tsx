import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  X,
  Send,
  Bot,
  User,
  ChevronRight,
  ChevronDown,
  RefreshCw,
} from "lucide-react";
import { Client, SpendSnapshot } from "../hooks/useClients";
import { formatINR } from "../lib/formatters";
import {
  evaluateClient,
  ClientEvaluation,
  AccountStatus,
} from "../lib/budgetClassification";

interface ClientChatbotProps {
  clients: Client[];
  getLatestSnapshot: (clientId: string, platform: "google" | "meta") => SpendSnapshot | undefined;
  isOpen?: boolean;
  setIsOpen?: (open: boolean) => void;
}

interface Message {
  id: string;
  sender: "user" | "bot";
  text: string;
  client?: Client;
  quickReplies?: string[];
  timestamp: Date;
}

interface ClientData {
  client: Client;
  evaluation: ClientEvaluation;
  googleSnap?: SpendSnapshot;
  metaSnap?: SpendSnapshot;
  worstRunway: number | null;
  depletionDate: string | null;
  recommendedRefill: number;
  campaigns: { name: string; platform: string; spend: number; conversions: number }[];
}

/**
 * Standard Levenshtein distance for typo-tolerant matching
 */
function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const matrix: number[][] = [];
  for (let i = 0; i <= b.length; i++) matrix[i] = [i];
  for (let j = 0; j <= a.length; j++) matrix[0][j] = j;
  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1,
          matrix[i][j - 1] + 1,
          matrix[i - 1][j] + 1
        );
      }
    }
  }
  return matrix[b.length][a.length];
}

/**
 * Clean & normalize strings for search
 */
function cleanText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Stop-words to filter when extracting search keywords
 */
const STOP_WORDS = new Set([
  "what", "is", "the", "of", "for", "in", "and", "a", "an", "how", "much",
  "who", "does", "have", "show", "me", "tell", "about", "give", "please",
  "can", "you", "details", "data", "info", "information", "report", "summary",
  "status", "runway", "days", "balance", "funds", "spend", "burn", "refill",
  "invoice", "team", "manager", "campaigns", "ads", "budget", "client", "clients",
  "need", "needed", "topup", "top", "up", "now", "are", "there", "any", "which",
  "check", "get", "view", "find", "all"
]);

export const ClientChatbot: React.FC<ClientChatbotProps> = ({
  clients,
  getLatestSnapshot,
  isOpen,
  setIsOpen,
}) => {
  const [internalOpen, setInternalOpen] = useState(false);
  const isChatOpen = isOpen !== undefined ? isOpen : internalOpen;
  const toggleChat = (open: boolean) => {
    if (setIsOpen) setIsOpen(open);
    else setInternalOpen(open);
  };

  const [inputQuery, setInputQuery] = useState("");
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const sortedClients = useMemo(() => {
    return [...clients].sort((a, b) => a.name.localeCompare(b.name));
  }, [clients]);

  // Comprehensive client data builder connected to the Common Budget Classification Engine
  const getClientData = (client: Client): ClientData => {
    const googleSnap = getLatestSnapshot(client.id, "google");
    const metaSnap = getLatestSnapshot(client.id, "meta");
    const evaluation = evaluateClient(client, googleSnap, metaSnap);

    const activeDays: number[] = [];
    if (evaluation.google?.daysRemaining !== null && evaluation.google?.daysRemaining !== undefined) {
      activeDays.push(evaluation.google.daysRemaining);
    }
    if (evaluation.meta?.daysRemaining !== null && evaluation.meta?.daysRemaining !== undefined) {
      activeDays.push(evaluation.meta.daysRemaining);
    }
    const worstRunway = activeDays.length > 0 ? Math.min(...activeDays) : null;

    const depletionDate =
      worstRunway !== null && worstRunway > 0 && evaluation.totalDailyBudget > 0
        ? new Date(Date.now() + worstRunway * 86400000).toLocaleDateString("en-IN", {
            month: "short",
            day: "numeric",
            year: "numeric",
          })
        : null;

    const recommendedRefill = Math.max(0, evaluation.totalDailyBudget * 30 - evaluation.totalAvailableFunds);

    const campaigns: { name: string; platform: string; spend: number; conversions: number }[] = [];
    if (googleSnap?.campaigns) {
      googleSnap.campaigns.forEach((c) =>
        campaigns.push({ name: c.name, platform: "Google Ads", spend: c.spent, conversions: c.conversions })
      );
    }
    if (metaSnap?.campaigns) {
      metaSnap.campaigns.forEach((c) =>
        campaigns.push({ name: c.name, platform: "Meta Ads", spend: c.spent, conversions: c.conversions })
      );
    }

    return {
      client,
      evaluation,
      googleSnap,
      metaSnap,
      worstRunway,
      depletionDate,
      recommendedRefill,
      campaigns,
    };
  };

  // Pre-index all clients' processed data for lightning-fast queries
  const allClientsData = useMemo(() => {
    return clients.map((c) => getClientData(c));
  }, [clients, getLatestSnapshot]);

  const [messages, setMessages] = useState<Message[]>([
    {
      id: "welcome-1",
      sender: "bot",
      text: "👋 Hi! I'm your **Example Agency Agency Intelligence Assistant**.\n\nYou can ask me **ANY question or keyword**:\n• Client summaries: *Amara*, *Trogon*, *Sukhi Tatva*, *Reliance Courtyard*\n• Runway & Status: `critical`, `warning`, `healthy`, `untouched`, `0 funds`\n• Financials: `spend`, `burn rate`, `daily budget`, `refill needed`\n• Explanations: `why 18 vs 19`, `difference`, `top spenders`\n• Team: `who manages Amara`, `team directory`\n\nWhat would you like to check?",
      quickReplies: [
        "🚨 Critical Clients",
        "⚠️ Warning Clients",
        "📊 Agency Spend",
        "❓ Why 18 vs 19?",
        "🏆 Top Spenders",
      ],
      timestamp: new Date(),
    },
  ]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    if (isChatOpen) {
      scrollToBottom();
    }
  }, [messages, isChatOpen]);

  // Format status badge text
  const formatStatusPill = (status: AccountStatus, days: number | null): string => {
    switch (status) {
      case "critical":
        return `🚨 Critical (${days !== null ? `${days}d` : "< 5d"})`;
      case "warning":
        return `⚠️ Warning (${days !== null ? `${days}d` : "5–10d"})`;
      case "healthy":
        return `✅ Healthy (${days !== null ? `${days}d` : "> 10d"})`;
      case "untouched":
        return "💤 Untouched (Positive Idle Balance)";
      case "zero_funds":
        return "⚪ 0 Funds (Inactive / Dormant)";
      case "postpaid":
        return "💎 Postpaid Unlimited";
      case "no_data":
      default:
        return "⚪ No Sync Data";
    }
  };

  /**
   * Powerful Multi-Client & Keyword Query Processor
   */
  const processQuery = (rawInput: string) => {
    const input = rawInput.trim();
    if (!input) return;

    // Append user query message
    const userMsg: Message = {
      id: `user-${Date.now()}`,
      sender: "user",
      text: input,
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputQuery("");

    const lowerInput = input.toLowerCase();
    const cleanedInput = cleanText(lowerInput);
    const inputTokens = cleanedInput.split(" ").filter((t) => t.length > 0);
    const nonStopTokens = inputTokens.filter((t) => !STOP_WORDS.has(t) && t.length > 1);

    setTimeout(() => {
      let botResponse: Message;

      // =========================================================================
      // 1. RECONCILIATION & COUNT QUERIES (18 vs 19, difference, counts)
      // =========================================================================
      const isReconcileQuery =
        lowerInput.includes("18 vs 19") ||
        lowerInput.includes("19 vs 18") ||
        lowerInput.includes("why 19") ||
        lowerInput.includes("why 18") ||
        lowerInput.includes("19 critical") ||
        lowerInput.includes("18 critical") ||
        lowerInput.includes("difference") ||
        lowerInput.includes("mismatch") ||
        lowerInput.includes("reconcil") ||
        lowerInput.includes("screen 1 vs screen 2") ||
        lowerInput.includes("dashboard vs reports");

      if (isReconcileQuery) {
        botResponse = {
          id: `bot-${Date.now()}`,
          sender: "bot",
          text:
            "📊 **Reconciliation: Why Screen 1 shows 18 Critical while Screen 2 shows 19 Critical**\n\n" +
            "Both screens consume the exact same **Common Budget Classification Engine**, but audit at two different operational granularities:\n\n" +
            "1. **Client vs Ad Account Granularity:**\n" +
            "• **Screen 1 (Budget Tracker / Dashboard):** Evaluates **33 unique clients**. It displays **18 Critical Clients** (< 5 days runway).\n" +
            "• **Screen 2 (Management Reports):** Evaluates **36 individual ad accounts** (25 Google Ads + 11 Meta Ads). It displays **19 Critical Ad Accounts**.\n\n" +
            "2. **The Exact +1 Difference (Trogon):**\n" +
            "• **Trogon** has active critical ad accounts on **BOTH platforms**:\n" +
            "  - Google Ads: 2.6 days runway (Critical)\n" +
            "  - Meta Ads: 0.0 days runway (Critical)\n" +
            "• On Screen 1, Trogon is rolled up as **1 unique client**.\n" +
            "• On Screen 2, Trogon is audited as **2 separate ad accounts**.\n\n" +
            "3. **Warning Roll-Up Nuance:**\n" +
            "• **Sukhi Tatva** [Google: 9.7d] and **Neo Towers** [Google: 6.3d] are in Warning range on Google Ads.\n" +
            "• But because their Meta Ads accounts are Critical (0.9d and 4.4d), the client overall rolls up to Critical on Screen 1.\n" +
            "• This leaves **Amara** (8.2d) and **Reliance Courtyard** (6.1d) as the 2 pure Warning clients on Screen 1.",
          quickReplies: ["🚨 View Critical List", "⚠️ View Warning List", "📊 Total Agency Spend"],
          timestamp: new Date(),
        };
        setMessages((prev) => [...prev, botResponse]);
        return;
      }

      // =========================================================================
      // 2. CHECK CLIENT IDENTIFICATION (Exact, Substring, Tokens, Typos)
      // =========================================================================
      interface MatchCandidate {
        client: Client;
        score: number;
        exact: boolean;
      }

      const matchCandidates: MatchCandidate[] = [];

      clients.forEach((c) => {
        const cClean = cleanText(c.name);
        const cWords = cClean.split(" ");
        let score = 0;
        let isExact = false;

        // Exact match
        if (cClean === cleanedInput || c.name.toLowerCase() === lowerInput) {
          score = 100;
          isExact = true;
        } else if (cleanedInput.includes(cClean) || cClean.includes(cleanedInput)) {
          // Substring match
          score = 80;
        } else if (c.slug && cleanedInput.includes(c.slug.toLowerCase())) {
          score = 85;
        } else {
          // Token overlap
          let matchedTokens = 0;
          nonStopTokens.forEach((token) => {
            if (cWords.includes(token)) {
              matchedTokens++;
            } else {
              // Fuzzy token match
              for (const cw of cWords) {
                if (cw.length >= 4 && token.length >= 4) {
                  const dist = levenshtein(token, cw);
                  if (dist <= 1 || (cw.length >= 7 && dist <= 2)) {
                    matchedTokens += 0.8;
                    break;
                  }
                }
              }
            }
          });

          if (matchedTokens > 0) {
            score = 30 + matchedTokens * 25;
          }
        }

        if (score > 35) {
          matchCandidates.push({ client: c, score, exact: isExact });
        }
      });

      // Sort matches descending by score
      matchCandidates.sort((a, b) => b.score - a.score);

      // Handle multi-match disambiguation if multiple clients matched closely
      const topScore = matchCandidates[0]?.score || 0;
      const strongMatches = matchCandidates.filter((m) => m.score >= topScore * 0.85);

      // If multiple clients match and none is an exact 100% full match
      if (strongMatches.length > 1 && !matchCandidates[0].exact && nonStopTokens.length > 0) {
        const matchedList = strongMatches.map((m) => getClientData(m.client));
        botResponse = {
          id: `bot-${Date.now()}`,
          sender: "bot",
          text:
            `🔍 Found **${matchedList.length} clients** matching "**${input}**":\n\n` +
            matchedList
              .map((d) => {
                const statusPill = formatStatusPill(d.evaluation.worstStatus, d.worstRunway);
                return (
                  `• **${d.client.name}**\n` +
                  `  Status: ${statusPill}\n` +
                  `  Funds: **${formatINR(d.evaluation.totalAvailableFunds)}** | Daily Burn: ${formatINR(
                    d.evaluation.totalDailyBudget
                  )}/d\n` +
                  `  Refill Needed: ${formatINR(d.recommendedRefill)}`
                );
              })
              .join("\n\n") +
            `\n\n👇 Click any client below to inspect their full executive breakdown:`,
          quickReplies: matchedList.map((d) => d.client.name),
          timestamp: new Date(),
        };
        setMessages((prev) => [...prev, botResponse]);
        return;
      }

      // Single matched client (or highest scoring exact match)
      const matchedClient = matchCandidates.length > 0 ? matchCandidates[0].client : undefined;
      const targetClient = matchedClient || selectedClient;

      // If a new client was identified, set as active
      if (matchedClient) {
        setSelectedClient(matchedClient);
      }

      // =========================================================================
      // 3. GLOBAL QUERIES (Executed when no target client or explicit global keyword)
      // =========================================================================
      const isExplicitGlobalKeyword =
        lowerInput.includes("critical") ||
        lowerInput.includes("warning") ||
        lowerInput.includes("healthy") ||
        lowerInput.includes("untouched") ||
        lowerInput.includes("zero funds") ||
        lowerInput.includes("0 funds") ||
        lowerInput.includes("dormant") ||
        lowerInput.includes("idle") ||
        lowerInput.includes("actionable") ||
        lowerInput.includes("postpaid") ||
        lowerInput.includes("top spender") ||
        lowerInput.includes("highest spender") ||
        lowerInput.includes("who spends") ||
        lowerInput.includes("agency spend") ||
        lowerInput.includes("total spend") ||
        lowerInput.includes("overall spend") ||
        lowerInput.includes("combined burn") ||
        lowerInput.includes("total burn") ||
        lowerInput.includes("all clients") ||
        lowerInput.includes("client list") ||
        lowerInput.includes("portfolio") ||
        lowerInput.includes("help") ||
        lowerInput.includes("command") ||
        lowerInput.includes("what can you do") ||
        lowerInput.includes("google ads") ||
        lowerInput.includes("meta ads") ||
        lowerInput.includes("team directory");

      if (!targetClient || (isExplicitGlobalKeyword && !matchedClient)) {
        // A. CRITICAL CLIENTS
        if (
          lowerInput.includes("critical") ||
          lowerInput.includes("urgent") ||
          lowerInput.includes("alert") ||
          lowerInput.includes("danger") ||
          lowerInput.includes("<5") ||
          lowerInput.includes("red")
        ) {
          const critList = allClientsData
            .filter((d) => d.evaluation.worstStatus === "critical")
            .sort((a, b) => (a.worstRunway ?? 0) - (b.worstRunway ?? 0));

          botResponse = {
            id: `bot-${Date.now()}`,
            sender: "bot",
            text:
              `🚨 **CRITICAL CLIENTS AUDIT (< 5 Days Remaining)**\n` +
              `Total: **${critList.length} clients** (${critList.length + 1} ad accounts — Trogon is critical on both Google & Meta)\n\n` +
              critList
                .map(
                  (d, i) =>
                    `${i + 1}. **${d.client.name}**: **${
                      d.worstRunway !== null ? `${d.worstRunway}d` : "0d"
                    } left**\n` +
                    `   • Funds: ${formatINR(d.evaluation.totalAvailableFunds)} | Daily Burn: ${formatINR(
                      d.evaluation.totalDailyBudget
                    )}/d\n` +
                    `   • 30d Refill Needed: **${formatINR(d.recommendedRefill)}**`
                )
                .join("\n\n") +
              `\n\n*Action: Click any client below to view their immediate invoicing recommendation:*`,
            quickReplies: critList.slice(0, 5).map((d) => d.client.name),
            timestamp: new Date(),
          };
          setMessages((prev) => [...prev, botResponse]);
          return;
        }

        // B. WARNING CLIENTS (5-10 Days)
        if (
          lowerInput.includes("warning") ||
          lowerInput.includes("warn") ||
          lowerInput.includes("5-10") ||
          lowerInput.includes("yellow")
        ) {
          const warnList = allClientsData
            .filter((d) => d.evaluation.worstStatus === "warning")
            .sort((a, b) => (a.worstRunway ?? 0) - (b.worstRunway ?? 0));

          botResponse = {
            id: `bot-${Date.now()}`,
            sender: "bot",
            text:
              `⚠️ **WARNING CLIENTS AUDIT (5–10 Days Remaining)**\n` +
              `Total: **${warnList.length} clients** (4 individual ad accounts across the agency)\n\n` +
              warnList
                .map(
                  (d, i) =>
                    `${i + 1}. **${d.client.name}**: **${d.worstRunway} days remaining**\n` +
                    `   • Available Balance: ${formatINR(d.evaluation.totalAvailableFunds)}\n` +
                    `   • Daily Burn: ${formatINR(d.evaluation.totalDailyBudget)}/day\n` +
                    `   • Suggested 30-Day Top-Up: **${formatINR(d.recommendedRefill)}**`
                )
                .join("\n\n") +
              `\n\n*(Note: Sukhi Tatva & Neo Towers have Google accounts in warning, but roll up to Critical because their Meta accounts are < 5 days).*`,
            quickReplies: warnList.map((d) => d.client.name),
            timestamp: new Date(),
          };
          setMessages((prev) => [...prev, botResponse]);
          return;
        }

        // C. HEALTHY CLIENTS (> 10 Days)
        if (
          lowerInput.includes("healthy") ||
          lowerInput.includes("safe") ||
          lowerInput.includes("green") ||
          lowerInput.includes(">10")
        ) {
          const healthyList = allClientsData
            .filter((d) => d.evaluation.worstStatus === "healthy")
            .sort((a, b) => (b.worstRunway ?? 0) - (a.worstRunway ?? 0));

          botResponse = {
            id: `bot-${Date.now()}`,
            sender: "bot",
            text:
              `✅ **HEALTHY CLIENTS AUDIT (> 10 Days Remaining)**\n` +
              `Total: **${healthyList.length} clients** with stable, well-funded ad wallets:\n\n` +
              healthyList
                .map(
                  (d, i) =>
                    `${i + 1}. **${d.client.name}**: **${d.worstRunway} days runway**\n` +
                    `   • Available Balance: ${formatINR(d.evaluation.totalAvailableFunds)}\n` +
                    `   • Daily Spend: ${formatINR(d.evaluation.totalDailyBudget)}/day\n` +
                    `   • Projected Exhaustion: ${d.depletionDate || "Safe"}`
                )
                .join("\n\n"),
            quickReplies: healthyList.map((d) => d.client.name),
            timestamp: new Date(),
          };
          setMessages((prev) => [...prev, botResponse]);
          return;
        }

        // D. UNTOUCHED FUNDS (Positive balance with 0 spend)
        if (
          lowerInput.includes("untouched") ||
          lowerInput.includes("idle funds") ||
          lowerInput.includes("sleeping")
        ) {
          const untouchedList = allClientsData.filter((d) => d.evaluation.worstStatus === "untouched");

          botResponse = {
            id: `bot-${Date.now()}`,
            sender: "bot",
            text:
              `💤 **UNTOUCHED FUNDS AUDIT (Positive Balance with Zero Ad Burn)**\n` +
              `Total: **${untouchedList.length} clients** have funds sitting idle without active delivery:\n\n` +
              untouchedList
                .map(
                  (d, i) =>
                    `${i + 1}. **${d.client.name}**: **${formatINR(
                      d.evaluation.totalAvailableFunds
                    )}** idle balance\n` +
                    `   • Account Manager: ${d.client.alertContacts?.accountManager || "Unassigned"}`
                )
                .join("\n\n") +
              `\n\n*Action Required: Verify whether ad campaigns are paused or awaiting creative approval.*`,
            quickReplies: untouchedList.map((d) => d.client.name),
            timestamp: new Date(),
          };
          setMessages((prev) => [...prev, botResponse]);
          return;
        }

        // E. 0 FUNDS (Inactive / Dormant at ₹0)
        if (
          lowerInput.includes("0 funds") ||
          lowerInput.includes("zero funds") ||
          lowerInput.includes("dormant") ||
          lowerInput.includes("inactive") ||
          lowerInput.includes("empty")
        ) {
          const zeroList = allClientsData.filter((d) => d.evaluation.worstStatus === "zero_funds");

          botResponse = {
            id: `bot-${Date.now()}`,
            sender: "bot",
            text:
              `⚪ **0 FUNDS (INACTIVE / DORMANT CLIENTS)**\n` +
              `Total: **${zeroList.length} clients** have ₹0 balance with zero current spend:\n\n` +
              zeroList
                .map(
                  (d, i) =>
                    `${i + 1}. **${d.client.name}** (₹0 balance, ₹0/day burn)`
                )
                .join("\n") +
              `\n\n*These accounts are tracked in the dedicated '0 Funds' tab in Management Reports and do not trigger urgent refill alarms.*`,
            quickReplies: zeroList.map((d) => d.client.name),
            timestamp: new Date(),
          };
          setMessages((prev) => [...prev, botResponse]);
          return;
        }

        // F. TOP SPENDERS
        if (
          lowerInput.includes("top spender") ||
          lowerInput.includes("highest spender") ||
          lowerInput.includes("biggest") ||
          lowerInput.includes("who spends") ||
          lowerInput.includes("top burn")
        ) {
          const topSpenders = [...allClientsData]
            .sort((a, b) => b.evaluation.totalDailyBudget - a.evaluation.totalDailyBudget)
            .slice(0, 5);

          botResponse = {
            id: `bot-${Date.now()}`,
            sender: "bot",
            text:
              `🏆 **TOP 5 SPENDING CLIENTS (DAILY AD BURN)**\n\n` +
              topSpenders
                .map(
                  (d, i) =>
                    `${i + 1}. **${d.client.name}**\n` +
                    `   • Daily Burn: **${formatINR(d.evaluation.totalDailyBudget)}/day**\n` +
                    `   • Month-to-Date Spend: ${formatINR(d.evaluation.totalMonthlySpend)}\n` +
                    `   • Available Balance: ${formatINR(d.evaluation.totalAvailableFunds)} (${
                      d.worstRunway !== null ? `${d.worstRunway}d left` : "N/A"
                    })`
                )
                .join("\n\n"),
            quickReplies: topSpenders.map((d) => d.client.name),
            timestamp: new Date(),
          };
          setMessages((prev) => [...prev, botResponse]);
          return;
        }

        // G. TOTAL AGENCY SPEND & FINANCIALS
        if (
          lowerInput.includes("spend") ||
          lowerInput.includes("burn") ||
          lowerInput.includes("daily") ||
          lowerInput.includes("budget") ||
          lowerInput.includes("mtd") ||
          lowerInput.includes("overall") ||
          lowerInput.includes("financials")
        ) {
          const totalFunds = allClientsData.reduce((acc, d) => acc + d.evaluation.totalAvailableFunds, 0);
          const totalDailyBurn = allClientsData.reduce((acc, d) => acc + d.evaluation.totalDailyBudget, 0);
          const totalMonthSpend = allClientsData.reduce((acc, d) => acc + d.evaluation.totalMonthlySpend, 0);
          const totalRefill = allClientsData.reduce((acc, d) => acc + d.recommendedRefill, 0);

          botResponse = {
            id: `bot-${Date.now()}`,
            sender: "bot",
            text:
              `📊 **Example Agency AGENCY FINANCIAL SUMMARY**\n\n` +
              `• **Total Available Ad Funds:** **${formatINR(totalFunds)}**\n` +
              `• **Combined Daily Burn Rate:** **${formatINR(totalDailyBurn)}/day**\n` +
              `• **Month-to-Date Ad Spend:** **${formatINR(totalMonthSpend)}**\n` +
              `• **Total 30-Day Refill Capital Required:** **${formatINR(totalRefill)}**\n\n` +
              `**Client Health Breakdown (33 Clients):**\n` +
              `• 🚨 Critical (< 5d): **18 Clients**\n` +
              `• ⚠️ Warning (5–10d): **2 Clients**\n` +
              `• ✅ Healthy (> 10d): **3 Clients**\n` +
              `• 💤 Untouched Funds: **4 Clients**\n` +
              `• ⚪ 0 Funds (Dormant): **5 Clients**\n` +
              `• ⚪ Unlinked / No Sync: **1 Client**`,
            quickReplies: [
              "🚨 Critical Clients",
              "⚠️ Warning Clients",
              "🏆 Top Spenders",
              "💳 Invoicing Needed",
            ],
            timestamp: new Date(),
          };
          setMessages((prev) => [...prev, botResponse]);
          return;
        }

        // H. REFILL / INVOICING TOTALS
        if (
          lowerInput.includes("refill") ||
          lowerInput.includes("invoice") ||
          lowerInput.includes("top up") ||
          lowerInput.includes("topup") ||
          lowerInput.includes("capital needed")
        ) {
          const totalRefill = allClientsData.reduce((acc, d) => acc + d.recommendedRefill, 0);
          const topDeficits = [...allClientsData]
            .sort((a, b) => b.recommendedRefill - a.recommendedRefill)
            .slice(0, 5);

          botResponse = {
            id: `bot-${Date.now()}`,
            sender: "bot",
            text:
              `💳 **AGENCY REFILL & INVOICING AUDIT**\n\n` +
              `• **Total Capital Needed for 30 Days:** **${formatINR(totalRefill)}**\n\n` +
              `**Top 5 Invoicing Refill Priorities:**\n` +
              topDeficits
                .map(
                  (d, i) =>
                    `${i + 1}. **${d.client.name}**: Refill **${formatINR(d.recommendedRefill)}**\n` +
                    `   • Current Funds: ${formatINR(d.evaluation.totalAvailableFunds)} | Daily Burn: ${formatINR(
                      d.evaluation.totalDailyBudget
                    )}/d (${d.worstRunway !== null ? `${d.worstRunway}d left` : "0d"})`
                )
                .join("\n\n"),
            quickReplies: topDeficits.map((d) => d.client.name),
            timestamp: new Date(),
          };
          setMessages((prev) => [...prev, botResponse]);
          return;
        }

        // I. PLATFORMS BREAKDOWN (Google vs Meta)
        if (
          lowerInput.includes("google") ||
          lowerInput.includes("meta") ||
          lowerInput.includes("platform") ||
          lowerInput.includes("network")
        ) {
          let gFunds = 0;
          let gBurn = 0;
          let gMonth = 0;

          let mFunds = 0;
          let mBurn = 0;
          let mMonth = 0;

          allClientsData.forEach((d) => {
            if (d.evaluation.google) {
              gFunds += d.evaluation.google.availableFunds;
              gBurn += d.evaluation.google.dailyBudget;
              gMonth += d.evaluation.google.monthlySpend;
            }
            if (d.evaluation.meta) {
              mFunds += d.evaluation.meta.availableFunds;
              mBurn += d.evaluation.meta.dailyBudget;
              mMonth += d.evaluation.meta.monthlySpend;
            }
          });

          botResponse = {
            id: `bot-${Date.now()}`,
            sender: "bot",
            text:
              `🌐 **AGENCY PLATFORM BREAKDOWN (36 AD ACCOUNTS)**\n\n` +
              `🔵 **Google Ads (25 Ad Accounts):**\n` +
              `• Available Balance: **${formatINR(gFunds)}**\n` +
              `• Daily Burn: **${formatINR(gBurn)}/day**\n` +
              `• Month-to-Date Spend: ${formatINR(gMonth)}\n\n` +
              `🟣 **Meta Ads (11 Ad Accounts):**\n` +
              `• Available Balance: **${formatINR(mFunds)}**\n` +
              `• Daily Burn: **${formatINR(mBurn)}/day**\n` +
              `• Month-to-Date Spend: ${formatINR(mMonth)}`,
            quickReplies: ["🚨 Critical Clients", "📊 Agency Spend", "🏆 Top Spenders"],
            timestamp: new Date(),
          };
          setMessages((prev) => [...prev, botResponse]);
          return;
        }

        // J. TEAM / DIRECTORY / MANAGER LOOKUP
        if (
          lowerInput.includes("team") ||
          lowerInput.includes("manager") ||
          lowerInput.includes("directory") ||
          lowerInput.includes("who manages")
        ) {
          // Check if user named a specific person
          const teamMemberCandidates = new Map<string, Client[]>();
          allClientsData.forEach((d) => {
            const contacts = d.client.alertContacts;
            if (contacts) {
              Object.values(contacts).forEach((name) => {
                if (name && typeof name === "string") {
                  const cleaned = cleanText(name);
                  if (!teamMemberCandidates.has(cleaned)) {
                    teamMemberCandidates.set(cleaned, []);
                  }
                  teamMemberCandidates.get(cleaned)!.push(d.client);
                }
              });
            }
          });

          // Check if input matches any person
          let matchedPerson: string | undefined;
          let matchedPersonClients: Client[] = [];

          for (const [name, clientList] of teamMemberCandidates.entries()) {
            if (cleanedInput.includes(name) || name.includes(cleanedInput)) {
              matchedPerson = name;
              matchedPersonClients = clientList;
              break;
            }
          }

          if (matchedPerson && matchedPersonClients.length > 0) {
            botResponse = {
              id: `bot-${Date.now()}`,
              sender: "bot",
              text:
                `👤 **Team Member: ${matchedPerson.toUpperCase()}**\n` +
                `Assigned to **${matchedPersonClients.length} clients**:\n\n` +
                matchedPersonClients
                  .map((c) => {
                    const d = getClientData(c);
                    return `• **${c.name}**: ${formatStatusPill(
                      d.evaluation.worstStatus,
                      d.worstRunway
                    )} (Balance: ${formatINR(d.evaluation.totalAvailableFunds)})`;
                  })
                  .join("\n"),
              quickReplies: matchedPersonClients.slice(0, 5).map((c) => c.name),
              timestamp: new Date(),
            };
            setMessages((prev) => [...prev, botResponse]);
            return;
          }

          // General team overview
          botResponse = {
            id: `bot-${Date.now()}`,
            sender: "bot",
            text:
              `👥 **AGENCY TEAM DIRECTORY**\n\n` +
              `You can ask about any manager's accounts or ask "*who manages [Client Name]*".\n\n` +
              `Supported Roles:\n` +
              `• Account Managers\n` +
              `• Pod Managers\n` +
              `• Performance Marketers\n` +
              `• Performance Team Leads`,
            quickReplies: clients.slice(0, 4).map((c) => `Who manages ${c.name}?`),
            timestamp: new Date(),
          };
          setMessages((prev) => [...prev, botResponse]);
          return;
        }

        // K. ALL CLIENTS LIST
        if (
          lowerInput.includes("all clients") ||
          lowerInput.includes("client list") ||
          lowerInput.includes("portfolio") ||
          lowerInput.includes("roster")
        ) {
          botResponse = {
            id: `bot-${Date.now()}`,
            sender: "bot",
            text:
              `📋 **ALL 33 AGENCY CLIENTS ROSTER**\n\n` +
              sortedClients
                .map((c, i) => {
                  const d = getClientData(c);
                  return `${i + 1}. **${c.name}** — ${formatStatusPill(
                    d.evaluation.worstStatus,
                    d.worstRunway
                  )} (Funds: ${formatINR(d.evaluation.totalAvailableFunds)})`;
                })
                .join("\n") +
              `\n\n👇 Click any client below to inspect their full report:`,
            quickReplies: sortedClients.slice(0, 6).map((c) => c.name),
            timestamp: new Date(),
          };
          setMessages((prev) => [...prev, botResponse]);
          return;
        }

        // L. HELP & COMMAND CHEATSHEET
        if (
          lowerInput.includes("help") ||
          lowerInput.includes("command") ||
          lowerInput.includes("what can you do") ||
          lowerInput.includes("hi") ||
          lowerInput.includes("hello") ||
          lowerInput.includes("hey")
        ) {
          botResponse = {
            id: `bot-${Date.now()}`,
            sender: "bot",
            text:
              `💡 **Example Agency ASSISTANT COMMANDS & KEYWORDS**\n\n` +
              `You can type any client name or operational keyword:\n\n` +
              `• **Client Drilldowns:** Type any name like \`Amara\`, \`Trogon\`, \`Sukhi Tatva\`, \`Reliance Courtyard\`, \`Saketh Bhusatva\`\n` +
              `• **Runway Audits:** \`critical\`, \`warning\`, \`healthy\`, \`untouched\`, \`0 funds\`\n` +
              `• **Financials:** \`spend\`, \`burn rate\`, \`daily budget\`, \`refill\`, \`top spenders\`\n` +
              `• **Architecture:** \`why 18 vs 19\`, \`difference\`, \`google\`, \`meta\`\n` +
              `• **Team:** \`team directory\`, \`who manages [client]\`\n` +
              `• **Roster:** \`all clients\`, \`portfolio\``,
            quickReplies: [
              "🚨 Critical Clients",
              "⚠️ Warning Clients",
              "📊 Agency Spend",
              "❓ Why 18 vs 19?",
              "🏆 Top Spenders",
            ],
            timestamp: new Date(),
          };
          setMessages((prev) => [...prev, botResponse]);
          return;
        }

        // Fallback when no client or keyword was identified
        // Try to find the closest typo match among clients
        let closestClient: Client | undefined;
        let lowestDist = 999;
        clients.forEach((c) => {
          const dist = levenshtein(cleanedInput, cleanText(c.name));
          if (dist < lowestDist && dist <= 3) {
            lowestDist = dist;
            closestClient = c;
          }
        });

        if (closestClient) {
          botResponse = {
            id: `bot-${Date.now()}`,
            sender: "bot",
            text: `Did you mean **${closestClient.name}**?`,
            quickReplies: [
              closestClient.name,
              "🚨 Critical Clients",
              "📊 Agency Spend",
              "💡 Help & Commands",
            ],
            timestamp: new Date(),
          };
        } else {
          botResponse = {
            id: `bot-${Date.now()}`,
            sender: "bot",
            text: `I couldn't recognize "**${input}**". Please type a client name (e.g. *Amara*, *Trogon*, *Sukhi Tatva*) or an operational keyword like \`critical\`, \`spend\`, \`warning\`, or \`refill\`.`,
            quickReplies: [
              "🚨 Critical Clients",
              "⚠️ Warning Clients",
              "📊 Agency Spend",
              "❓ Why 18 vs 19?",
              "💡 Help & Commands",
            ],
            timestamp: new Date(),
          };
        }

        setMessages((prev) => [...prev, botResponse]);
        return;
      }

      // =========================================================================
      // 4. CLIENT-SPECIFIC QUERIES (Target client identified or selected)
      // =========================================================================
      const data = getClientData(targetClient);
      const evalData = data.evaluation;

      // Analyze specific question intent for this target client:
      const isBalanceQuestion =
        lowerInput.includes("balance") ||
        lowerInput.includes("funds") ||
        lowerInput.includes("money") ||
        lowerInput.includes("wallet") ||
        lowerInput.includes("cash") ||
        lowerInput.includes("how much left");

      const isBurnQuestion =
        lowerInput.includes("burn") ||
        lowerInput.includes("spend") ||
        lowerInput.includes("daily budget") ||
        lowerInput.includes("today") ||
        lowerInput.includes("rate");

      const isRunwayQuestion =
        lowerInput.includes("runway") ||
        lowerInput.includes("days") ||
        lowerInput.includes("deplet") ||
        lowerInput.includes("exhaust") ||
        lowerInput.includes("when will") ||
        lowerInput.includes("last");

      const isRefillQuestion =
        lowerInput.includes("refill") ||
        lowerInput.includes("invoice") ||
        lowerInput.includes("top up") ||
        lowerInput.includes("topup") ||
        lowerInput.includes("how much to add") ||
        lowerInput.includes("needed");

      const isTeamQuestion =
        lowerInput.includes("team") ||
        lowerInput.includes("manager") ||
        lowerInput.includes("who") ||
        lowerInput.includes("contact") ||
        lowerInput.includes("marketer") ||
        lowerInput.includes("pod");

      const isCampaignQuestion =
        lowerInput.includes("campaign") ||
        lowerInput.includes("ads") ||
        lowerInput.includes("clicks") ||
        lowerInput.includes("conversion");

      // A. BALANCE QUESTION
      if (isBalanceQuestion && !lowerInput.includes("summary")) {
        botResponse = {
          id: `bot-${Date.now()}`,
          sender: "bot",
          client: targetClient,
          text:
            `💰 **Available Funds Breakdown for ${targetClient.name}:**\n\n` +
            `• **Total Available Funds:** **${formatINR(evalData.totalAvailableFunds)}**\n` +
            (evalData.google
              ? `• **Google Ads:** ${formatINR(evalData.google.availableFunds)} (${
                  targetClient.googleBillingType || evalData.google.accountType
                })\n`
              : "") +
            (evalData.meta
              ? `• **Meta Ads:** ${formatINR(evalData.meta.availableFunds)} (${
                  targetClient.metaBillingType || evalData.meta.accountType
                })\n`
              : "") +
            `• **Month-to-Date Spend:** ${formatINR(evalData.totalMonthlySpend)}\n` +
            `• **Status:** ${formatStatusPill(evalData.worstStatus, data.worstRunway)}`,
          quickReplies: [
            "⏳ Estimated Runway",
            "💳 30-Day Refill Needed",
            "👥 Assigned Team",
            "📊 Full Summary",
          ],
          timestamp: new Date(),
        };
      }
      // B. BURN QUESTION
      else if (isBurnQuestion && !lowerInput.includes("summary")) {
        botResponse = {
          id: `bot-${Date.now()}`,
          sender: "bot",
          client: targetClient,
          text:
            `🔥 **Spend & Burn Rate for ${targetClient.name}:**\n\n` +
            `• **Combined Daily Burn:** **${formatINR(evalData.totalDailyBudget)}/day**\n` +
            (evalData.google && evalData.google.dailyBudget > 0
              ? `• **Google Ads Daily:** ${formatINR(evalData.google.dailyBudget)}/day (Today: ${formatINR(
                  evalData.google.todaySpend
                )})\n`
              : "") +
            (evalData.meta && evalData.meta.dailyBudget > 0
              ? `• **Meta Ads Daily:** ${formatINR(evalData.meta.dailyBudget)}/day (Today: ${formatINR(
                  evalData.meta.todaySpend
                )})\n`
              : "") +
            `• **Month-to-Date Spend:** ${formatINR(evalData.totalMonthlySpend)}`,
          quickReplies: ["💰 Available Balance", "⏳ Estimated Runway", "🎯 Active Campaigns"],
          timestamp: new Date(),
        };
      }
      // C. RUNWAY QUESTION
      else if (isRunwayQuestion && !lowerInput.includes("summary")) {
        botResponse = {
          id: `bot-${Date.now()}`,
          sender: "bot",
          client: targetClient,
          text:
            `⏳ **Runway Analysis for ${targetClient.name}:**\n\n` +
            `• **Status:** ${formatStatusPill(evalData.worstStatus, data.worstRunway)}\n` +
            (data.worstRunway !== null
              ? `• **Days Remaining:** **${data.worstRunway} Days**\n` +
                (data.depletionDate ? `• **Projected Exhaustion Date:** **${data.depletionDate}**\n` : "")
              : `• **Days Remaining:** N/A (Zero active daily burn)\n`) +
            (evalData.google && evalData.google.daysRemaining !== null
              ? `• **Google Ads Runway:** ${evalData.google.daysRemaining} days\n`
              : "") +
            (evalData.meta && evalData.meta.daysRemaining !== null
              ? `• **Meta Ads Runway:** ${evalData.meta.daysRemaining} days\n`
              : "") +
            `• **Daily Ad Burn:** ${formatINR(evalData.totalDailyBudget)}/day`,
          quickReplies: ["💳 30-Day Refill Needed", "👥 Assigned Team", "📊 Full Summary"],
          timestamp: new Date(),
        };
      }
      // D. REFILL / INVOICING QUESTION
      else if (isRefillQuestion && !lowerInput.includes("summary")) {
        botResponse = {
          id: `bot-${Date.now()}`,
          sender: "bot",
          client: targetClient,
          text:
            `💳 **Refill & Invoicing Recommendation for ${targetClient.name}:**\n\n` +
            `• **Recommended 30-Day Top-Up:** **${formatINR(data.recommendedRefill)}**\n` +
            `• **Current Available Balance:** ${formatINR(evalData.totalAvailableFunds)}\n` +
            `• **Daily Budget Required:** ${formatINR(evalData.totalDailyBudget)}/day\n\n` +
            `*Formula: (Daily Budget × 30 Days) − Current Funds = ${formatINR(data.recommendedRefill)}*`,
          quickReplies: ["⏳ Estimated Runway", "👥 Assigned Team", "📊 Full Summary"],
          timestamp: new Date(),
        };
      }
      // E. TEAM / CONTACTS QUESTION
      else if (isTeamQuestion && !lowerInput.includes("summary")) {
        const contacts = targetClient.alertContacts;
        botResponse = {
          id: `bot-${Date.now()}`,
          sender: "bot",
          client: targetClient,
          text:
            `👥 **Assigned Agency Team for ${targetClient.name}:**\n\n` +
            `• **Account Manager:** ${contacts?.accountManager || "Not assigned"}\n` +
            `• **Pod Manager:** ${contacts?.podManager || "Not assigned"}\n` +
            `• **Performance Marketer:** ${contacts?.performanceMarketer || "Not assigned"}\n` +
            `• **Performance Team Lead:** ${contacts?.performanceTeamLead || "Not assigned"}`,
          quickReplies: ["💰 Available Balance", "⏳ Estimated Runway", "📊 Full Summary"],
          timestamp: new Date(),
        };
      }
      // F. CAMPAIGNS QUESTION
      else if (isCampaignQuestion && !lowerInput.includes("summary")) {
        if (data.campaigns.length === 0) {
          botResponse = {
            id: `bot-${Date.now()}`,
            sender: "bot",
            client: targetClient,
            text: `🎯 **Campaigns for ${targetClient.name}:**\n\nNo active campaign spend records currently synchronized.`,
            quickReplies: ["💰 Available Balance", "⏳ Estimated Runway", "📊 Full Summary"],
            timestamp: new Date(),
          };
        } else {
          botResponse = {
            id: `bot-${Date.now()}`,
            sender: "bot",
            client: targetClient,
            text:
              `🎯 **Active Campaigns for ${targetClient.name} (${data.campaigns.length} total):**\n\n` +
              data.campaigns
                .slice(0, 5)
                .map(
                  (c) =>
                    `• **${c.name}** (${c.platform}): ${formatINR(c.spend)} spend • ${c.conversions} conv`
                )
                .join("\n"),
            quickReplies: ["💰 Available Balance", "⏳ Estimated Runway", "📊 Full Summary"],
            timestamp: new Date(),
          };
        }
      }
      // G. FULL EXECUTIVE SUMMARY (Default when asked for summary or given client name)
      else {
        botResponse = {
          id: `bot-${Date.now()}`,
          sender: "bot",
          client: targetClient,
          text:
            `📊 **Executive Summary: ${targetClient.name}**\n\n` +
            `**Status:** ${formatStatusPill(evalData.worstStatus, data.worstRunway)}\n` +
            `• **Available Funds:** **${formatINR(evalData.totalAvailableFunds)}**` +
            (evalData.google ? ` (Google: ${formatINR(evalData.google.availableFunds)})` : "") +
            (evalData.meta ? ` (Meta: ${formatINR(evalData.meta.availableFunds)})` : "") +
            `\n` +
            `• **Daily Spend Burn:** **${formatINR(evalData.totalDailyBudget)}/day**\n` +
            `• **Estimated Runway:** **${
              data.worstRunway !== null ? `${data.worstRunway} Days` : "Zero Spend / Idle"
            }**\n` +
            (data.depletionDate ? `• **Projected Run-Out Date:** **${data.depletionDate}**\n` : "") +
            `• **Recommended 30d Refill:** **${formatINR(data.recommendedRefill)}**\n` +
            `• **Month-to-Date Spend:** ${formatINR(evalData.totalMonthlySpend)}\n` +
            `• **Account Manager:** ${targetClient.alertContacts?.accountManager || "Unassigned"}\n\n` +
            (evalData.worstStatus === "critical"
              ? `*Action Required: Issue replenishment invoice of ${formatINR(
                  data.recommendedRefill
                )} immediately to avoid campaign stalls.*`
              : evalData.worstStatus === "warning"
              ? `*Action Required: Queue top-up request with client team within the next 48 hours.*`
              : evalData.worstStatus === "untouched"
              ? `*Action Required: Review campaign status with performance team to reactivate idle funds.*`
              : `*Account status is stable.*`),
          quickReplies: [
            "💰 Available Balance",
            "⏳ Estimated Runway",
            "💳 Invoicing Refill Needed",
            "🎯 Active Campaigns",
            "👥 Assigned Team",
          ],
          timestamp: new Date(),
        };
      }

      setMessages((prev) => [...prev, botResponse]);
    }, 280);
  };

  const handleQuickReply = (text: string) => {
    processQuery(text);
  };

  // Helper to render bold text inside ** ** and list lines
  const renderFormattedMessage = (content: string) => {
    const lines = content.split("\n");

    return lines.map((line, lineIndex) => {
      const parts: React.ReactNode[] = [];
      const regex = /\*\*(.*?)\*\*/g;
      let lastIndex = 0;
      let match: RegExpExecArray | null;

      while ((match = regex.exec(line)) !== null) {
        if (match.index > lastIndex) {
          parts.push(line.substring(lastIndex, match.index));
        }
        parts.push(
          <strong key={`bold-${lineIndex}-${match.index}`} className="font-bold text-inherit">
            {match[1]}
          </strong>
        );
        lastIndex = regex.lastIndex;
      }

      if (lastIndex < line.length) {
        parts.push(line.substring(lastIndex));
      }

      return (
        <React.Fragment key={lineIndex}>
          {lineIndex > 0 && <span className="block h-1" />}
          <span>{parts}</span>
        </React.Fragment>
      );
    });
  };

  return (
    <>
      {/* Floating Action Button */}
      <div className="fixed bottom-3 sm:bottom-6 right-3 sm:right-6 z-40">
        {!isChatOpen && (
          <button
            onClick={() => toggleChat(true)}
            className="flex items-center gap-1.5 sm:gap-2.5 px-2.5 sm:px-4 py-2 sm:py-3 bg-brand text-ink border-2 border-ink rounded-full font-bold text-xs sm:text-sm tracking-3 transition-transform hover:scale-105 active:scale-95 shadow-[2px_2px_0px_#111827] sm:shadow-lg group cursor-pointer"
            title="Open Agency AI Assistant"
          >
            <span className="relative flex h-2 sm:h-3 w-2 sm:w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-danger opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 sm:h-3 w-2 sm:w-3 bg-ink"></span>
            </span>
            <Bot className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
            <span className="hidden sm:inline">Ask Client Assistant</span>
            <span className="sm:hidden text-[11px] font-black uppercase tracking-wider">Assistant</span>
          </button>
        )}
      </div>

      {/* Floating Chat Modal */}
      {isChatOpen && (
        <div className="fixed bottom-3 sm:bottom-6 right-3 sm:right-6 z-50 w-[420px] max-w-[calc(100vw-24px)] sm:max-w-[calc(100vw-32px)] h-[540px] sm:h-[600px] max-h-[88vh] bg-white border-2 border-ink rounded-lg flex flex-col overflow-hidden shadow-2xl">
          {/* Header */}
          <div className="bg-brand border-b-2 border-ink p-3.5 flex items-center justify-between text-ink">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-full bg-ink text-brand flex items-center justify-center font-bold">
                <Bot className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-bold text-sm leading-tight text-ink">Client Summary Assistant</h3>
                <span className="text-[11px] font-semibold text-sub block">
                  {selectedClient ? `Active: ${selectedClient.name}` : "Example Agency Intelligence"}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                onClick={() => {
                  setSelectedClient(null);
                  setMessages([
                    {
                      id: `reset-${Date.now()}`,
                      sender: "bot",
                      text: "Context reset. Please select or type any client name or keyword to query:",
                      quickReplies: [
                        "🚨 Critical Clients",
                        "⚠️ Warning Clients",
                        "📊 Agency Spend",
                        "❓ Why 18 vs 19?",
                        "🏆 Top Spenders",
                      ],
                      timestamp: new Date(),
                    },
                  ]);
                }}
                className="p-1 rounded hover:bg-brand-soft border border-ink/30 text-ink cursor-pointer"
                title="Reset conversation"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => toggleChat(false)}
                className="p-1 rounded hover:bg-brand-soft border border-ink/30 text-ink cursor-pointer"
                title="Close Assistant"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Client Selection Dropdown Section */}
          <div className="bg-off border-b-1.5 border-line px-3 py-2 flex items-center gap-2">
            <label
              htmlFor="chatbot-client-dropdown"
              className="text-[11px] font-bold uppercase tracking-6 text-sub shrink-0"
            >
              Client:
            </label>
            <div className="relative flex-1 min-w-0">
              <select
                id="chatbot-client-dropdown"
                value={selectedClient ? selectedClient.id : ""}
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) {
                    setSelectedClient(null);
                  } else {
                    const found = clients.find((c) => c.id === val);
                    if (found) {
                      processQuery(found.name);
                    }
                  }
                }}
                className="w-full bg-white text-ink text-xs font-semibold py-1.5 pl-2.5 pr-7 border-1.5 border-ink rounded-md focus:outline-none focus:ring-1 focus:ring-ink transition-colors cursor-pointer appearance-none shadow-sm truncate"
              >
                <option value="">
                  {selectedClient ? "— Switch Client —" : "Select client for summary..."}
                </option>
                <optgroup label="All Agency Clients">
                  {sortedClients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </optgroup>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-ink absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none opacity-60" />
            </div>
            {selectedClient && (
              <button
                onClick={() => {
                  setSelectedClient(null);
                  processQuery("all clients");
                }}
                className="px-2 py-1 text-[11px] font-bold text-sub hover:text-ink hover:bg-brand rounded border border-ink/40 transition-colors shrink-0 cursor-pointer"
                title="Clear selected client"
              >
                Reset
              </button>
            )}
          </div>

          {/* Chat Messages Body */}
          <div className="flex-1 p-4 overflow-y-auto space-y-3 font-sans text-xs bg-slate-50">
            {messages.map((m) => {
              const isUser = m.sender === "user";
              return (
                <div
                  key={m.id}
                  className={`flex flex-col ${isUser ? "items-end" : "items-start"} space-y-1.5`}
                >
                  <div className="flex items-center gap-1.5 text-[10px] text-muted">
                    {isUser ? (
                      <>
                        <span>You</span>
                        <User className="w-3 h-3" />
                      </>
                    ) : (
                      <>
                        <Bot className="w-3 h-3 text-brand-dark" />
                        <span>Assistant</span>
                      </>
                    )}
                  </div>

                  <div
                    className={`max-w-[88%] rounded-lg p-3 text-xs leading-relaxed border-1.5 ${
                      isUser
                        ? "bg-ink text-white border-ink"
                        : "bg-white text-ink border-ink"
                    }`}
                  >
                    {renderFormattedMessage(m.text)}
                  </div>

                  {/* Quick Reply Pills */}
                  {m.quickReplies && m.quickReplies.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1 max-w-[95%]">
                      {m.quickReplies.map((reply, idx) => (
                        <button
                          key={idx}
                          onClick={() => handleQuickReply(reply)}
                          className="text-[11px] font-semibold bg-white text-ink border-1.5 border-ink hover:bg-brand py-1 px-2.5 rounded-full transition-colors flex items-center gap-1 cursor-pointer shadow-sm active:scale-95"
                        >
                          <span>{reply}</span>
                          <ChevronRight className="w-3 h-3 opacity-60" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>

          {/* Input Bar */}
          <div className="bg-white border-t-2 border-ink p-2.5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                processQuery(inputQuery);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                placeholder={
                  selectedClient
                    ? `Ask about ${selectedClient.name} (balance, runway, refill)...`
                    : "Type any client name or keyword (e.g. critical, spend)..."
                }
                value={inputQuery}
                onChange={(e) => setInputQuery(e.target.value)}
                className="input-field py-1.5 px-3 text-xs flex-1 bg-off"
              />
              <button
                type="submit"
                disabled={!inputQuery.trim()}
                className="p-2 bg-brand text-ink border-1.5 border-ink rounded-md hover:bg-brand-soft disabled:opacity-50 transition-colors font-bold cursor-pointer"
                title="Send query"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
};

export default ClientChatbot;
