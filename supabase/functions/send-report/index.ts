// Supabase Edge Function: send-report
// Dispatches automated agency budget reports & alerts via Zoho ZeptoMail
// Follows standard Deno runtime for Supabase Functions

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req: Request) => {
  // Handle CORS Preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const payload = await req.json();
    const token = payload.token || Deno.env.get("ZEPTOMAIL_SEND_MAIL_TOKEN");
    if (!token) {
      return new Response(JSON.stringify({ error: "Missing ZeptoMail Send Mail Token" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const cleanToken = token.trim();
    const authHeader = cleanToken.startsWith("Zoho-enczapikey ")
      ? cleanToken
      : `Zoho-enczapikey ${cleanToken}`;

    const apiDomain = payload.region === "in" ? "api.zeptomail.in" : "api.zeptomail.com";
    const endpoint = `https://${apiDomain}/v1.1/email`;

    const fromEmail = payload.from?.address || payload.fromEmail || "user2@example.com";
    const fromName = payload.from?.name || payload.fromName || "Example Agency Budget Alerts";

    const zeptoBody: Record<string, any> = {
      from: { address: fromEmail.trim(), name: fromName.trim() },
      to: payload.to,
      subject: payload.subject,
      htmlbody: payload.htmlbody || payload.htmlBody,
    };

    if (payload.bounce_address || payload.bounceAddress) {
      zeptoBody.bounce_address = payload.bounce_address || payload.bounceAddress;
    }

    if (payload.attachments) {
      zeptoBody.attachments = payload.attachments;
    }

    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: authHeader,
      },
      body: JSON.stringify(zeptoBody),
    });

    const data = await res.json();
    return new Response(JSON.stringify(data), {
      status: res.status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message || "Failed to dispatch email" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

