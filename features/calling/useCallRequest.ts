// ==============================================================================
// Resonira CRM: Hardened Realtime + Polling + Native Android Call State Engine
// Desktop triggers call_request -> Supabase Realtime + Polling + Push -> Phone
// ==============================================================================

import { useEffect, useState, useCallback, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { supabase, supabaseRest, isConfigured } from '@/lib/supabase/client';
import { CallRequest, CallRequestStatus } from '@/lib/supabase/types';
import {
  triggerDirectTel,
  debugCallingLog,
  debugCallingWarn,
  debugCallingError,
} from '@/lib/calling/telephony';
import { ringtone } from '@/lib/calling/ringtone';
import {
  showBrowserCallNotification,
  showNativeFallbackCallNotification,
} from '@/lib/calling/alerts';
import {
  appendDialLog,
  attemptNativeAutoDial,
  canDialWithinRateLimit,
  getAutoDialEnabled,
  getRecentOutgoingCallDuration,
  getSelectedSimSlot,
  hasNativeDirectCall,
  isValidCallablePhone,
  markDialAttemptTimestamp,
  startNativeCallStateListener,
  stopNativeCallStateListener,
  subscribeDirectCallState,
} from '@/lib/calling/nativeDialer';

export type RealtimeConnectionState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error';

const TERMINAL_STATUSES: CallRequestStatus[] = [
  'ended',
  'missed',
  'expired',
  'cancelled',
];

function isExpiredRequest(req: Pick<CallRequest, 'expires_at' | 'triggered_at'>): boolean {
  const exp = req.expires_at
    ? new Date(req.expires_at).getTime()
    : new Date(req.triggered_at).getTime() + 60000;
  return Date.now() > exp;
}

async function insertCallRequestDb(payload: Record<string, any>): Promise<CallRequest> {
  debugCallingLog('DB.insertCallRequest', 'Inserting via authenticated supabase client:', payload);
  const res = await supabase.from('call_requests').insert(payload).select().single();
  if (!res.error && res.data) {
    debugCallingLog('DB.insertCallRequest', 'Succeeded via supabase client:', res.data.id);
    return res.data as CallRequest;
  }

  if (res.error?.message?.includes('Could not find the') && payload.customer_id) {
    debugCallingWarn(
      'DB.insertCallRequest',
      'New columns missing on call_requests (run SQL migration). Retrying with base columns:',
      res.error.message
    );
    const legacyPayload = {
      customer_id: payload.customer_id,
      agent_id: payload.agent_id,
      phone_number: payload.phone_number,
      status: 'pending',
    };
    const legacyRes = await supabase.from('call_requests').insert(legacyPayload).select().single();
    if (!legacyRes.error && legacyRes.data) {
      return legacyRes.data as CallRequest;
    }
  }

  debugCallingWarn('DB.insertCallRequest', 'Primary insert failed, trying authenticated REST:', res.error?.message);
  const restRes = await supabaseRest('call_requests', { method: 'POST', body: payload });
  if (restRes.error || !restRes.data) {
    const errMsg = restRes.error?.message || res.error?.message || 'Failed to insert call_request';
    debugCallingError('DB.insertCallRequest', 'Failed:', errMsg);
    throw new Error(errMsg);
  }
  const row = Array.isArray(restRes.data) ? restRes.data[0] : restRes.data;
  return row as CallRequest;
}

export async function updateCallRequestDb(
  id: string,
  patch: Partial<CallRequest> & Record<string, any>
): Promise<CallRequest | null> {
  debugCallingLog('DB.updateCallRequest', `Updating id=${id}`, patch);
  const res = await supabase.from('call_requests').update(patch).eq('id', id).select().single();
  if (!res.error && res.data) {
    return res.data as CallRequest;
  }

  debugCallingWarn('DB.updateCallRequest', `Primary update failed for id=${id}:`, res.error?.message);
  const restRes = await supabaseRest(`call_requests?id=eq.${id}`, { method: 'PATCH', body: patch });
  if (restRes.error) {
    debugCallingError('DB.updateCallRequest', `REST update failed for id=${id}:`, restRes.error.message);
    return null;
  }
  const row = Array.isArray(restRes.data) ? restRes.data[0] : restRes.data;
  return (row as CallRequest) || null;
}

async function fetchCallRequestByIdDb(id: string): Promise<CallRequest | null> {
  const res = await supabase.from('call_requests').select('*').eq('id', id).maybeSingle();
  if (!res.error && res.data) {
    return res.data as CallRequest;
  }
  const restRes = await supabaseRest(`call_requests?id=eq.${id}&limit=1`);
  if (!restRes.error && Array.isArray(restRes.data) && restRes.data.length > 0) {
    return restRes.data[0] as CallRequest;
  }
  return null;
}

async function fetchPendingForAgentDb(agentId: string): Promise<CallRequest[]> {
  const res = await supabase
    .from('call_requests')
    .select('*')
    .eq('agent_id', agentId)
    .eq('status', 'pending')
    .order('triggered_at', { ascending: false })
    .limit(10);

  if (!res.error && Array.isArray(res.data)) {
    return res.data as CallRequest[];
  }
  const restRes = await supabaseRest(
    `call_requests?agent_id=eq.${agentId}&status=eq.pending&order=triggered_at.desc&limit=10`
  );
  if (!restRes.error && Array.isArray(restRes.data)) {
    return restRes.data as CallRequest[];
  }
  return [];
}

// ─── Desktop: Trigger outbound call ───────────────────────────────────────────

export interface TriggerCallInput {
  customerId: string | null;
  agentId: string;
  deviceId?: string | null;
  phoneNumber: string;
  isTest?: boolean;
}

export function useTriggerCall() {
  return useMutation({
    mutationFn: async ({
      customerId,
      agentId,
      deviceId,
      phoneNumber,
      isTest = false,
    }: TriggerCallInput): Promise<CallRequest> => {
      const expiresAt = new Date(Date.now() + 60000).toISOString();

      if (!isConfigured) {
        return {
          id: 'cr-' + Date.now(),
          customer_id: customerId,
          agent_id: agentId,
          device_id: deviceId || null,
          phone_number: phoneNumber,
          status: 'pending',
          triggered_at: new Date().toISOString(),
          expires_at: expiresAt,
          is_test: isTest,
        };
      }

      const payload: Record<string, any> = {
        customer_id: customerId,
        agent_id: agentId,
        phone_number: phoneNumber,
        status: 'pending',
        expires_at: expiresAt,
        is_test: isTest,
      };
      if (deviceId) {
        payload.device_id = deviceId;
      }

      return insertCallRequestDb(payload);
    },
  });
}

// ─── Desktop: Subscribe + Poll + Expire live call_request status ──────────────

export function useCallRequestStatus(callRequestId: string | null) {
  const [status, setStatus] = useState<CallRequestStatus>('pending');
  const [callRequest, setCallRequest] = useState<CallRequest | null>(null);
  const [channelState, setChannelState] = useState<RealtimeConnectionState>('idle');

  const applyRow = useCallback((row: CallRequest) => {
    setCallRequest(row);
    setStatus(row.status);
  }, []);

  useEffect(() => {
    if (!callRequestId) {
      setStatus('pending');
      setCallRequest(null);
      setChannelState('idle');
      return;
    }

    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let retryAttempt = 0;
    let currentChannel: ReturnType<typeof supabase.channel> | null = null;

    const checkAndSyncRow = async () => {
      if (!isConfigured || cancelled) return;
      const row = await fetchCallRequestByIdDb(callRequestId);
      if (!row || cancelled) return;

      if (row.status === 'pending' && isExpiredRequest(row)) {
        debugCallingWarn('useCallRequestStatus', `Request ${callRequestId} expired after 60s`);
        const expiredRow = await updateCallRequestDb(callRequestId, { status: 'expired' });
        if (!cancelled) {
          applyRow(expiredRow || { ...row, status: 'expired' });
        }
        return;
      }

      applyRow(row);
    };

    checkAndSyncRow();

    if (!isConfigured) return;

    const subscribeChannel = () => {
      if (cancelled) return;
      if (currentChannel) {
        supabase.removeChannel(currentChannel);
      }

      setChannelState(retryAttempt > 0 ? 'reconnecting' : 'connecting');
      const channelName = `call_request_${callRequestId}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      debugCallingLog('useCallRequestStatus', `Subscribing ${channelName}, filter=id=eq.${callRequestId}`);

      currentChannel = supabase
        .channel(channelName)
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'call_requests',
            filter: `id=eq.${callRequestId}`,
          },
          (payload) => {
            const updated = payload.new as CallRequest;
            debugCallingLog('useCallRequestStatus', 'Realtime UPDATE received:', updated);
            if (!cancelled) applyRow(updated);
          }
        )
        .subscribe((subStatus, err) => {
          debugCallingLog('useCallRequestStatus', `Channel status=${subStatus}`, err || '');
          if (cancelled) return;

          if (subStatus === 'SUBSCRIBED') {
            retryAttempt = 0;
            setChannelState('connected');
          } else if (subStatus === 'CHANNEL_ERROR' || subStatus === 'TIMED_OUT' || subStatus === 'CLOSED') {
            setChannelState('reconnecting');
            const delay = Math.min(10000, 1000 * Math.pow(2, retryAttempt));
            retryAttempt += 1;
            if (reconnectTimer) clearTimeout(reconnectTimer);
            reconnectTimer = setTimeout(subscribeChannel, delay);
          }
        });
    };

    subscribeChannel();

    // 2s polling fallback
    const pollTimer = setInterval(() => {
      checkAndSyncRow();
    }, 2000);

    return () => {
      cancelled = true;
      clearInterval(pollTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (currentChannel) supabase.removeChannel(currentChannel);
    };
  }, [callRequestId, applyRow]);

  const markStatus = useCallback(
    async (nextStatus: CallRequestStatus, extra: Record<string, any> = {}) => {
      if (!callRequestId) return;
      const patch: Record<string, any> = { status: nextStatus, ...extra };
      if (nextStatus === 'ended') {
        patch.ended_at = patch.ended_at || new Date().toISOString();
        patch.completed_at = patch.completed_at || patch.ended_at;
      }
      setStatus(nextStatus);
      const updated = await updateCallRequestDb(callRequestId, patch);
      if (updated) setCallRequest(updated);
    },
    [callRequestId]
  );

  return { status, callRequest, channelState, markStatus };
}

// ─── Mobile Companion: Native Auto-Dial + Call State + Web Fallback ───────────

export interface IncomingCallRequest {
  id: string;
  customer_id: string | null;
  device_id?: string | null;
  phone_number: string;
  customer_name: string;
  business_name?: string;
  customer_city?: string;
  triggered_at: string;
  expires_at?: string | null;
}

export interface UseDialerListenerOptions {
  agentId: string | null;
  deviceId?: string | null;
  isActiveDevice?: boolean;
  isActive: boolean;
  authKey?: string | null;
  autoDialEnabled?: boolean;
  simSlot?: number | null;
  onTestRequestHandled?: (req: CallRequest) => void;
  onDialLogged?: () => void;
}

export function useDialerListener({
  agentId,
  deviceId,
  isActiveDevice = true,
  isActive,
  authKey,
  autoDialEnabled = getAutoDialEnabled(),
  simSlot = getSelectedSimSlot(),
  onTestRequestHandled,
  onDialLogged,
}: UseDialerListenerOptions) {
  const [incomingCall, setIncomingCall] = useState<IncomingCallRequest | null>(null);
  const [isDialing, setIsDialing] = useState(false);
  const [connectionState, setConnectionState] = useState<RealtimeConnectionState>('idle');
  const [lastEventAt, setLastEventAt] = useState<string | null>(null);

  const handledIdsRef = useRef<Set<string>>(new Set());
  const onTestHandledRef = useRef(onTestRequestHandled);
  onTestHandledRef.current = onTestRequestHandled;
  const onDialLoggedRef = useRef(onDialLogged);
  onDialLoggedRef.current = onDialLogged;

  // Tracks active native phone call to emit connected/ended/duration_seconds
  const activeNativeCallRef = useRef<{
    id: string;
    phoneNumber: string;
    startedAtMs: number;
    sawOffhook: boolean;
    connectedAtMs: number | null;
  } | null>(null);

  // Listen to native Android TelephonyManager / TelephonyCallback states
  useEffect(() => {
    if (Platform.OS !== 'android' || !isActive || !hasNativeDirectCall()) return;

    startNativeCallStateListener();
    const unsub = subscribeDirectCallState(async (evt) => {
      const tracked = activeNativeCallRef.current;
      if (!tracked) return;

      const eventMs = evt.timestampMs || Date.now();
      const nowIso = new Date(eventMs).toISOString();
      if (evt.state === 'OFFHOOK' && !tracked.sawOffhook) {
        tracked.sawOffhook = true;
        tracked.connectedAtMs = eventMs;
        await updateCallRequestDb(tracked.id, {
          status: 'connected',
          connected_at: nowIso,
        });
      } else if (evt.state === 'IDLE' && (tracked.sawOffhook || Date.now() - tracked.startedAtMs > 2500)) {
        const callId = tracked.id;
        const phone = tracked.phoneNumber;
        const startedAtMs = tracked.startedAtMs;
        const offhookConnectedMs = tracked.connectedAtMs;
        const endedAtMs = eventMs;
        activeNativeCallRef.current = null;

        const totalDurationSeconds = Math.max(0, Math.round((endedAtMs - startedAtMs) / 1000));
        const callLogRes = await getRecentOutgoingCallDuration(phone, startedAtMs);

        let connectedDurationSeconds: number;
        let durationSource: 'android_call_log' | 'telephony_offhook';
        let connectedAtIso: string | null;

        if (callLogRes.found) {
          connectedDurationSeconds = callLogRes.durationSeconds;
          durationSource = 'android_call_log';
          connectedAtIso =
            connectedDurationSeconds > 0
              ? new Date(endedAtMs - connectedDurationSeconds * 1000).toISOString()
              : null;
        } else {
          connectedDurationSeconds = offhookConnectedMs
            ? Math.max(1, Math.round((endedAtMs - offhookConnectedMs) / 1000))
            : 0;
          durationSource = 'telephony_offhook';
          connectedAtIso = offhookConnectedMs ? new Date(offhookConnectedMs).toISOString() : null;
        }

        await updateCallRequestDb(callId, {
          status: 'ended',
          ended_at: nowIso,
          completed_at: nowIso,
          connected_at: connectedAtIso,
          duration_seconds: connectedDurationSeconds,
          total_duration_seconds: totalDurationSeconds,
          duration_source: durationSource,
        });
      }
    });

    return () => {
      unsub();
      stopNativeCallStateListener();
    };
  }, [isActive]);

  const processIncomingRequest = useCallback(
    async (req: CallRequest, source: 'realtime' | 'poll' | 'push') => {
      if (!req || !req.id) return;
      if (handledIdsRef.current.has(req.id)) return;

      // 1. Validate status = 'pending'
      if (req.status !== 'pending') return;

      // 2. Validate agent_id matches logged-in agent
      if (!agentId || req.agent_id !== agentId) {
        debugCallingWarn('useDialerListener', `Rejected request ${req.id}: agent mismatch`);
        return;
      }

      // 3. Validate device targeting (device_id equals this device, or null & active)
      if (req.device_id) {
        if (!deviceId || req.device_id !== deviceId) {
          debugCallingLog(
            'useDialerListener',
            `Ignoring request ${req.id} for device=${req.device_id} (this=${deviceId})`
          );
          return;
        }
      } else if (!isActiveDevice) {
        return;
      }

      // Handle Connection Test request silently without dialing
      if (req.is_test || req.phone_number === '+910000000000') {
        handledIdsRef.current.add(req.id);
        setLastEventAt(new Date().toISOString());
        const nowIso = new Date().toISOString();
        const updated = await updateCallRequestDb(req.id, {
          ringing_at: nowIso,
          accepted_at: nowIso,
          connected_at: nowIso,
          ended_at: nowIso,
          duration_seconds: 0,
          status: 'ended',
        });
        onTestHandledRef.current?.(updated || { ...req, status: 'ended' });
        return;
      }

      // 4. Validate not expired
      if (isExpiredRequest(req)) {
        handledIdsRef.current.add(req.id);
        debugCallingWarn('useDialerListener', `Request ${req.id} expired`);
        await updateCallRequestDb(req.id, {
          status: 'expired',
          failure_reason: 'Request expired before delivery',
        });
        return;
      }

      // 5. Validate E.164 / Indian mobile phone number
      if (!isValidCallablePhone(req.phone_number)) {
        handledIdsRef.current.add(req.id);
        debugCallingWarn('useDialerListener', `Cancelled invalid phone number: ${req.phone_number}`);
        await updateCallRequestDb(req.id, {
          status: 'cancelled',
          failure_reason: 'Invalid phone number format',
        });
        await appendDialLog({
          id: req.id,
          phoneNumber: req.phone_number,
          customerName: 'Unknown',
          outcome: 'rejected',
          reason: 'Invalid phone number',
          timestamp: new Date().toISOString(),
        });
        onDialLoggedRef.current?.();
        return;
      }

      handledIdsRef.current.add(req.id);
      setLastEventAt(new Date().toISOString());
      debugCallingLog('useDialerListener', `Processing ${source} request ${req.id}`, req);

      updateCallRequestDb(req.id, { ringing_at: new Date().toISOString() }).catch(() => {});

      let customerName = 'Customer';
      let businessName = '';
      let customerCity = '';

      if (isConfigured && req.customer_id) {
        const { data: customer } = await supabase
          .from('customers')
          .select('name, business_name, type_of_business, city')
          .eq('id', req.customer_id)
          .maybeSingle();

        if (customer) {
          customerName = customer.name || 'Customer';
          businessName = (customer as any).type_of_business || customer.business_name || '';
          customerCity = customer.city || '';
        }
      }

      // Native Android Auto-Dial Path (ZERO taps when enabled)
      if (Platform.OS === 'android' && hasNativeDirectCall() && autoDialEnabled) {
        if (!canDialWithinRateLimit(5000)) {
          debugCallingWarn('useDialerListener', `Rate limit hit for ${req.id} (<5s since last dial)`);
          await updateCallRequestDb(req.id, {
            status: 'cancelled',
            failure_reason: 'Rate limited (max 1 dial per 5s)',
          });
          await appendDialLog({
            id: req.id,
            phoneNumber: req.phone_number,
            customerName,
            outcome: 'rate_limited',
            reason: 'Max 1 dial per 5 seconds',
            timestamp: new Date().toISOString(),
          });
          onDialLoggedRef.current?.();
          return;
        }

        // Atomic conditional claim so native ForegroundService/FCM and JS listener never double-dial
        const nowIso = new Date().toISOString();
        const { data: claimedRows, error: claimErr } = await supabase
          .from('call_requests')
          .update({
            status: 'dialing',
            ringing_at: nowIso,
            accepted_at: nowIso,
            dial_started_at: nowIso,
          })
          .eq('id', req.id)
          .eq('status', 'pending')
          .select();

        if (claimErr || !Array.isArray(claimedRows) || claimedRows.length === 0) {
          debugCallingLog(
            'useDialerListener',
            `Request ${req.id} already claimed by native background service; skipping JS duplicate dial.`
          );
          return;
        }

        const dialRes = await attemptNativeAutoDial(req.phone_number, simSlot);
        if (dialRes.ok) {
          activeNativeCallRef.current = {
            id: req.id,
            phoneNumber: req.phone_number,
            startedAtMs: Date.now(),
            sawOffhook: false,
            connectedAtMs: null,
          };
          await appendDialLog({
            id: req.id,
            phoneNumber: req.phone_number,
            customerName,
            outcome: 'auto_dialed',
            simSlot,
            timestamp: nowIso,
          });
          onDialLoggedRef.current?.();
          return;
        }

        // ACTION_CALL blocked or missing CALL_PHONE permission -> restore pending + warn desktop + fallback notification
        const reasonText = dialRes.needsPermission
          ? 'Phone needs Call permission'
          : dialRes.reason || 'Auto-dial blocked by OS';
        await updateCallRequestDb(req.id, { status: 'pending', failure_reason: reasonText });
        await appendDialLog({
          id: req.id,
          phoneNumber: req.phone_number,
          customerName,
          outcome: 'blocked',
          reason: reasonText,
          simSlot,
          timestamp: new Date().toISOString(),
        });
        onDialLoggedRef.current?.();
        showNativeFallbackCallNotification({
          callRequestId: req.id,
          customerName,
          phoneNumber: req.phone_number,
        }).catch(() => {});
      } else if (source !== 'push') {
        showBrowserCallNotification(customerName, req.phone_number, businessName);
      }

      ringtone.start();
      setIncomingCall({
        id: req.id,
        customer_id: req.customer_id,
        device_id: req.device_id,
        phone_number: req.phone_number,
        customer_name: customerName,
        business_name: businessName,
        customer_city: customerCity,
        triggered_at: req.triggered_at,
        expires_at: req.expires_at,
      });
    },
    [agentId, deviceId, isActiveDevice, autoDialEnabled, simSlot]
  );

  const handleExternalCallRequestId = useCallback(
    async (callRequestId: string, action?: 'call' | 'decline') => {
      if (!callRequestId || !isConfigured) return;

      if (action === 'decline') {
        ringtone.stop();
        setIncomingCall((cur) => (cur?.id === callRequestId ? null : cur));
        await updateCallRequestDb(callRequestId, {
          status: 'cancelled',
          ended_at: new Date().toISOString(),
          completed_at: new Date().toISOString(),
        });
        return;
      }

      const row = await fetchCallRequestByIdDb(callRequestId);
      if (row) {
        await processIncomingRequest(row, 'push');
      }
    },
    [processIncomingRequest]
  );

  // Auto-dismiss overlay if request expires while unacknowledged
  useEffect(() => {
    if (!incomingCall) return;
    const expMs = incomingCall.expires_at
      ? new Date(incomingCall.expires_at).getTime()
      : new Date(incomingCall.triggered_at).getTime() + 60000;
    const remaining = Math.max(0, expMs - Date.now());
    const t = setTimeout(() => {
      ringtone.stop();
      setIncomingCall((cur) => (cur?.id === incomingCall.id ? null : cur));
    }, remaining + 1000);
    return () => clearTimeout(t);
  }, [incomingCall]);

  useEffect(() => {
    if (!agentId || !isActive || !isConfigured) {
      setConnectionState('idle');
      return;
    }

    let cancelled = false;
    let retryAttempt = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let currentChannel: ReturnType<typeof supabase.channel> | null = null;

    const pollPending = async () => {
      if (cancelled) return;
      const rows = await fetchPendingForAgentDb(agentId);
      for (const row of rows) {
        await processIncomingRequest(row, 'poll');
      }
    };

    const subscribeChannel = () => {
      if (cancelled) return;
      if (currentChannel) {
        supabase.removeChannel(currentChannel);
      }

      setConnectionState(retryAttempt > 0 ? 'reconnecting' : 'connecting');
      const channelName = `dialer_${agentId}_${deviceId || 'any'}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const filter = `agent_id=eq.${agentId}`;
      debugCallingLog('useDialerListener', `Subscribing channel=${channelName}, filter=${filter}, deviceId=${deviceId || 'any'}`);

      currentChannel = supabase
        .channel(channelName)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'call_requests',
            filter,
          },
          async (payload) => {
            debugCallingLog('useDialerListener', 'Realtime INSERT payload:', payload.new);
            await processIncomingRequest(payload.new as CallRequest, 'realtime');
          }
        )
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'call_requests',
            filter,
          },
          (payload) => {
            const updated = payload.new as CallRequest;
            if (TERMINAL_STATUSES.includes(updated.status)) {
              setIncomingCall((cur) => {
                if (cur?.id === updated.id) {
                  ringtone.stop();
                  return null;
                }
                return cur;
              });
            }
          }
        )
        .subscribe((subStatus, err) => {
          debugCallingLog('useDialerListener', `Channel ${channelName} status=${subStatus}`, err || '');
          if (cancelled) return;

          if (subStatus === 'SUBSCRIBED') {
            retryAttempt = 0;
            setConnectionState('connected');
            pollPending();
          } else if (subStatus === 'CHANNEL_ERROR' || subStatus === 'TIMED_OUT' || subStatus === 'CLOSED') {
            setConnectionState('reconnecting');
            const delay = Math.min(10000, 1000 * Math.pow(2, retryAttempt));
            retryAttempt += 1;
            if (reconnectTimer) clearTimeout(reconnectTimer);
            reconnectTimer = setTimeout(subscribeChannel, delay);
          }
        });
    };

    subscribeChannel();
    pollPending();

    const pollTimer = setInterval(pollPending, 3000);

    const handleVisibilityOrFocus = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        pollPending();
      }
    };

    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityOrFocus);
      window.addEventListener('focus', handleVisibilityOrFocus);
    }

    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        pollPending();
      }
    });

    return () => {
      cancelled = true;
      ringtone.stop();
      clearInterval(pollTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (currentChannel) supabase.removeChannel(currentChannel);
      if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
        window.removeEventListener('focus', handleVisibilityOrFocus);
      }
      appStateSub.remove();
    };
  }, [agentId, deviceId, isActive, authKey, processIncomingRequest]);

  // Manual 1-tap CALL handler (Native ACTION_CALL if available, else synchronous tel:)
  const acceptCall = useCallback(
    async (callRequestId: string, phoneNumber: string) => {
      setIsDialing(true);
      ringtone.stop();
      const customerName = incomingCall?.customer_name || 'Customer';
      setIncomingCall((cur) => (cur?.id === callRequestId ? null : cur));

      let dialStarted = false;
      if (Platform.OS === 'android' && hasNativeDirectCall()) {
        const res = await attemptNativeAutoDial(phoneNumber, simSlot);
        dialStarted = res.ok;
        if (res.ok) {
          activeNativeCallRef.current = {
            id: callRequestId,
            phoneNumber,
            startedAtMs: Date.now(),
            sawOffhook: false,
            connectedAtMs: null,
          };
        }
      }

      if (!dialStarted) {
        triggerDirectTel(phoneNumber);
        markDialAttemptTimestamp();
      }

      const nowIso = new Date().toISOString();
      await appendDialLog({
        id: callRequestId,
        phoneNumber,
        customerName,
        outcome: 'manual_dialed',
        simSlot,
        timestamp: nowIso,
      });
      onDialLoggedRef.current?.();

      if (isConfigured) {
        await updateCallRequestDb(callRequestId, {
          status: 'dialing',
          accepted_at: nowIso,
          dial_started_at: nowIso,
        });
      }
      setIsDialing(false);
    },
    [incomingCall?.customer_name, simSlot]
  );

  const declineCall = useCallback(
    async (callRequestId: string) => {
      ringtone.stop();
      const phoneNumber = incomingCall?.phone_number || '';
      const customerName = incomingCall?.customer_name || 'Customer';
      setIncomingCall((cur) => (cur?.id === callRequestId ? null : cur));

      await appendDialLog({
        id: callRequestId,
        phoneNumber,
        customerName,
        outcome: 'declined',
        timestamp: new Date().toISOString(),
      });
      onDialLoggedRef.current?.();

      if (isConfigured) {
        const nowIso = new Date().toISOString();
        await updateCallRequestDb(callRequestId, {
          status: 'cancelled',
          ended_at: nowIso,
          completed_at: nowIso,
        });
      }
    },
    [incomingCall]
  );

  return {
    incomingCall,
    isDialing,
    connectionState,
    lastEventAt,
    acceptCall,
    declineCall,
    dismissCall: declineCall,
    handleExternalCallRequestId,
  };
}
