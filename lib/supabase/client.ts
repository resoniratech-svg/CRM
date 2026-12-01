// ==============================================================================
// Resonira CRM: Supabase Client Initialization (Browser / Static Web Safe)
// Uses ONLY public URL + Anon Key and the signed-in user's JWT session.
// Privileged writes belong exclusively in server-side Netlify Functions.
// ==============================================================================

import { createClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL || '';
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';

export const isConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    !supabaseUrl.includes('dummy-project') &&
    !supabaseAnonKey.includes('dummy-anon-key')
);

const realtimeOptions: any = {
  params: {
    eventsPerSecond: 10,
  },
};

if (typeof window === 'undefined' && typeof WebSocket === 'undefined') {
  try {
    const ws = require('ws');
    realtimeOptions.transport = ws;
  } catch {
    // ws not needed in browser
  }
}

let nativeStorage: any = undefined;
if (Platform.OS !== 'web') {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    nativeStorage = require('@react-native-async-storage/async-storage').default;
  } catch {}
}

export const supabase = createClient<any>(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder-anon-key',
  {
    auth: {
      ...(nativeStorage ? { storage: nativeStorage } : {}),
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
    realtime: realtimeOptions,
  }
);

/**
 * Authenticated user-JWT REST helper (never uses service-role credentials).
 */
export async function supabaseRest(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: any;
    headers?: Record<string, string>;
  } = {}
) {
  if (!isConfigured) {
    return { data: null, error: { message: 'Supabase environment variables are not configured.' } };
  }

  const url = `${supabaseUrl}/rest/v1/${path.replace(/^\//, '')}`;
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData?.session?.access_token;
    if (!accessToken) {
      return { data: null, error: { message: 'Authentication session expired. Please sign in again.' } };
    }

    const res = await fetch(url, {
      method: options.method || 'GET',
      headers: {
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
        ...(options.headers || {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });

    if (!res.ok) {
      const errorText = await res.text();
      let parsed: any;
      try {
        parsed = JSON.parse(errorText);
      } catch {}
      return { data: null, error: { message: parsed?.message || errorText || 'Request failed' } };
    }

    const text = await res.text();
    let data: any = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { data, error: null };
  } catch (err: any) {
    return { data: null, error: { message: err?.message || 'Network fetch failed' } };
  }
}
