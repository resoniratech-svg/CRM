// ==============================================================================
// Resonira CRM: Hardened Realtime + Polling Call Request System (Web/PWA)
// Desktop triggers call_request -> Supabase Realtime + Polling + Web Push -> Phone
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
import { showBrowserCallNotification } from '@/lib/calling/alerts';

export type RealtimeConnectionState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error';

const TERMINAL_STATUSES: CallRequestStatus[] = [
  'ended',
  'missed',
  'expired',
  'cancelled',
  'completed',
  'failed',
];

function isExpiredRequest(req: Pick<CallRequest, 'expires_at' | 'triggered_at'>): boolean {
  const exp = req.expires_at
    ? new Date(req.expires_at).getTime()
    : new Date(req.triggered_at).getTime() + 60000;
  return Date.now() > exp;
}

/**
 * Authenticated Supabase DB helpers (user JWT only, never service-role in client).
 */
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
      if (nextStatus === 'ended' || nextStatus === 'completed') {
        patch.completed_at = patch.completed_at || new Date().toISOString();
      }
      setStatus(nextStatus);
      const updated = await updateCallRequestDb(callRequestId, patch);
      if (updated) setCallRequest(updated);
    },
    [callRequestId]
  );

  return { status, callRequest, channelState, markStatus };
}

// ─── Mobile Companion: Listen + Poll + Reconnect + Sync Dialer ────────────────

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
  isActive: boolean;
  authKey?: string | null;
  onTestRequestHandled?: (req: CallRequest) => void;
}

export function useDialerListener({
  agentId,
  deviceId,
  isActive,
  authKey,
  onTestRequestHandled,
}: UseDialerListenerOptions) {
  const [incomingCall, setIncomingCall] = useState<IncomingCallRequest | null>(null);
  const [isDialing, setIsDialing] = useState(false);
  const [connectionState, setConnectionState] = useState<RealtimeConnectionState>('idle');
  const [lastEventAt, setLastEventAt] = useState<string | null>(null);

  const handledIdsRef = useRef<Set<string>>(new Set());
  const onTestHandledRef = useRef(onTestRequestHandled);
  onTestHandledRef.current = onTestRequestHandled;

  const processIncomingRequest = useCallback(
    async (req: CallRequest, source: 'realtime' | 'poll' | 'push') => {
      if (!req || !req.id) return;
      if (handledIdsRef.current.has(req.id)) return;
      if (req.status !== 'pending' && req.status !== 'dialing') return;

      // Enforce active device targeting when device_id is present
      if (req.device_id && deviceId && req.device_id !== deviceId) {
        debugCallingLog(
          'useDialerListener',
          `Ignoring ${source} request ${req.id} addressed to device=${req.device_id} (this device=${deviceId})`
        );
        return;
      }

      if (isExpiredRequest(req)) {
        debugCallingLog('useDialerListener', `Skipping expired request ${req.id}`);
        handledIdsRef.current.add(req.id);
        return;
      }

      handledIdsRef.current.add(req.id);
      setLastEventAt(new Date().toISOString());
      debugCallingLog('useDialerListener', `Processing ${source} request ${req.id}`, req);

      // Handle Connection Test request silently without ringing/dialing
      if (req.is_test || req.phone_number === '+910000000000') {
        const nowIso = new Date().toISOString();
        let updated = await updateCallRequestDb(req.id, {
          ringing_at: nowIso,
          accepted_at: nowIso,
          status: 'connected',
        });
        if (!updated) {
          updated = await updateCallRequestDb(req.id, {
            dial_started_at: nowIso,
            completed_at: nowIso,
            status: 'completed',
          });
        }
        onTestHandledRef.current?.(updated || { ...req, ringing_at: nowIso, accepted_at: nowIso, status: 'connected' });
        return;
      }

      // Acknowledge receipt so desktop shows "Phone ringing"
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

      ringtone.start();
      if (source !== 'push') {
        showBrowserCallNotification(customerName, req.phone_number, businessName);
      }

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
    [deviceId]
  );

  // Triggered when user opens /companion?call=<id>, ?decline=<id>, or receives SW postMessage
  const handleExternalCallRequestId = useCallback(
    async (callRequestId: string, action?: 'call' | 'decline') => {
      if (!callRequestId || !isConfigured) return;

      if (action === 'decline') {
        ringtone.stop();
        setIncomingCall((cur) => (cur?.id === callRequestId ? null : cur));
        await updateCallRequestDb(callRequestId, {
          status: 'cancelled',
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

    // 3s polling fallback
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

  // Synchronous tel: invocation MUST run BEFORE any await
  const acceptCall = useCallback((callRequestId: string, phoneNumber: string) => {
    setIsDialing(true);
    ringtone.stop();

    triggerDirectTel(phoneNumber);

    const nowIso = new Date().toISOString();
    setIncomingCall((cur) => (cur?.id === callRequestId ? null : cur));

    if (isConfigured) {
      updateCallRequestDb(callRequestId, {
        status: 'dialing',
        accepted_at: nowIso,
        dial_started_at: nowIso,
      })
        .catch((err) => {
          debugCallingError('acceptCall', 'Failed to update status to dialing:', err);
        })
        .finally(() => {
          setIsDialing(false);
        });
    } else {
      setIsDialing(false);
    }
  }, []);

  const declineCall = useCallback(async (callRequestId: string) => {
    ringtone.stop();
    setIncomingCall((cur) => (cur?.id === callRequestId ? null : cur));
    if (isConfigured) {
      await updateCallRequestDb(callRequestId, {
        status: 'cancelled',
        completed_at: new Date().toISOString(),
      });
    }
  }, []);

  const completeCall = useCallback(async (callRequestId: string) => {
    ringtone.stop();
    setIncomingCall((cur) => (cur?.id === callRequestId ? null : cur));
    if (isConfigured) {
      await updateCallRequestDb(callRequestId, {
        status: 'ended',
        completed_at: new Date().toISOString(),
      });
    }
  }, []);

  return {
    incomingCall,
    isDialing,
    connectionState,
    lastEventAt,
    acceptCall,
    declineCall,
    completeCall,
    dismissCall: declineCall,
    handleExternalCallRequestId,
  };
}
