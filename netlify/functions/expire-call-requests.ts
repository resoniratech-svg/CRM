// ==============================================================================
// Netlify Scheduled Function: expire-call-requests
// Runs every minute to mark stale pending call_requests past expires_at as expired
// ==============================================================================

import type { Config } from '@netlify/functions';

declare const Netlify: {
  env: {
    get(key: string): string | undefined;
  };
};

function getEnv(key: string): string {
  return (typeof Netlify !== 'undefined' ? Netlify.env.get(key) : undefined) || process.env[key] || '';
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  let nextRun: string | undefined;
  let body: any = null;
  try {
    body = await req.json();
    nextRun = body?.next_run;
  } catch {}

  // Scheduled Netlify invocations pass next_run; manual HTTP POSTs must present PUSH_WEBHOOK_SECRET.
  if (!nextRun) {
    const expectedSecret = getEnv('PUSH_WEBHOOK_SECRET');
    const provided =
      req.headers.get('x-webhook-secret') ||
      req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ||
      '';
    if (!expectedSecret || provided !== expectedSecret) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }
  }

  const supabaseUrl = getEnv('SUPABASE_URL') || getEnv('EXPO_PUBLIC_SUPABASE_URL');
  const serviceKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !serviceKey) {
    console.warn('expire-call-requests: missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
    return Response.json({ ok: false, error: 'Missing server config' }, { status: 500 });
  }

  const nowIso = new Date().toISOString();
  const baseUrl = supabaseUrl.replace(/\/+$/, '');

  // Expire pending rows where expires_at < now()
  const res = await fetch(
    `${baseUrl}/rest/v1/call_requests?status=eq.pending&expires_at=lt.${encodeURIComponent(nowIso)}`,
    {
      method: 'PATCH',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify({ status: 'expired' }),
    }
  );

  const expiredRows = res.ok ? await res.json().catch(() => []) : [];

  return Response.json({
    ok: res.ok,
    expiredCount: Array.isArray(expiredRows) ? expiredRows.length : 0,
    nextRun: nextRun || null,
  });
}

export const config: Config = {
  schedule: '* * * * *',
};
