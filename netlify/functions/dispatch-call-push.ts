// ==============================================================================
// Netlify Function: dispatch-call-push
// Triggered by Supabase Database Webhook (INSERT on public.call_requests).
// 1. Native Android FCM HTTP v1 API -> high-priority data-only push (wakes closed app)
// 2. Expo Push API fallback -> if only ExponentPushToken[...] is stored
// 3. Web Push (VAPID) fallback -> PWA/mobile web companion
// Never embeds Firebase or Supabase credentials in client/APK code.
// ==============================================================================

import type { Context } from '@netlify/functions';
import crypto from 'node:crypto';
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
    expires_at?: string | null;
    is_test?: boolean;
  };
}

interface ServiceAccountCreds {
  project_id: string;
  client_email: string;
  private_key: string;
}

let cachedFcmToken: { token: string; expiresAtMs: number } | null = null;

function getFirebaseServiceAccount(): ServiceAccountCreds | null {
  const rawJson = getEnv('FIREBASE_SERVICE_ACCOUNT_JSON');
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (parsed.project_id && parsed.client_email && parsed.private_key) {
        return {
          project_id: parsed.project_id,
          client_email: parsed.client_email,
          private_key: String(parsed.private_key).replace(/\\n/g, '\n'),
        };
      }
    } catch {}
  }

  const project_id = getEnv('FIREBASE_PROJECT_ID');
  const client_email = getEnv('FIREBASE_CLIENT_EMAIL');
  const private_key = getEnv('FIREBASE_PRIVATE_KEY').replace(/\\n/g, '\n');
  if (project_id && client_email && private_key) {
    return { project_id, client_email, private_key };
  }
  return null;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

async function getFcmOAuthToken(creds: ServiceAccountCreds): Promise<string> {
  if (cachedFcmToken && Date.now() < cachedFcmToken.expiresAtMs - 60000) {
    return cachedFcmToken.token;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: creds.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const unsigned = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  const signature = base64UrlEncode(signer.sign(creds.private_key));
  const jwt = `${unsigned}.${signature}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });
  const tokenJson: any = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new Error(tokenJson.error_description || tokenJson.error || 'Failed to get Google OAuth2 token for FCM');
  }

  cachedFcmToken = {
    token: tokenJson.access_token,
    expiresAtMs: Date.now() + (Number(tokenJson.expires_in || 3600) * 1000),
  };
  return cachedFcmToken.token;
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

  const supabaseUrl = getEnv('SUPABASE_URL') || getEnv('EXPO_PUBLIC_SUPABASE_URL');
  const serviceKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !serviceKey) {
    return Response.json(
      { error: 'Missing required SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY' },
      { status: 500 }
    );
  }

  // 1. Look up active target device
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

  if (!targetDevice) {
    return Response.json({ success: false, message: 'No active dialer device found' }, { status: 200 });
  }

  // 2. Fetch customer metadata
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

  // Path A: Native Android FCM HTTP v1 API (high-priority data-only wakeup)
  const rawFcmToken: string = targetDevice.fcm_token || '';
  const fcmCreds = getFirebaseServiceAccount();
  if (rawFcmToken && fcmCreds) {
    try {
      const oauthToken = await getFcmOAuthToken(fcmCreds);
      const fcmRes = await fetch(
        `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(fcmCreds.project_id)}/messages:send`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${oauthToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            message: {
              token: rawFcmToken,
              android: {
                priority: 'HIGH',
                ttl: '60s',
              },
              data: {
                type: 'CALL_REQUEST',
                callRequestId: String(record.id),
                agentId: String(record.agent_id),
                deviceId: String(targetDevice.id),
                phone: String(record.phone_number),
                customerName: String(customerName),
                businessName: String(businessName),
                expiresAt: String(record.expires_at || ''),
                isTest: String(Boolean(record.is_test)),
              },
            },
          }),
        }
      );
      const fcmJson: any = await fcmRes.json().catch(() => ({}));
      const errStatus = fcmJson?.error?.details?.[0]?.errorCode || fcmJson?.error?.status || '';
      if (!fcmRes.ok && (errStatus === 'UNREGISTERED' || errStatus === 'NOT_FOUND' || errStatus === 'INVALID_ARGUMENT')) {
        await sbFetch(supabaseUrl, serviceKey, `devices?id=eq.${encodeURIComponent(targetDevice.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ fcm_token: null }),
        });
        return Response.json({ success: false, clearedInvalidFcmToken: true, fcmError: errStatus }, { status: 200 });
      }
      return Response.json({
        success: fcmRes.ok,
        transport: 'fcm_v1',
        deviceId: targetDevice.id,
        fcmJson,
      });
    } catch (err: any) {
      return Response.json({ error: err?.message || 'FCM v1 send failed' }, { status: 500 });
    }
  }

  // Skip test requests for user-visible Expo/Web alerts when not using native FCM
  if (record.is_test) {
    return Response.json({ success: true, skipped: 'test_request' }, { status: 200 });
  }

  // Path B: Native Android/iOS Expo Push API fallback
  const expoToken: string = targetDevice.expo_push_token || '';
  const isExpoToken =
    expoToken.startsWith('ExponentPushToken[') || expoToken.startsWith('ExpoPushToken[');

  if (isExpoToken) {
    const isAndroid = targetDevice.platform === 'android';
    const expoPayload: Record<string, any> = {
      to: expoToken,
      priority: 'high',
      channelId: 'call-requests',
      _contentAvailable: true,
      data: {
        type: 'CALL_REQUEST',
        callRequestId: record.id,
        phone: record.phone_number,
        customerName,
        businessName,
      },
    };

    if (!isAndroid) {
      expoPayload.title = `Call ${customerName}`;
      expoPayload.body = `${record.phone_number}${businessName ? ` (${businessName})` : ''} — Tap to dial`;
      expoPayload.sound = 'default';
    }

    const pushRes = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(expoPayload),
    });
    const expoJson = await pushRes.json().catch(() => ({}));
    return Response.json({
      success: pushRes.ok,
      transport: 'expo_push',
      deviceId: targetDevice.id,
      expoJson,
    });
  }

  // Path C: Web Push (VAPID) fallback for PWA/mobile web companion
  if (targetDevice.push_subscription) {
    const vapidPublicKey = getEnv('VAPID_PUBLIC_KEY') || getEnv('EXPO_PUBLIC_VAPID_PUBLIC_KEY');
    const vapidPrivateKey = getEnv('VAPID_PRIVATE_KEY');
    const vapidSubject = getEnv('VAPID_SUBJECT');

    if (!vapidPublicKey || !vapidPrivateKey || !vapidSubject) {
      return Response.json({ error: 'Missing VAPID server keys for Web Push' }, { status: 500 });
    }

    webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
    try {
      await webpush.sendNotification(
        targetDevice.push_subscription,
        JSON.stringify({
          callRequestId: record.id,
          phone: record.phone_number,
          customerName,
          businessName,
        }),
        { TTL: 60, urgency: 'high' }
      );
      return Response.json({
        success: true,
        transport: 'web_push',
        deviceId: targetDevice.id,
      });
    } catch (err: any) {
      const statusCode = err?.statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await sbFetch(supabaseUrl, serviceKey, `devices?id=eq.${encodeURIComponent(targetDevice.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ push_subscription: null }),
        });
        return Response.json({ success: false, removedExpiredSubscription: true, statusCode });
      }
      return Response.json({ error: err?.message || 'Web Push failed', statusCode }, { status: 500 });
    }
  }

  return Response.json(
    { success: false, message: 'Active device has neither FCM token, Expo push token, nor Web Push subscription' },
    { status: 200 }
  );
}
