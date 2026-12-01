// ==============================================================================
// Netlify Function: dispatch-call-push
// Triggered by Supabase Database Webhook (INSERT on public.call_requests).
// Sends Web Push (VAPID) to the active paired device's PushManager subscription.
// ==============================================================================

import type { Context } from '@netlify/functions';
import * as webpush from 'web-push';

declare const Netlify: {
  env: {
    get(key: string): string | undefined;
  };
};

function getEnv(key: string): string {
  return (typeof Netlify !== 'undefined' ? Netlify.env.get(key) : undefined) || process.env[key] || '';
}

interface WebhookPayload {
  type?: string;
  table?: string;
  record?: {
    id: string;
    customer_id?: string | null;
    agent_id: string;
    device_id?: string | null;
    phone_number: string;
    status?: string;
    is_test?: boolean;
  };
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

export default async function handler(req: Request, _context: Context): Promise<Response> {
  if (req.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  const expectedSecret = getEnv('PUSH_WEBHOOK_SECRET');
  const providedHeader =
    req.headers.get('x-webhook-secret') ||
    req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ||
    '';

  if (!expectedSecret || providedHeader !== expectedSecret) {
    return Response.json({ error: 'Unauthorized webhook secret' }, { status: 401 });
  }

  let body: WebhookPayload;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const record = body?.record;
  if (!record || !record.id || !record.agent_id || !record.phone_number) {
    return Response.json({ error: 'Missing required call_request record fields' }, { status: 400 });
  }

  if (record.is_test) {
    return Response.json({ success: true, skipped: 'test_request' }, { status: 200 });
  }

  const supabaseUrl = getEnv('SUPABASE_URL') || getEnv('EXPO_PUBLIC_SUPABASE_URL');
  const serviceKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');
  const vapidPublicKey = getEnv('VAPID_PUBLIC_KEY') || getEnv('EXPO_PUBLIC_VAPID_PUBLIC_KEY');
  const vapidPrivateKey = getEnv('VAPID_PRIVATE_KEY');
  const vapidSubject = getEnv('VAPID_SUBJECT') || 'mailto:info@resonira.com';

  if (!supabaseUrl || !serviceKey || !vapidPublicKey || !vapidPrivateKey) {
    return Response.json(
      { error: 'Missing required server environment variables (Supabase or VAPID)' },
      { status: 500 }
    );
  }

  // 1. Look up target device (must be is_active = true)
  let targetDevice: any = null;
  if (record.device_id) {
    const devRes = await sbFetch(
      supabaseUrl,
      serviceKey,
      `devices?id=eq.${encodeURIComponent(record.device_id)}&agent_id=eq.${encodeURIComponent(record.agent_id)}&is_active=eq.true&limit=1`
    );
    if (devRes.ok && Array.isArray(devRes.data) && devRes.data.length > 0) {
      targetDevice = devRes.data[0];
    }
  } else {
    const devRes = await sbFetch(
      supabaseUrl,
      serviceKey,
      `devices?agent_id=eq.${encodeURIComponent(record.agent_id)}&is_active=eq.true&order=last_seen_at.desc&limit=1`
    );
    if (devRes.ok && Array.isArray(devRes.data) && devRes.data.length > 0) {
      targetDevice = devRes.data[0];
    }
  }

  if (!targetDevice || !targetDevice.push_subscription) {
    return Response.json(
      { success: false, message: 'No active device with push_subscription found' },
      { status: 200 }
    );
  }

  // 2. Fetch customer metadata for rich notification text
  let customerName = 'Customer';
  let businessName = '';
  if (record.customer_id) {
    const custRes = await sbFetch(
      supabaseUrl,
      serviceKey,
      `customers?id=eq.${encodeURIComponent(record.customer_id)}&select=name,type_of_business,business_name&limit=1`
    );
    const cust = Array.isArray(custRes.data) ? custRes.data[0] : null;
    if (cust) {
      customerName = cust.name || 'Customer';
      businessName = cust.type_of_business || cust.business_name || '';
    }
  }

  // 3. Send Web Push notification via VAPID
  webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

  const pushPayload = JSON.stringify({
    callRequestId: record.id,
    phone: record.phone_number,
    customerName,
    businessName,
  });

  try {
    await webpush.sendNotification(targetDevice.push_subscription, pushPayload, {
      TTL: 60,
      urgency: 'high',
    });

    return Response.json({
      success: true,
      deviceId: targetDevice.id,
      deviceName: targetDevice.device_name,
    });
  } catch (err: any) {
    const statusCode = err?.statusCode;
    // Remove expired / unsubscribed push subscription on 404 / 410
    if (statusCode === 404 || statusCode === 410) {
      await sbFetch(supabaseUrl, serviceKey, `devices?id=eq.${encodeURIComponent(targetDevice.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ push_subscription: null }),
      });
      return Response.json(
        { success: false, removedExpiredSubscription: true, statusCode },
        { status: 200 }
      );
    }

    return Response.json(
      { error: err?.message || 'Web Push delivery failed', statusCode },
      { status: 500 }
    );
  }
}
