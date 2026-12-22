import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

interface AlertPayload {
  event_type: string;
  reason: string;
  user_id?: string;
  path?: string;
  meta?: Record<string, unknown>;
}

const DEFAULT_ALLOWED_ORIGINS = [
  "https://kaokhet.pages.dev",
  "http://127.0.0.1:3000",
  "http://localhost:3000",
];

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 10;
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();

function getAllowedOrigins(): string[] {
  const raw = Deno.env.get("ALLOWED_ORIGINS") || "";
  const parsed = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return parsed.length > 0 ? parsed : DEFAULT_ALLOWED_ORIGINS;
}

function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") || "";
  const allowedOrigins = getAllowedOrigins();
  const isAllowed = allowedOrigins.includes(origin);

  return {
    "Access-Control-Allow-Origin": isAllowed ? origin : allowedOrigins[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-webhook-secret",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function getClientKey(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for") || "";
  const ip = forwarded.split(",")[0].trim() || req.headers.get("cf-connecting-ip") || "unknown";
  const auth = req.headers.get("authorization") || "";
  return `${ip}:${auth.slice(0, 24)}`;
}

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const current = rateLimitMap.get(key);
  if (!current || now >= current.resetAt) {
    rateLimitMap.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (current.count >= RATE_LIMIT_MAX_REQUESTS) {
    return false;
  }
  current.count += 1;
  return true;
}

function isAuthorized(req: Request): boolean {
  const requiredSecret = Deno.env.get("ANTI_CHEAT_WEBHOOK_SECRET");
  if (requiredSecret) {
    const providedSecret = req.headers.get("x-webhook-secret") || "";
    if (providedSecret !== requiredSecret) {
      return false;
    }
  }

  const authHeader = req.headers.get("authorization") || "";
  const apiKeyHeader = req.headers.get("apikey") || "";
  return authHeader.startsWith("Bearer ") || apiKeyHeader.length > 0;
}

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, maxLen);
}

async function sendLineAlert(text: string): Promise<{ ok: boolean; error?: string }> {
  const token = Deno.env.get("LINE_CHANNEL_ACCESS_TOKEN");
  const to = Deno.env.get("LINE_ALERT_TO");

  if (!token || !to) {
    const msg = "ยังไม่ได้ตั้งค่า LINE_CHANNEL_ACCESS_TOKEN หรือ LINE_ALERT_TO";
    console.warn(msg);
    return { ok: false, error: msg };
  }

  const res = await fetch("https://api.line.me/v2/bot/message/push", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${token}`,
    },
    body: JSON.stringify({
      to,
      messages: [{ type: "text", text: text.slice(0, 4500) }],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    console.error("ส่งแจ้งเตือน LINE ไม่สำเร็จ:", res.status);
    return { ok: false, error: `LINE API ${res.status}` };
  }

  return { ok: true };
}

serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req);

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    if (req.method !== "POST") {
      return new Response(JSON.stringify({ error: "Method not allowed" }), {
        status: 405,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!isAuthorized(req)) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const clientKey = getClientKey(req);
    if (!checkRateLimit(clientKey)) {
      return new Response(JSON.stringify({ error: "Too many requests" }), {
        status: 429,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const rawBody = await req.json() as AlertPayload;
    const eventType = sanitizeText(rawBody?.event_type, 64);
    const reason = sanitizeText(rawBody?.reason, 400);
    const userId = sanitizeText(rawBody?.user_id, 128);
    const path = sanitizeText(rawBody?.path, 200);
    const metaStr = rawBody?.meta && typeof rawBody.meta === "object"
      ? JSON.stringify(rawBody.meta).slice(0, 800)
      : "";

    if (!eventType || !reason) {
      return new Response(JSON.stringify({ error: "ต้องระบุ event_type และ reason" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const lines = [
      "🚨 แจ้งเตือนความผิดปกติบนเว็บแอป",
      `ประเภท: ${eventType}`,
      `สาเหตุ: ${reason}`,
      userId ? `ผู้ใช้: ${userId}` : null,
      path ? `จุดที่เกิดเหตุ: ${path}` : null,
      metaStr ? `ข้อมูลเพิ่ม: ${metaStr}` : null,
    ].filter(Boolean);

    const result = await sendLineAlert(lines.join("\n"));

    return new Response(
      JSON.stringify({
        notified: result.ok,
        ...(result.error ? { line_error: result.error } : {}),
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  } catch (err) {
    console.error("anti-cheat error:", err);
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});