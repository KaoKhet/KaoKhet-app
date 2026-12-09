import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface AlertPayload {
  event_type: string; // เช่น "rls_blocked", "invalid_payload", "unauthorized_access", "cheat_attempt"
  reason: string; // รายละเอียดความผิดปกติที่ตรวจพบ
  user_id?: string; // รหัสผู้ใช้ (ถ้ามี)
  path?: string; // หน้าเว็บหรือจุดที่เกิดเหตุ (ถ้ามี)
  meta?: Record<string, unknown>; // ข้อมูลเพิ่มเติม (ถ้ามี)
}

async function sendLineAlert(text: string): Promise<{ ok: boolean; error?: string }> {
  const token = Deno.env.get("LINE_CHANNEL_ACCESS_TOKEN");
  const to = Deno.env.get("LINE_ALERT_TO");

  if (!token || !to) {
    const msg = "ยังไม่ได้ตั้งค่า LINE_CHANNEL_ACCESS_TOKEN หรือ LINE_ALERT_TO";
    console.warn(msg, "| ข้อความ:", text);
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
      messages: [{ type: "text", text }],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    console.error("ส่งแจ้งเตือน LINE ไม่สำเร็จ:", res.status, errText);
    return { ok: false, error: `LINE API ${res.status}: ${errText}` };
  }

  return { ok: true };
}

serve(async (req: Request) => {
  // รองรับ Preflight request (CORS) เวลาเรียกจากเบราว์เซอร์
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

    const body: AlertPayload = await req.json();

    if (!body?.event_type || !body?.reason) {
      return new Response(JSON.stringify({ error: "ต้องระบุ event_type และ reason" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const lines = [
      "🚨 แจ้งเตือนความผิดปกติบนเว็บแอป",
      `ประเภท: ${body.event_type}`,
      `สาเหตุ: ${body.reason}`,
      body.user_id ? `ผู้ใช้: ${body.user_id}` : null,
      body.path ? `จุดที่เกิดเหตุ: ${body.path}` : null,
      body.meta ? `ข้อมูลเพิ่ม: ${JSON.stringify(body.meta)}` : null,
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
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});