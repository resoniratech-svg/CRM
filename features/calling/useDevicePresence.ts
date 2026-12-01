// ==============================================================================
// Resonira CRM: Device Registry, Pairing, Heartbeat & Online Presence Hooks
// ==============================================================================

import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, supabaseRest, isConfigured } from '@/lib/supabase/client';
import { Device, DevicePlatform } from '@/lib/supabase/types';
import {
  debugCallingLog,
  debugCallingWarn,
  setStoredPairedDeviceId,
} from '@/lib/calling/telephony';

export async function fetchAgentDevicesDb(agentId?: string | null): Promise<Device[]> {
  if (!isConfigured) return [];
  let query = supabase.from('devices').select('*').order('registered_at', { ascending: false });
  if (agentId) {
    query = query.eq('agent_id', agentId);
  }
  const res = await query;
  if (!res.error && Array.isArray(res.data)) {
    return res.data as Device[];
  }
  if (res.error) {
    debugCallingWarn('devices.fetch', 'Primary select failed, using supabaseRest:', res.error.message);
  }
  const restPath = agentId
    ? `devices?agent_id=eq.${agentId}&order=registered_at.desc`
    : 'devices?order=registered_at.desc';
  const restRes = await supabaseRest(restPath);
  if (!restRes.error && Array.isArray(restRes.data)) {
    return restRes.data as Device[];
  }
  return [];
}

export async function updateDeviceDb(deviceId: string, patch: Partial<Device>): Promise<Device | null> {
  const res = await supabase.from('devices').update(patch).eq('id', deviceId).select().single();
  if (!res.error && res.data) {
    return res.data as Device;
  }
  const restRes = await supabaseRest(`devices?id=eq.${deviceId}`, { method: 'PATCH', body: patch });
  if (!restRes.error && Array.isArray(restRes.data) && restRes.data.length > 0) {
    return restRes.data[0] as Device;
  }
  return null;
}

export async function setActiveDeviceExclusiveDb(agentId: string, targetDeviceId: string): Promise<Device | null> {
  const nowIso = new Date().toISOString();

  // Deactivate prior devices for this agent
  const deactRes = await supabase
    .from('devices')
    .update({ is_active: false })
    .eq('agent_id', agentId)
    .eq('is_active', true);

  if (deactRes.error) {
    debugCallingWarn('devices.switch', 'Primary deactivate failed, using supabaseRest:', deactRes.error.message);
    await supabaseRest(`devices?agent_id=eq.${agentId}&is_active=eq.true`, {
      method: 'PATCH',
      body: { is_active: false },
    });
  }

  // Activate target device
  const actRes = await supabase
    .from('devices')
    .update({ is_active: true, last_seen_at: nowIso })
    .eq('id', targetDeviceId)
    .eq('agent_id', agentId)
    .select()
    .single();

  if (!actRes.error && actRes.data) {
    return actRes.data as Device;
  }

  const restAct = await supabaseRest(`devices?id=eq.${targetDeviceId}`, {
    method: 'PATCH',
    body: { is_active: true, last_seen_at: nowIso },
  });
  if (restAct.error) {
    throw new Error(restAct.error.message);
  }
  return (Array.isArray(restAct.data) ? restAct.data[0] : restAct.data) as Device;
}

export async function registerOrPairDeviceDb(params: {
  agentId: string;
  deviceName: string;
  platform: DevicePlatform;
  expoPushToken?: string;
}): Promise<Device> {
  const nowIso = new Date().toISOString();
  const token = `pair_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
  const pairExpiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

  // Deactivate prior active devices for this agent
  const deactRes = await supabase
    .from('devices')
    .update({ is_active: false })
    .eq('agent_id', params.agentId)
    .eq('is_active', true);
  if (deactRes.error) {
    await supabaseRest(`devices?agent_id=eq.${params.agentId}&is_active=eq.true`, {
      method: 'PATCH',
      body: { is_active: false },
    });
  }

  const bodyWithToken: Record<string, any> = {
    agent_id: params.agentId,
    device_name: params.deviceName.trim(),
    platform: params.platform,
    expo_push_token: params.expoPushToken || `web-companion-${Date.now()}`,
    pairing_token: token,
    pairing_token_expires_at: pairExpiresAt,
    is_active: true,
    last_seen_at: nowIso,
  };

  let res = await supabase.from('devices').insert(bodyWithToken).select().single();
  if (!res.error && res.data) {
    return res.data as Device;
  }

  // If pairing_token column hasn't been migrated yet, retry cleanly without it
  if (res.error?.message?.includes('pairing_token')) {
    const { pairing_token, ...fallbackBody } = bodyWithToken;
    res = await supabase.from('devices').insert(fallbackBody).select().single();
    if (!res.error && res.data) {
      return res.data as Device;
    }
    const restFallback = await supabaseRest('devices', { method: 'POST', body: fallbackBody });
    if (restFallback.error) throw new Error(restFallback.error.message);
    return (Array.isArray(restFallback.data) ? restFallback.data[0] : restFallback.data) as Device;
  }

  debugCallingWarn('devices.register', 'Primary insert failed, using supabaseRest:', res.error?.message);
  let restRes = await supabaseRest('devices', { method: 'POST', body: bodyWithToken });
  if (restRes.error?.message?.includes('pairing_token')) {
    const { pairing_token, ...fallbackBody } = bodyWithToken;
    restRes = await supabaseRest('devices', { method: 'POST', body: fallbackBody });
  }
  if (restRes.error || !restRes.data) {
    throw new Error(restRes.error?.message || res.error?.message || 'Could not register device');
  }
  return (Array.isArray(restRes.data) ? restRes.data[0] : restRes.data) as Device;
}

export async function refreshPairingTokenDb(deviceId: string): Promise<Device | null> {
  const token = `pair_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
  const pairExpiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  return updateDeviceDb(deviceId, {
    pairing_token: token,
    pairing_token_expires_at: pairExpiresAt,
  });
}

export async function claimPairingTokenDb(agentId: string, pairToken: string): Promise<Device | null> {
  const cleanToken = (pairToken || '').trim();
  if (!cleanToken) {
    throw new Error('Missing pairing token.');
  }

  const devices = await fetchAgentDevicesDb(agentId);
  const match = devices.find((d) => d.pairing_token === cleanToken);
  if (!match) {
    throw new Error('Pairing QR code is invalid, already used, or belongs to another account. Generate a fresh 5-minute QR on desktop.');
  }

  if (match.agent_id !== agentId) {
    throw new Error('This pairing token belongs to a different agent account.');
  }

  if (
    match.pairing_token_expires_at &&
    Date.now() > new Date(match.pairing_token_expires_at).getTime()
  ) {
    await updateDeviceDb(match.id, { pairing_token: null, pairing_token_expires_at: null });
    throw new Error('Pairing QR code expired (5-minute limit). Generate a fresh QR link on desktop.');
  }

  // Deactivate prior devices for this agent
  await supabase
    .from('devices')
    .update({ is_active: false })
    .eq('agent_id', agentId)
    .eq('is_active', true);

  // Atomically claim & invalidate single-use pairing_token
  const nowIso = new Date().toISOString();
  const res = await supabase
    .from('devices')
    .update({
      is_active: true,
      last_seen_at: nowIso,
      pairing_token: null,
      pairing_token_expires_at: null,
    })
    .eq('id', match.id)
    .eq('agent_id', agentId)
    .eq('pairing_token', cleanToken)
    .select()
    .maybeSingle();

  if (res.error || !res.data) {
    throw new Error('Pairing token was already used. Generate a new 5-minute pairing QR on desktop.');
  }

  const claimed = res.data as Device;
  setStoredPairedDeviceId(claimed.id);
  return claimed;
}

/**
 * Live active device query with Supabase Realtime updates + 10s interval
 * so Desktop immediately reflects Phone Online (< 40s) vs Phone Offline.
 */
export function useActiveDialerDevice(agentId?: string | null, subscribeRealtime = false) {
  const queryClient = useQueryClient();

  const query = useQuery<Device | null>({
    queryKey: ['active-device', agentId || 'all'],
    enabled: isConfigured,
    refetchInterval: 10000,
    queryFn: async () => {
      const devices = await fetchAgentDevicesDb(agentId);
      const active = devices.find((d) => d.is_active) || null;
      return active;
    },
  });

  useEffect(() => {
    if (!subscribeRealtime || !isConfigured || !agentId) return;
    const uniqueChannel = `devices_presence_${agentId}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const ch = supabase
      .channel(uniqueChannel)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'devices', filter: `agent_id=eq.${agentId}` },
        () => {
          queryClient.invalidateQueries({ queryKey: ['active-device'] });
          queryClient.invalidateQueries({ queryKey: ['agent-devices'] });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(ch);
    };
  }, [subscribeRealtime, agentId, queryClient]);

  return query;
}

/**
 * Sends a heartbeat every 15s from the phone companion to keep last_seen_at fresh.
 */
export function useCompanionHeartbeat(deviceId: string | null, enabled: boolean) {
  const [lastHeartbeatAt, setLastHeartbeatAt] = useState<string | null>(null);

  useEffect(() => {
    if (!deviceId || !enabled || !isConfigured) return;

    const sendHeartbeat = async () => {
      const nowIso = new Date().toISOString();
      debugCallingLog('heartbeat', `Updating last_seen_at for device=${deviceId}`);
      const updated = await updateDeviceDb(deviceId, { last_seen_at: nowIso });
      if (updated) {
        setLastHeartbeatAt(nowIso);
      }
    };

    sendHeartbeat();
    const timer = setInterval(sendHeartbeat, 15000);

    const onVisibility = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        sendHeartbeat();
      }
    };

    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }

    return () => {
      clearInterval(timer);
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }, [deviceId, enabled]);

  return { lastHeartbeatAt };
}
