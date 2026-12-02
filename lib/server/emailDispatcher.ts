// ==============================================================================
// Resonira CRM: Shared Callback & Call Summary Email Dispatcher (Server-Only)
// Uses Gmail SMTP (GMAIL_APP_PASSWORD via nodemailer) with Gmail OAuth2 fallback.
//
// FIXED EMAIL ROUTING (never overridden with customer/agent emails):
//   FROM: resoniratech@gmail.com
//   TO:   tulasitakur05@gmail.com
//   CC:   resoniratech@gmail.com
// ==============================================================================

import nodemailer from 'nodemailer';

declare const Netlify: {
  env: {
    get(key: string): string | undefined;
  };
};

export const FIXED_SENDER_EMAIL = 'resoniratech@gmail.com';
export const FIXED_PRIMARY_TO = 'tulasitakur05@gmail.com';
export const FIXED_CC_EMAIL = 'resoniratech@gmail.com';

function getEnv(key: string): string {
  return (typeof Netlify !== 'undefined' ? Netlify.env.get(key) : undefined) || process.env[key] || '';
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function base64UrlEncode(str: string): string {
  return Buffer.from(str, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function encodeMimeSubject(subject: string): string {
  return `=?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`;
}

function formatDateTimeIst(iso: string): { dateStr: string; timeStr: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return { dateStr: iso, timeStr: '' };
  }
  const dateStr = d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
  const timeStr = d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  });
  return { dateStr, timeStr: `${timeStr} IST` };
}

function formatDurationHuman(seconds?: number | null): string {
  const safe = Math.max(0, Math.round(Number(seconds) || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')} (${safe}s)`;
}

function wrapMultipartMime(subject: string, textBody: string, htmlBody: string): string {
  const boundary = `resonira_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  return [
    `From: Resonira CRM <${FIXED_SENDER_EMAIL}>`,
    `To: ${FIXED_PRIMARY_TO}`,
    `Cc: ${FIXED_CC_EMAIL}`,
    `Subject: ${encodeMimeSubject(subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 7bit',
    '',
    textBody,
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: 7bit',
    '',
    htmlBody,
    '',
    `--${boundary}--`,
  ].join('\r\n');
}

export function buildCallSummaryMime(params: {
  siteUrl: string;
  customerId: string;
  customerName: string;
  phoneNumber: string;
  businessName?: string;
  assignedAgent: string;
  callAtIso: string;
  connectedDurationSeconds: number;
  totalDurationSeconds?: number | null;
  dispositions: string[];
  notes: string;
  callbackAtIso?: string | null;
}): { subject: string; rawMime: string; textBody: string; htmlBody: string } {
  const dispList = params.dispositions.length > 0 ? params.dispositions : ['Connected'];
  const subject = `Resonira CRM – Call Update: ${params.customerName} – ${dispList.join(' / ')}`;
  const { dateStr: callDateStr, timeStr: callTimeStr } = formatDateTimeIst(params.callAtIso);
  const cbFmt = params.callbackAtIso ? formatDateTimeIst(params.callbackAtIso) : null;
  const cleanSite = params.siteUrl.replace(/\/+$/, '');
  const customerLink = `${cleanSite}/?customerId=${encodeURIComponent(params.customerId)}`;
  const logoUrl = `${cleanSite}/icon-192.png`;
  const durStr = formatDurationHuman(params.connectedDurationSeconds);
  const totalDurStr =
    typeof params.totalDurationSeconds === 'number'
      ? formatDurationHuman(params.totalDurationSeconds)
      : null;

  const textLines = [
    'Hello,',
    '',
    'A customer call has been completed and logged in Resonira CRM.',
    '',
    `Customer: ${params.customerName}`,
    `Phone: ${params.phoneNumber || '—'}`,
    ...(params.businessName ? [`Business: ${params.businessName}`] : []),
    `Assigned Agent: ${params.assignedAgent || 'Team Agent'}`,
    '',
    'Call Details:',
    `Call Date: ${callDateStr}`,
    `Call Time: ${callTimeStr}`,
    `Call Duration: ${durStr}${totalDurStr ? ` (Total Session: ${totalDurStr})` : ''}`,
    '',
    'Selected Dispositions:',
    ...dispList,
    '',
    'Call Notes:',
    params.notes || 'None',
    '',
  ];

  if (cbFmt) {
    textLines.push(
      'Scheduled Callback:',
      `Date: ${cbFmt.dateStr}`,
      `Time: ${cbFmt.timeStr}`,
      ''
    );
  }

  textLines.push(
    `Open Customer Record: ${customerLink}`,
    '',
    'Please review the customer record and take the required action.',
    '',
    'Regards,',
    'Resonira CRM'
  );

  const textBody = textLines.join('\n');

  const htmlBody = `<!DOCTYPE html>
<html>
<body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <div style="max-width:580px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
    <div style="padding:20px 24px;background:#ffffff;border-bottom:1px solid #e2e8f0;display:flex;align-items:center;gap:12px;">
      <img src="${escapeHtml(logoUrl)}" alt="Resonira CRM" width="44" height="44" style="border-radius:10px;display:block;" />
      <div>
        <div style="font-size:18px;font-weight:800;color:#0f172a;">Resonira CRM</div>
        <div style="font-size:12px;font-weight:600;color:#0d9488;">Completed Call Summary</div>
      </div>
    </div>
    <div style="padding:24px;font-size:14px;line-height:1.6;">
      <p style="margin-top:0;">Hello,</p>
      <p>A customer call has been completed and logged in <strong>Resonira CRM</strong>.</p>
      <div style="background:#f1f5f9;border-radius:10px;padding:16px;margin:16px 0;">
        <div><strong>Customer:</strong> ${escapeHtml(params.customerName)}</div>
        <div><strong>Phone:</strong> ${escapeHtml(params.phoneNumber || '—')}</div>
        ${params.businessName ? `<div><strong>Business:</strong> ${escapeHtml(params.businessName)}</div>` : ''}
        <div><strong>Assigned Agent:</strong> ${escapeHtml(params.assignedAgent || 'Team Agent')}</div>
      </div>
      <div style="background:#f0fdfa;border:1px solid #ccfbf1;border-radius:10px;padding:16px;margin:16px 0;">
        <div style="font-size:12px;font-weight:700;text-transform:uppercase;color:#0f766e;margin-bottom:8px;">Call Details</div>
        <div><strong>Call Date:</strong> ${escapeHtml(callDateStr)}</div>
        <div><strong>Call Time:</strong> ${escapeHtml(callTimeStr)}</div>
        <div><strong>Call Duration:</strong> ${escapeHtml(durStr)}${totalDurStr ? ` · Total Session: ${escapeHtml(totalDurStr)}` : ''}</div>
      </div>
      <div style="margin:16px 0;">
        <div style="font-size:12px;font-weight:700;text-transform:uppercase;color:#475569;margin-bottom:6px;">Selected Dispositions</div>
        <div>${dispList.map((d) => `<span style="display:inline-block;margin:2px 6px 2px 0;padding:4px 10px;background:#e2e8f0;color:#0f172a;border-radius:999px;font-size:12px;font-weight:700;">${escapeHtml(d)}</span>`).join('')}</div>
      </div>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px;margin:16px 0;">
        <div style="font-size:12px;font-weight:700;text-transform:uppercase;color:#475569;margin-bottom:4px;">Call Notes</div>
        <div>${escapeHtml(params.notes || 'None')}</div>
      </div>
      ${
        cbFmt
          ? `<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:16px;margin:16px 0;">
              <div style="font-size:12px;font-weight:700;text-transform:uppercase;color:#b45309;margin-bottom:6px;">Scheduled Callback</div>
              <div><strong>Date:</strong> ${escapeHtml(cbFmt.dateStr)}</div>
              <div><strong>Time:</strong> ${escapeHtml(cbFmt.timeStr)}</div>
            </div>`
          : ''
      }
      <p style="margin:20px 0;">
        <a href="${escapeHtml(customerLink)}" style="display:inline-block;padding:12px 20px;background:#0d9488;color:#ffffff;text-decoration:none;font-weight:700;border-radius:8px;">Open Customer Record</a>
      </p>
      <p>Please review the customer record and take the required action.</p>
      <p style="margin-bottom:0;color:#475569;">Regards,<br/><strong>Resonira CRM</strong></p>
    </div>
  </div>
</body>
</html>`;

  return { subject, rawMime: wrapMultipartMime(subject, textBody, htmlBody), textBody, htmlBody };
}

export function buildCallbackReminderMime(params: {
  siteUrl: string;
  customerId: string;
  customerName: string;
  phoneNumber: string;
  businessName: string;
  assignedAgent: string;
  callbackAtIso: string;
  previousDisposition: string;
  callbackNotes: string;
}): { subject: string; rawMime: string; textBody: string; htmlBody: string } {
  const { dateStr, timeStr } = formatDateTimeIst(params.callbackAtIso);
  const subject = `URGENT: Callback with ${params.customerName} in 10 Minutes`;
  const cleanSite = params.siteUrl.replace(/\/+$/, '');
  const customerLink = `${cleanSite}/?customerId=${encodeURIComponent(params.customerId)}`;
  const logoUrl = `${cleanSite}/icon-192.png`;

  const textBody = [
    'Hello,',
    '',
    'URGENT: You have a scheduled customer callback in 10 minutes.',
    '',
    'Customer Details:',
    `Customer Name: ${params.customerName}`,
    `Phone Number: ${params.phoneNumber || '—'}`,
    `Business Name: ${params.businessName || '—'}`,
    `Assigned Agent: ${params.assignedAgent || 'Team Agent'}`,
    '',
    'Callback Details:',
    `Callback Date: ${dateStr}`,
    `Callback Time: ${timeStr}`,
    `Previous Call Disposition: ${params.previousDisposition || 'Call Back Later'}`,
    `Callback Notes: ${params.callbackNotes || 'None'}`,
    '',
    `Open Customer Record: ${customerLink}`,
    '',
    'Please contact the customer at the scheduled time.',
    '',
    'Regards,',
    'Resonira CRM',
    'Smart Callback Reminder System',
  ].join('\n');

  const htmlBody = `<!DOCTYPE html>
<html>
<body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <div style="max-width:580px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
    <div style="padding:20px 24px;background:#ffffff;border-bottom:1px solid #e2e8f0;display:flex;align-items:center;gap:12px;">
      <img src="${escapeHtml(logoUrl)}" alt="Resonira CRM" width="44" height="44" style="border-radius:10px;display:block;" />
      <div>
        <div style="font-size:18px;font-weight:800;color:#0f172a;">Resonira CRM</div>
        <div style="font-size:12px;font-weight:700;color:#d97706;">URGENT · Callback Reminder (In 10 Minutes)</div>
      </div>
    </div>
    <div style="padding:24px;font-size:14px;line-height:1.6;">
      <p style="margin-top:0;">Hello,</p>
      <p>This is an automatic reminder from <strong>Resonira CRM</strong>. You have a scheduled customer callback in <strong>10 minutes</strong>.</p>
      <div style="background:#f1f5f9;border-radius:10px;padding:16px;margin:16px 0;">
        <div style="font-size:12px;font-weight:700;text-transform:uppercase;color:#475569;margin-bottom:8px;">Customer Details</div>
        <div><strong>Customer Name:</strong> ${escapeHtml(params.customerName)}</div>
        <div><strong>Phone Number:</strong> ${escapeHtml(params.phoneNumber || '—')}</div>
        <div><strong>Business Name:</strong> ${escapeHtml(params.businessName || '—')}</div>
        <div><strong>Assigned Agent:</strong> ${escapeHtml(params.assignedAgent || 'Team Agent')}</div>
      </div>
      <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:16px;margin:16px 0;">
        <div style="font-size:12px;font-weight:700;text-transform:uppercase;color:#b45309;margin-bottom:8px;">Callback Details</div>
        <div><strong>Callback Date:</strong> ${escapeHtml(dateStr)}</div>
        <div><strong>Callback Time:</strong> ${escapeHtml(timeStr)}</div>
        <div><strong>Previous Call Disposition:</strong> ${escapeHtml(params.previousDisposition || 'Call Back Later')}</div>
        <div><strong>Callback Notes:</strong> ${escapeHtml(params.callbackNotes || 'None')}</div>
      </div>
      <p style="margin:20px 0;">
        <a href="${escapeHtml(customerLink)}" style="display:inline-block;padding:12px 20px;background:#0d9488;color:#ffffff;text-decoration:none;font-weight:700;border-radius:8px;">Open Customer Record</a>
      </p>
      <p>Please contact the customer at the scheduled time.</p>
      <p style="margin-bottom:0;color:#475569;">Regards,<br/><strong>Resonira CRM</strong><br/>Smart Callback Reminder System</p>
    </div>
  </div>
</body>
</html>`;

  return { subject, rawMime: wrapMultipartMime(subject, textBody, htmlBody), textBody, htmlBody };
}

async function sendViaGmailSmtp(
  appPassword: string,
  built: { subject: string; textBody: string; htmlBody: string }
): Promise<{ id: string }> {
  const cleanPass = appPassword.replace(/\s+/g, '');
  const transporter = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: {
      user: FIXED_SENDER_EMAIL,
      pass: cleanPass,
    },
  });
  const info = await transporter.sendMail({
    from: `Resonira CRM <${FIXED_SENDER_EMAIL}>`,
    to: FIXED_PRIMARY_TO,
    cc: FIXED_CC_EMAIL,
    subject: built.subject,
    text: built.textBody,
    html: built.htmlBody,
  });
  return { id: String(info?.messageId || '') };
}

async function getGmailAccessToken(): Promise<string> {
  const clientId = getEnv('GMAIL_CLIENT_ID');
  const clientSecret = getEnv('GMAIL_CLIENT_SECRET');
  const refreshToken = getEnv('GMAIL_REFRESH_TOKEN');

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error(
      'Missing GMAIL_APP_PASSWORD or Gmail OAuth2 server credentials'
    );
  }

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });

  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) {
    throw new Error(json.error_description || json.error || `Gmail OAuth token error (${res.status})`);
  }
  return json.access_token;
}

async function sendViaGmailApi(accessToken: string, rawMime: string): Promise<{ id: string }> {
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      raw: base64UrlEncode(rawMime),
    }),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(json?.error?.message || `Gmail send HTTP ${res.status}`) as any;
    err.statusCode = res.status;
    throw err;
  }
  return { id: String(json.id || '') };
}

async function sbFetch(supabaseUrl: string, serviceKey: string, path: string, init: RequestInit = {}) {
  const url = `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/${path.replace(/^\//, '')}`;
  const res = await fetch(url, {
    ...init,
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { ok: res.ok, status: res.status, data: json };
}

async function verifySupabaseUserJwt(supabaseUrl: string, serviceKey: string, jwt: string): Promise<string | null> {
  if (!supabaseUrl || !serviceKey || !jwt) return null;
  try {
    const res = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${jwt}`,
      },
    });
    if (!res.ok) return null;
    const data: any = await res.json().catch(() => null);
    return data?.id ? String(data.id) : null;
  } catch {
    return null;
  }
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-webhook-secret',
};

function jsonCors(body: any, status = 200): Response {
  return Response.json(body, { status, headers: CORS_HEADERS });
}

export async function handleCallbackReminderRequest(
  req: Request,
  options: { allowScheduledInvocation?: boolean } = {}
): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return jsonCors({ error: 'Method not allowed' }, 405);
  }

  let body: any = null;
  try {
    body = await req.json();
  } catch {}

  const supabaseUrl = getEnv('SUPABASE_URL') || getEnv('EXPO_PUBLIC_SUPABASE_URL');
  const serviceKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');
  const siteUrl = getEnv('EXPO_PUBLIC_SITE_URL') || 'https://crm-9t61.netlify.app';

  const isScheduled = Boolean(options.allowScheduledInvocation && body?.next_run);
  if (!isScheduled) {
    const expectedSecret = getEnv('PUSH_WEBHOOK_SECRET') || getEnv('REMINDER_WEBHOOK_SECRET');
    const webhookHeader = req.headers.get('x-webhook-secret') || '';
    const bearerToken = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') || '';
    const hasValidSecret = Boolean(
      expectedSecret && (webhookHeader === expectedSecret || bearerToken === expectedSecret)
    );

    if (!hasValidSecret) {
      const requestedEventId = typeof body?.eventId === 'string' ? body.eventId.trim() : '';
      const verifiedUid =
        requestedEventId && bearerToken
          ? await verifySupabaseUserJwt(supabaseUrl, serviceKey, bearerToken)
          : null;
      if (!verifiedUid) {
        return jsonCors({ error: 'Unauthorized' }, 401);
      }
    }
  }

  if (!supabaseUrl || !serviceKey) {
    return jsonCors({ ok: false, error: 'Missing Supabase server configuration' }, 500);
  }

  const targetEventId = typeof body?.eventId === 'string' && body.eventId.trim() ? body.eventId.trim() : null;

  let mode: 'email_events' | 'legacy_reminders' = 'email_events';
  let dueRows: any[] = [];

  const eventClaimRes = await sbFetch(supabaseUrl, serviceKey, 'rpc/claim_due_email_events', {
    method: 'POST',
    body: JSON.stringify({ p_limit: 10, p_event_id: targetEventId }),
  });

  if (eventClaimRes.ok) {
    dueRows = Array.isArray(eventClaimRes.data) ? eventClaimRes.data : [];
  } else if (eventClaimRes.status === 404 || String(eventClaimRes.data?.message || '').includes('claim_due_email_events')) {
    mode = 'legacy_reminders';
    const remClaimRes = await sbFetch(supabaseUrl, serviceKey, 'rpc/claim_due_callback_reminders', {
      method: 'POST',
      body: JSON.stringify({ p_limit: 10 }),
    });
    if (!remClaimRes.ok) {
      return jsonCors(
        { ok: false, error: remClaimRes.data?.message || 'Failed to claim due reminders' },
        500
      );
    }
    dueRows = Array.isArray(remClaimRes.data) ? remClaimRes.data : [];
  } else {
    return jsonCors(
      { ok: false, error: eventClaimRes.data?.message || 'Failed to claim due email events' },
      500
    );
  }

  if (dueRows.length === 0) {
    return jsonCors({ ok: true, processed: 0, sent: 0 });
  }

  const smtpAppPassword = (getEnv('GMAIL_APP_PASSWORD') || getEnv('SMTP_PASS')).replace(/\s+/g, '');
  let gmailAccessToken: string | null = null;
  let authError: string | null = null;

  if (!smtpAppPassword) {
    try {
      gmailAccessToken = await getGmailAccessToken();
    } catch (err: any) {
      authError = err?.message || 'Missing GMAIL_APP_PASSWORD or Gmail OAuth2 server credentials';
    }
  }

  let sentCount = 0;
  const results: Array<{ id: string; eventType: string; status: string; error?: string; gmailMessageId?: string }> = [];

  for (const row of dueRows) {
    const nowIso = new Date().toISOString();
    const isLegacy = mode === 'legacy_reminders';
    const eventType: 'call_summary' | 'callback_reminder' = isLegacy
      ? 'callback_reminder'
      : row.event_type === 'call_summary'
        ? 'call_summary'
        : 'callback_reminder';
    const payload = (!isLegacy && row.payload && typeof row.payload === 'object' ? row.payload : {}) as Record<string, any>;
    const reminderId: string | null = isLegacy ? row.id : row.reminder_id || null;

    // When a callback is scheduled (Call Back Later), suppress the immediate call_summary
    // email so that only the callback_reminder fires 10 minutes before callback_at.
    const isCallbackCallSummary =
      eventType === 'call_summary' &&
      Boolean(
        reminderId ||
          payload.callback_at ||
          (Array.isArray(payload.dispositions) && payload.dispositions.includes('Call Back Later'))
      );

    if (isCallbackCallSummary && !isLegacy) {
      await sbFetch(supabaseUrl, serviceKey, `email_events?id=eq.${encodeURIComponent(row.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'cancelled',
          last_error: null,
        }),
      });
      results.push({ id: row.id, eventType, status: 'cancelled' });
      continue;
    }

    let customerName = payload.customer_name || 'Customer';
    let phoneNumber = payload.phone_number || '';
    let businessName = payload.business_name || '';
    let assignedAgent = payload.assigned_agent || 'Sales Agent';

    if (!payload.customer_name || !payload.phone_number) {
      const custRes = await sbFetch(
        supabaseUrl,
        serviceKey,
        `customers?id=eq.${encodeURIComponent(row.customer_id)}&select=name,contact_no,primary_phone,type_of_business,business_name&limit=1`
      );
      const cust = Array.isArray(custRes.data) ? custRes.data[0] : null;
      if (cust) {
        customerName = cust.name || customerName;
        phoneNumber = cust.contact_no || cust.primary_phone || phoneNumber;
        businessName = cust.type_of_business || cust.business_name || businessName;
      }
    }

    if (!payload.assigned_agent && row.agent_id) {
      const agRes = await sbFetch(
        supabaseUrl,
        serviceKey,
        `profiles?id=eq.${encodeURIComponent(row.agent_id)}&select=full_name,email&limit=1`
      );
      const ag = Array.isArray(agRes.data) ? agRes.data[0] : null;
      if (ag) {
        assignedAgent = ag.full_name || ag.email || assignedAgent;
      }
    }

    const callbackAtIso = payload.callback_at || row.callback_at || null;
    const scheduledEmailAtIso = row.scheduled_for || row.reminder_at || nowIso;

    const persistOutcome = async (
      status: 'sent' | 'retry' | 'failed',
      opts: { gmailMessageId?: string; errorMsg?: string } = {}
    ) => {
      if (!isLegacy) {
        await sbFetch(supabaseUrl, serviceKey, `email_events?id=eq.${encodeURIComponent(row.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            status,
            sent_at: status === 'sent' ? nowIso : null,
            gmail_message_id: opts.gmailMessageId || null,
            last_error: status === 'sent' ? null : opts.errorMsg || 'Unknown error',
          }),
        });
      }

      if (reminderId && eventType === 'callback_reminder') {
        await sbFetch(supabaseUrl, serviceKey, `callback_reminders?id=eq.${encodeURIComponent(reminderId)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            email_status: status,
            sent_at: status === 'sent' ? nowIso : null,
            last_error: status === 'sent' ? null : opts.errorMsg || 'Unknown error',
          }),
        });
        await sbFetch(supabaseUrl, serviceKey, 'callback_email_logs', {
          method: 'POST',
          body: JSON.stringify({
            reminder_id: reminderId,
            customer_id: row.customer_id,
            sender_email: FIXED_SENDER_EMAIL,
            primary_recipient: FIXED_PRIMARY_TO,
            cc_recipient: FIXED_CC_EMAIL,
            customer_name: customerName,
            callback_at: callbackAtIso || scheduledEmailAtIso,
            scheduled_email_at: scheduledEmailAtIso,
            sent_at: status === 'sent' ? nowIso : null,
            delivery_status: status,
            gmail_message_id: opts.gmailMessageId || null,
            error_message: status === 'sent' ? null : opts.errorMsg || null,
          }),
        });
      }
    };

    if ((!smtpAppPassword && !gmailAccessToken) || authError) {
      const retryable = Number(row.attempt_count || 1) < Number(row.max_attempts || 3);
      const nextStatus = retryable ? 'retry' : 'failed';
      await persistOutcome(nextStatus, { errorMsg: authError || 'Email transport not configured' });
      results.push({ id: row.id, eventType, status: nextStatus, error: authError || undefined });
      continue;
    }

    try {
      const built =
        eventType === 'call_summary'
          ? buildCallSummaryMime({
              siteUrl,
              customerId: row.customer_id,
              customerName,
              phoneNumber,
              businessName,
              assignedAgent,
              callAtIso: payload.ended_at || payload.initiated_at || row.created_at || nowIso,
              connectedDurationSeconds: Number(payload.connected_duration_seconds || 0),
              totalDurationSeconds:
                typeof payload.total_duration_seconds === 'number' ? payload.total_duration_seconds : null,
              dispositions: Array.isArray(payload.dispositions) ? payload.dispositions : ['Connected'],
              notes: payload.notes || '',
              callbackAtIso,
            })
          : buildCallbackReminderMime({
              siteUrl,
              customerId: row.customer_id,
              customerName,
              phoneNumber,
              businessName,
              assignedAgent,
              callbackAtIso: callbackAtIso || nowIso,
              previousDisposition: payload.previous_disposition || row.previous_disposition || 'Call Back Later',
              callbackNotes: payload.notes ?? row.notes ?? '',
            });

      const sent = smtpAppPassword
        ? await sendViaGmailSmtp(smtpAppPassword, built)
        : await sendViaGmailApi(gmailAccessToken!, built.rawMime);
      sentCount += 1;

      await persistOutcome('sent', { gmailMessageId: sent.id });
      results.push({ id: row.id, eventType, status: 'sent', gmailMessageId: sent.id });
    } catch (err: any) {
      const msg = err?.message || 'Email delivery failed';
      const retryable = Number(row.attempt_count || 1) < Number(row.max_attempts || 3);
      const nextStatus = retryable ? 'retry' : 'failed';

      await persistOutcome(nextStatus, { errorMsg: msg });
      results.push({ id: row.id, eventType, status: nextStatus, error: msg });
    }
  }

  return jsonCors({
    ok: true,
    mode,
    processed: dueRows.length,
    sent: sentCount,
    results,
  });
}
