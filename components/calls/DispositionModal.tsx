// ==============================================================================
// Resonira CRM: Upgraded Log Call Disposition Modal (Desktop & Mobile)
// - Multi-select call dispositions (all 9 outcomes, never overwrites each other)
// - Read-only automatic Call Date, Call Time, Connected Duration & Total Duration
// - Dedicated Callback Date & Callback Time fields (shown & required for Call Back Later)
// - Atomic PostgreSQL transaction via log_call_disposition_tx RPC
// - Triggers immediate Call Summary email + 10-min Callback Reminder event
// ==============================================================================

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { View, Text, Pressable, TextInput, ScrollView, Platform, useWindowDimensions } from 'react-native';
import { PhoneCall, Calendar, Clock, AlertCircle, Check, Mail, X } from 'lucide-react-native';
import {
  Customer,
  CallDisposition,
  CustomerStatus,
  CallTrackingMetadata,
} from '@/lib/supabase/types';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { DatePickerField, TimePickerField } from '@/components/ui/DateTimePickerFields';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase, isConfigured } from '@/lib/supabase/client';
import { useToast } from '@/components/ui/Toast';
import { debugCallingLog, debugCallingWarn, debugCallingError } from '@/lib/calling/telephony';

export const DISPOSITIONS: { value: CallDisposition; label: string; color: string }[] = [
  { value: 'Connected', label: 'Connected', color: '#10b981' },
  { value: 'Interested', label: 'Interested', color: '#14b8a6' },
  { value: 'Converted', label: 'Converted', color: '#3b82f6' },
  { value: 'Call Back Later', label: 'Call Back Later', color: '#f59e0b' },
  { value: 'Not Reachable', label: 'Not Reachable', color: '#ef4444' },
  { value: 'Busy', label: 'Busy', color: '#f97316' },
  { value: 'No Answer', label: 'No Answer', color: '#94a3b8' },
  { value: 'Not Interested', label: 'Not Interested', color: '#ef4444' },
  { value: 'Wrong Number', label: 'Wrong Number', color: '#8b5cf6' },
];

export function parseFollowUpDateTime(dateInput: string, timeInput?: string): string {
  const cleanDate = (dateInput || '').trim();
  let year: number;
  let month: number;
  let day: number;

  const isoMatch = cleanDate.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  const dmyMatch = cleanDate.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);

  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else if (dmyMatch) {
    day = Number(dmyMatch[1]);
    month = Number(dmyMatch[2]);
    year = Number(dmyMatch[3]);
  } else {
    throw new Error('Invalid Callback Date. Use DD/MM/YYYY (e.g. 02/12/2026) or YYYY-MM-DD.');
  }

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    throw new Error('Invalid Callback calendar date.');
  }

  let hours = 9;
  let minutes = 0;
  const cleanTime = (timeInput || '').trim().toLowerCase();
  if (cleanTime) {
    const tMatch = cleanTime.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
    if (!tMatch) {
      throw new Error('Invalid Callback Time. Use e.g. 05:00 PM or 17:00.');
    }
    hours = Number(tMatch[1]);
    minutes = tMatch[2] ? Number(tMatch[2]) : 0;
    const meridiem = tMatch[3]?.toLowerCase();
    if (meridiem) {
      if (hours < 1 || hours > 12 || minutes > 59) {
        throw new Error('Invalid 12-hour Callback Time. Use e.g. 05:00 PM.');
      }
      if (meridiem === 'pm' && hours < 12) hours += 12;
      if (meridiem === 'am' && hours === 12) hours = 0;
    } else if (hours > 23 || minutes > 59) {
      throw new Error('Invalid 24-hour Callback Time. Use e.g. 17:00.');
    }
  }

  const parsed = new Date(year, month - 1, day, hours, minutes, 0, 0);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    throw new Error('Invalid Callback calendar date.');
  }
  return parsed.toISOString();
}

export function parseCallbackDateTime(
  dateInput: string,
  timeInput: string,
  options: { requireBoth?: boolean; requireFuture?: boolean } = {}
): string {
  const { requireBoth = true, requireFuture = true } = options;
  const cleanDate = (dateInput || '').trim();
  const cleanTime = (timeInput || '').trim();

  if (requireBoth && (!cleanDate || !cleanTime)) {
    throw new Error('Both Callback Date and Callback Time are required when Call Back Later is selected.');
  }
  if (!cleanDate) {
    throw new Error('Callback Date is required.');
  }
  if (cleanTime === '') {
    throw new Error('Callback Time is required.');
  }

  const iso = parseFollowUpDateTime(cleanDate, cleanTime);
  if (requireFuture && new Date(iso).getTime() <= Date.now()) {
    throw new Error('Callback Date and Callback Time must be in the future.');
  }
  return iso;
}

export function validateCallbackFields(
  dateInput: string,
  timeInput: string,
  nowMs = Date.now()
): {
  dateError: string | null;
  timeError: string | null;
  callbackIso: string | null;
  reminderIso: string | null;
} {
  const cleanDate = (dateInput || '').trim();
  const cleanTime = (timeInput || '').trim();
  let dateError: string | null = null;
  let timeError: string | null = null;

  let parsedDateMidnightMs: number | null = null;
  if (!cleanDate) {
    dateError = 'Callback Date is required.';
  } else {
    try {
      const dateOnlyIso = parseFollowUpDateTime(cleanDate, '12:00 pm');
      const d = new Date(dateOnlyIso);
      const nowD = new Date(nowMs);
      const todayMidnight = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate(), 0, 0, 0, 0).getTime();
      parsedDateMidnightMs = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
      if (parsedDateMidnightMs < todayMidnight) {
        dateError = 'Callback Date must be today or a future date.';
      }
    } catch (err: any) {
      dateError = err?.message || 'Enter a valid Callback Date.';
    }
  }

  if (!cleanTime) {
    timeError = 'Callback Time is required.';
  } else {
    try {
      parseFollowUpDateTime('2030-01-01', cleanTime);
    } catch (err: any) {
      timeError = err?.message || 'Select a valid Callback Time.';
    }
  }

  if (!dateError && !timeError) {
    try {
      const callbackIso = parseFollowUpDateTime(cleanDate, cleanTime);
      const cbMs = new Date(callbackIso).getTime();
      if (cbMs <= nowMs) {
        return {
          dateError: null,
          timeError: 'Combined Callback Date and Time must be in the future.',
          callbackIso: null,
          reminderIso: null,
        };
      }
      const reminderIso = new Date(cbMs - 10 * 60 * 1000).toISOString();
      return { dateError: null, timeError: null, callbackIso, reminderIso };
    } catch (err: any) {
      timeError = err?.message || 'Invalid callback date/time.';
    }
  }

  return { dateError, timeError, callbackIso: null, reminderIso: null };
}

function getTodayLocalYmd(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getCurrentLocalHm(): string {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatFullDateLocal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

export function computeLifecycleStatus(
  dispositions: CallDisposition[],
  currentStatus: CustomerStatus | string = 'New'
): CustomerStatus {
  if (dispositions.includes('Converted')) return 'Converted';
  if (
    dispositions.includes('Not Interested') &&
    !dispositions.includes('Interested') &&
    !dispositions.includes('Call Back Later')
  ) {
    return 'Lost';
  }
  if (dispositions.includes('Interested')) return 'Interested';
  if (dispositions.includes('Call Back Later')) return 'Follow-up';
  if (dispositions.includes('Connected') && currentStatus === 'New') return 'Contacted';
  return (currentStatus as CustomerStatus) || 'New';
}

export function mapDispositionToCustomerStatus(
  disposition: CallDisposition,
  hasFollowUpDate: boolean
): CustomerStatus | null {
  switch (disposition) {
    case 'Interested':
      return 'Interested';
    case 'Call Back Later':
      return 'Follow-up';
    case 'Converted':
      return 'Converted';
    case 'Not Interested':
      return 'Lost';
    default:
      return hasFollowUpDate ? 'Follow-up' : null;
  }
}

function formatDurationClock(secs: number): string {
  const safe = Math.max(0, Math.round(secs || 0));
  const m = Math.floor(safe / 60).toString().padStart(2, '0');
  const s = (safe % 60).toString().padStart(2, '0');
  return `${m}:${s} (${safe}s)`;
}

function formatLocalDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatLocalTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function getTrackingSourceLabel(source?: CallTrackingMetadata['trackingSource']): string {
  switch (source) {
    case 'android_call_log':
      return 'Android Call Log + Native SIM State (Verified Talk Time)';
    case 'telephony_offhook':
      return 'Android Telephony State (OFFHOOK → IDLE; grant Call Log permission for ring vs talk split)';
    case 'desktop_fallback':
    default:
      return 'Desktop / Manual End Fallback (browser cannot inspect OS SIM call state)';
  }
}

interface DispositionModalProps {
  visible: boolean;
  customer: Customer;
  agentId: string;
  trackingMeta?: CallTrackingMetadata;
  durationSeconds?: number;
  mode?: 'post_call' | 'manual_log';
  onCancel?: () => void;
  onComplete: () => void;
}

export const DispositionModal: React.FC<DispositionModalProps> = ({
  visible,
  customer,
  agentId,
  trackingMeta,
  durationSeconds = 0,
  mode = 'post_call',
  onCancel,
  onComplete,
}) => {
  const isManualLog = mode === 'manual_log';
  const qc = useQueryClient();
  const { showToast } = useToast();
  const { width } = useWindowDimensions();
  const isDesktopLayout = width >= 640;
  const scrollViewRef = useRef<ScrollView>(null);
  const [selectedDispositions, setSelectedDispositions] = useState<CallDisposition[]>([]);
  const [notes, setNotes] = useState('');
  const [callbackDate, setCallbackDate] = useState('');
  const [callbackTime, setCallbackTime] = useState('');
  const [manualCallDate, setManualCallDate] = useState(() => getTodayLocalYmd());
  const [manualCallTime, setManualCallTime] = useState(() => getCurrentLocalHm());
  const [manualDurationMins, setManualDurationMins] = useState('0');
  const [openedAtIso, setOpenedAtIso] = useState(() => new Date().toISOString());
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setOpenedAtIso(new Date().toISOString());
      setManualCallDate(getTodayLocalYmd());
      setManualCallTime(getCurrentLocalHm());
      setManualDurationMins('0');
      setSubmitError(null);
    }
  }, [visible, trackingMeta?.callRequestId, customer.id, mode]);

  const effectiveTracking: CallTrackingMetadata = useMemo(() => {
    if (isManualLog) {
      let endedIso = openedAtIso;
      try {
        if (manualCallDate.trim()) {
          endedIso = parseFollowUpDateTime(manualCallDate.trim(), manualCallTime.trim() || '12:00');
        }
      } catch {
        endedIso = openedAtIso;
      }
      const mins = Math.max(0, Number(manualDurationMins) || 0);
      const secs = Math.round(mins * 60);
      const endedMs = new Date(endedIso).getTime();
      const initiatedIso = secs > 0 ? new Date(endedMs - secs * 1000).toISOString() : endedIso;
      return {
        callRequestId: null,
        initiatedAt: initiatedIso,
        connectedAt: secs > 0 ? initiatedIso : null,
        endedAt: endedIso,
        connectedDurationSeconds: secs,
        totalDurationSeconds: secs,
        trackingSource: 'desktop_fallback',
      };
    }

    const connectedDurationSeconds =
      typeof trackingMeta?.connectedDurationSeconds === 'number'
        ? trackingMeta.connectedDurationSeconds
        : Math.max(0, durationSeconds || 0);
    const endedAt = trackingMeta?.endedAt || openedAtIso;
    const initiatedAt = trackingMeta?.initiatedAt || endedAt;
    const connectedAt = trackingMeta?.connectedAt || null;
    const totalDurationSeconds =
      typeof trackingMeta?.totalDurationSeconds === 'number'
        ? trackingMeta.totalDurationSeconds
        : null;
    const trackingSource = trackingMeta?.trackingSource || 'desktop_fallback';
    return {
      callRequestId: trackingMeta?.callRequestId || null,
      initiatedAt,
      connectedAt,
      endedAt,
      connectedDurationSeconds,
      totalDurationSeconds,
      trackingSource,
    };
  }, [
    isManualLog,
    manualCallDate,
    manualCallTime,
    manualDurationMins,
    trackingMeta,
    durationSeconds,
    openedAtIso,
  ]);

  const isCallBackLaterSelected = selectedDispositions.includes('Call Back Later');

  const callbackValidation = useMemo(() => {
    if (!isCallBackLaterSelected) {
      return { dateError: null, timeError: null, callbackIso: null, reminderIso: null };
    }
    return validateCallbackFields(callbackDate, callbackTime);
  }, [isCallBackLaterSelected, callbackDate, callbackTime]);

  const reminderPreview = useMemo(() => {
    if (!isCallBackLaterSelected || !callbackValidation.callbackIso || !callbackValidation.reminderIso) {
      return null;
    }
    const cbIso = callbackValidation.callbackIso;
    const remIso = callbackValidation.reminderIso;
    return {
      callbackDateFormatted: formatFullDateLocal(cbIso),
      callbackTimeFormatted: formatLocalTime(cbIso),
      reminderDateFormatted: formatFullDateLocal(remIso),
      reminderTimeFormatted: formatLocalTime(remIso),
      callbackLocal: `${formatFullDateLocal(cbIso)}, ${formatLocalTime(cbIso)}`,
      reminderLocal: `${formatFullDateLocal(remIso)}, ${formatLocalTime(remIso)}`,
    };
  }, [isCallBackLaterSelected, callbackValidation]);

  const toggleDisposition = (val: CallDisposition) => {
    setSubmitError(null);
    const wasSelected = selectedDispositions.includes(val);
    if (val === 'Call Back Later') {
      if (wasSelected) {
        // Clear any staged callback schedule when Call Back Later is deselected
        setCallbackDate('');
        setCallbackTime('');
      } else {
        setTimeout(() => {
          scrollViewRef.current?.scrollToEnd({ animated: true });
        }, 80);
      }
    }
    setSelectedDispositions((prev) =>
      prev.includes(val) ? prev.filter((item) => item !== val) : [...prev, val]
    );
  };

  const triggerImmediateSummaryEmail = async (summaryEventId?: string | null) => {
    if (!summaryEventId || !isConfigured) return;
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (!accessToken) return;

      const isLocalDevHost =
        typeof window !== 'undefined' &&
        (window.location?.hostname === 'localhost' || window.location?.hostname === '127.0.0.1');
      const baseUrl = isLocalDevHost
        ? process.env.EXPO_PUBLIC_LOCAL_EMAIL_URL ||
          process.env.EXPO_PUBLIC_SITE_URL ||
          'http://localhost:8889'
        : typeof window !== 'undefined' && window.location?.origin
          ? window.location.origin
          : process.env.EXPO_PUBLIC_SITE_URL || 'https://crm-9t61.netlify.app';

      const resp = await fetch(
        `${baseUrl.replace(/\/+$/, '')}/.netlify/functions/send-callback-reminders`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ eventId: summaryEventId }),
        }
      );
      if (!resp.ok) {
        debugCallingWarn('DispositionModal.summaryEmail', 'Immediate dispatch returned HTTP', resp.status);
      }
    } catch (err: any) {
      debugCallingWarn('DispositionModal.summaryEmail', 'Immediate dispatch deferred to scheduler:', err?.message);
    }
  };

  const saveCall = useMutation({
    mutationFn: async () => {
      if (selectedDispositions.length === 0) {
        throw new Error('Please select at least one call disposition.');
      }

      let callbackAtIso: string | null = null;
      if (isCallBackLaterSelected) {
        callbackAtIso = parseCallbackDateTime(callbackDate, callbackTime, {
          requireBoth: true,
          requireFuture: true,
        });
      }

      if (!isConfigured) {
        return {
          ok: true,
          dispositions: selectedDispositions,
          callback_at: callbackAtIso,
          summary_email_event_id: null,
        };
      }

      debugCallingLog('DispositionModal.log_call_disposition_tx', 'Calling atomic RPC', {
        customer_id: customer.id,
        dispositions: selectedDispositions,
        callback_at: callbackAtIso,
        tracking: effectiveTracking,
      });

      const { data: rpcData, error: rpcError } = await supabase.rpc('log_call_disposition_tx', {
        p_customer_id: customer.id,
        p_dispositions: selectedDispositions,
        p_notes: notes.trim() || null,
        p_callback_at: callbackAtIso,
        p_call_request_id: effectiveTracking.callRequestId || null,
        p_initiated_at: effectiveTracking.initiatedAt || null,
        p_connected_at: effectiveTracking.connectedAt || null,
        p_ended_at: effectiveTracking.endedAt || new Date().toISOString(),
        p_connected_duration_seconds: effectiveTracking.connectedDurationSeconds,
        p_total_duration_seconds: effectiveTracking.totalDurationSeconds ?? null,
        p_tracking_source: effectiveTracking.trackingSource,
      });

      if (rpcError) {
        debugCallingError('DispositionModal.log_call_disposition_tx', 'RPC failed:', rpcError);
        if (rpcError.message?.includes('log_call_disposition_tx')) {
          throw new Error(
            'Database schema update required: please run migration 20261201000004_multi_disposition_call_tracking_email_events.sql in Supabase SQL Editor.'
          );
        }
        throw new Error(rpcError.message || 'Failed to save call disposition transaction.');
      }

      if (rpcData?.summary_email_event_id && !isCallBackLaterSelected) {
        await triggerImmediateSummaryEmail(rpcData.summary_email_event_id);
      }

      return rpcData;
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['calls'] }),
        qc.invalidateQueries({ queryKey: ['calls', customer.id] }),
        qc.invalidateQueries({ queryKey: ['dashboard-calls'] }),
        qc.invalidateQueries({ queryKey: ['customers'] }),
        qc.invalidateQueries({ queryKey: ['customer', customer.id] }),
        qc.invalidateQueries({ queryKey: ['customer-dispositions'] }),
        qc.invalidateQueries({ queryKey: ['updates', customer.id] }),
        qc.invalidateQueries({ queryKey: ['follow-ups'] }),
        qc.invalidateQueries({ queryKey: ['callback-reminders'] }),
        qc.invalidateQueries({ queryKey: ['callback-email-logs'] }),
        qc.invalidateQueries({ queryKey: ['email-events'] }),
        qc.invalidateQueries({ queryKey: ['dashboard-metrics'] }),
      ]);

      showToast(
        'success',
        'Call Logged & Saved',
        `${selectedDispositions.join(' + ')} · ${formatDurationClock(effectiveTracking.connectedDurationSeconds)}`
      );

      setSelectedDispositions([]);
      setNotes('');
      setCallbackDate('');
      setCallbackTime('');
      setSubmitError(null);
      onComplete();
    },
    onError: (err: any) => {
      const msg = err?.message || 'Failed to save call disposition.';
      setSubmitError(msg);
      showToast('error', 'Save Failed', msg);
    },
  });

  if (!visible) return null;

  const callTimestampRef = effectiveTracking.endedAt || effectiveTracking.initiatedAt || openedAtIso;

  return (
    <View
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(0,0,0,0.85)',
        justifyContent: 'center',
        alignItems: 'center',
        zIndex: 9999,
        padding: 16,
      }}
    >
      <View
        style={{
          backgroundColor: '#0f172a',
          borderRadius: 20,
          borderWidth: 1,
          borderColor: '#334155',
          width: '100%',
          maxWidth: 560,
          maxHeight: '95%',
          shadowColor: '#000',
          shadowOffset: { width: 0, height: 20 },
          shadowOpacity: 0.5,
          shadowRadius: 30,
          overflow: 'hidden',
        }}
      >
        {/* A. Header */}
        <View
          style={{
            backgroundColor: 'rgba(13, 148, 136, 0.15)',
            borderBottomWidth: 1,
            borderBottomColor: '#1e293b',
            padding: 18,
            gap: 6,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
              <PhoneCall size={20} color="#0d9488" />
              <Text style={{ fontSize: 18, fontWeight: '800', color: '#f8fafc' }}>
                {isManualLog ? 'Update Call Log' : 'Log Call Disposition'}
              </Text>
            </View>
            {isManualLog && onCancel && (
              <Pressable
                onPress={onCancel}
                style={{ padding: 6, borderRadius: 6, backgroundColor: '#1e293b' }}
                accessibilityLabel="Close Update Call Log"
              >
                <X size={16} color="#94a3b8" />
              </Pressable>
            )}
          </View>
          <Text style={{ fontSize: 13, color: '#94a3b8' }}>
            {customer.name} · {customer.contact_no || customer.primary_phone}
          </Text>
          <View
            style={{
              backgroundColor: isManualLog ? 'rgba(56, 189, 248, 0.12)' : 'rgba(239, 68, 68, 0.1)',
              borderRadius: 6,
              paddingHorizontal: 10,
              paddingVertical: 5,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              marginTop: 4,
            }}
          >
            <AlertCircle size={12} color={isManualLog ? '#38bdf8' : '#f87171'} />
            <Text style={{ fontSize: 12, color: isManualLog ? '#7dd3fc' : '#f87171', fontWeight: '600', flex: 1 }}>
              {isManualLog
                ? 'Forgot to log after calling? Enter call time, select outcome(s) & save to call history'
                : 'Mandatory — select one or more call outcomes before continuing'}
            </Text>
          </View>
        </View>

        <ScrollView ref={scrollViewRef} contentContainerStyle={{ padding: 18, gap: 18 }}>
          {/* B. Call Details (Editable when Manual Log, strictly Auto-Captured Post-Call) */}
          <View
            style={{
              backgroundColor: '#111c2e',
              borderWidth: 1,
              borderColor: '#1e293b',
              borderRadius: 12,
              padding: 12,
              gap: 10,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Clock size={14} color="#38bdf8" />
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#cbd5e1', textTransform: 'uppercase' }}>
                  {isManualLog ? 'Call Details (Retroactive Entry)' : 'Automatic Call Tracking'}
                </Text>
              </View>
              <Text style={{ fontSize: 11, color: '#2dd4bf', fontWeight: '600' }}>
                {isManualLog ? 'Manual Log' : 'Auto-Captured'}
              </Text>
            </View>

            {isManualLog ? (
              <View style={{ flexDirection: isDesktopLayout ? 'row' : 'column', gap: 10 }}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={{ fontSize: 10, color: '#64748b', textTransform: 'uppercase' }}>Call Date</Text>
                  <DatePickerField
                    compact
                    value={manualCallDate}
                    maxDate={getTodayLocalYmd()}
                    onChange={setManualCallDate}
                    placeholder="Select Call Date"
                    accessibilityLabel="Call Date"
                  />
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={{ fontSize: 10, color: '#64748b', textTransform: 'uppercase' }}>Call Time</Text>
                  <TimePickerField
                    compact
                    showFuturePresets={false}
                    value={manualCallTime}
                    onChange={setManualCallTime}
                    placeholder="Select Call Time"
                    accessibilityLabel="Call Time"
                  />
                </View>
                <View style={{ flex: 0.8, gap: 4 }}>
                  <Text style={{ fontSize: 10, color: '#64748b', textTransform: 'uppercase' }}>Duration (mins)</Text>
                  <TextInput
                    value={manualDurationMins}
                    onChangeText={(v) => setManualDurationMins(v.replace(/[^0-9.]/g, ''))}
                    keyboardType="numeric"
                    placeholder="0"
                    placeholderTextColor="#475569"
                    style={{
                      backgroundColor: '#090d16',
                      color: '#f8fafc',
                      borderWidth: 1,
                      borderColor: '#334155',
                      borderRadius: 8,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      minHeight: 38,
                      fontSize: 13,
                    }}
                  />
                </View>
              </View>
            ) : (
              <>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                  <View style={{ flex: 1, minWidth: 115, backgroundColor: '#090d16', padding: 8, borderRadius: 8, borderWidth: 1, borderColor: '#1e293b' }}>
                    <Text style={{ fontSize: 10, color: '#64748b', textTransform: 'uppercase' }}>Call Date</Text>
                    <Text style={{ fontSize: 13, color: '#f8fafc', fontWeight: '700', marginTop: 2 }}>
                      {formatLocalDate(callTimestampRef)}
                    </Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 115, backgroundColor: '#090d16', padding: 8, borderRadius: 8, borderWidth: 1, borderColor: '#1e293b' }}>
                    <Text style={{ fontSize: 10, color: '#64748b', textTransform: 'uppercase' }}>Call Time</Text>
                    <Text style={{ fontSize: 13, color: '#f8fafc', fontWeight: '700', marginTop: 2 }}>
                      {formatLocalTime(callTimestampRef)}
                    </Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 130, backgroundColor: '#090d16', padding: 8, borderRadius: 8, borderWidth: 1, borderColor: '#1e293b' }}>
                    <Text style={{ fontSize: 10, color: '#64748b', textTransform: 'uppercase' }}>Connected Duration</Text>
                    <Text style={{ fontSize: 13, color: '#10b981', fontWeight: '700', fontFamily: 'monospace', marginTop: 2 }}>
                      {formatDurationClock(effectiveTracking.connectedDurationSeconds)}
                    </Text>
                  </View>
                  {typeof effectiveTracking.totalDurationSeconds === 'number' && (
                    <View style={{ flex: 1, minWidth: 120, backgroundColor: '#090d16', padding: 8, borderRadius: 8, borderWidth: 1, borderColor: '#1e293b' }}>
                      <Text style={{ fontSize: 10, color: '#64748b', textTransform: 'uppercase' }}>Total Session</Text>
                      <Text style={{ fontSize: 13, color: '#94a3b8', fontWeight: '700', fontFamily: 'monospace', marginTop: 2 }}>
                        {formatDurationClock(effectiveTracking.totalDurationSeconds)}
                      </Text>
                    </View>
                  )}
                </View>

                <Text style={{ fontSize: 11, color: '#94a3b8', lineHeight: 15 }}>
                  Source: {getTrackingSourceLabel(effectiveTracking.trackingSource)}
                </Text>
              </>
            )}
          </View>

          {/* C. Multiple Disposition Selection */}
          <View style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: '#94a3b8' }}>
                Call Dispositions * (Multi-select allowed)
              </Text>
              <Text style={{ fontSize: 11, color: selectedDispositions.length > 0 ? '#2dd4bf' : '#64748b', fontWeight: '700' }}>
                {selectedDispositions.length} selected
              </Text>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {DISPOSITIONS.map((d) => {
                const isSelected = selectedDispositions.includes(d.value);
                return (
                  <Pressable
                    key={d.value}
                    onPress={() => toggleDisposition(d.value)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      paddingVertical: 8,
                      paddingHorizontal: 12,
                      borderRadius: 8,
                      backgroundColor: isSelected ? `${d.color}28` : '#1e293b',
                      borderWidth: 1.5,
                      borderColor: isSelected ? d.color : '#334155',
                    }}
                  >
                    <View
                      style={{
                        width: 15,
                        height: 15,
                        borderRadius: 4,
                        borderWidth: 1.5,
                        borderColor: isSelected ? d.color : '#475569',
                        backgroundColor: isSelected ? d.color : 'transparent',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {isSelected && <Check size={10} color="#0f172a" strokeWidth={3} />}
                    </View>
                    <Text
                      style={{
                        fontSize: 13,
                        fontWeight: isSelected ? '700' : '600',
                        color: isSelected ? d.color : '#94a3b8',
                      }}
                    >
                      {d.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {!isCallBackLaterSelected && (
              <Text style={{ fontSize: 11, color: '#64748b' }}>
                Tip: Select <Text style={{ color: '#fbbf24', fontWeight: '700' }}>Call Back Later</Text> to reveal Callback Date &amp; Callback Time pickers and schedule a 10-minute email reminder.
              </Text>
            )}
          </View>

          {/* D. Call Notes */}
          <View style={{ gap: 8 }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: '#94a3b8' }}>
              Call Notes
            </Text>
            <View
              style={{
                backgroundColor: '#1e293b',
                borderRadius: 8,
                borderWidth: 1,
                borderColor: '#334155',
                padding: 12,
              }}
            >
              <TextInput
                value={notes}
                onChangeText={setNotes}
                placeholder="Enter exact notes (e.g. Customer asked about pricing / wants demo at 5 PM)..."
                placeholderTextColor="#475569"
                multiline
                numberOfLines={4}
                style={{ color: '#f8fafc', fontSize: 13, lineHeight: 20, minHeight: 80 }}
              />
            </View>
          </View>

          {/* E. Dedicated Callback Scheduling Section (Below Call Notes, Above Email Notifications) */}
          {isCallBackLaterSelected && (
            <View
              style={{
                gap: 12,
                backgroundColor: 'rgba(245, 158, 11, 0.08)',
                borderWidth: 1.5,
                borderColor: 'rgba(245, 158, 11, 0.45)',
                borderRadius: 12,
                padding: 14,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Calendar size={15} color="#f59e0b" />
                  <Text style={{ fontSize: 14, fontWeight: '800', color: '#fbbf24' }}>
                    📅 Schedule Callback / Follow-up
                  </Text>
                </View>
                <View
                  style={{
                    backgroundColor: 'rgba(245, 158, 11, 0.2)',
                    borderWidth: 1,
                    borderColor: 'rgba(245, 158, 11, 0.45)',
                    borderRadius: 999,
                    paddingHorizontal: 8,
                    paddingVertical: 2,
                  }}
                >
                  <Text style={{ fontSize: 10, fontWeight: '800', color: '#fbbf24', textTransform: 'uppercase' }}>
                    Required
                  </Text>
                </View>
              </View>

              <View style={{ flexDirection: isDesktopLayout ? 'row' : 'column', gap: 12 }}>
                {/* Callback Date (Calendar Modal on Mobile & Desktop) */}
                <View style={{ flex: 1, gap: 6 }}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: '#e2e8f0' }}>
                    Callback Date <Text style={{ color: '#f87171' }}>*</Text>
                  </Text>
                  <DatePickerField
                    value={callbackDate}
                    minDate={getTodayLocalYmd()}
                    hasError={Boolean(callbackValidation.dateError)}
                    placeholder="Tap to choose date from calendar"
                    accessibilityLabel="Callback Date"
                    onChange={(ymd) => {
                      setSubmitError(null);
                      setCallbackDate(ymd);
                    }}
                  />
                  {callbackValidation.dateError && (
                    <Text style={{ fontSize: 12, color: '#f87171', fontWeight: '600' }}>
                      {callbackValidation.dateError}
                    </Text>
                  )}
                </View>

                {/* Callback Time (Visual Time Picker on Mobile & Desktop) */}
                <View style={{ flex: 1, gap: 6 }}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: '#e2e8f0' }}>
                    Callback Time <Text style={{ color: '#f87171' }}>*</Text>
                  </Text>
                  <TimePickerField
                    value={callbackTime}
                    hasError={Boolean(callbackValidation.timeError)}
                    showFuturePresets={true}
                    placeholder="Tap to choose time"
                    accessibilityLabel="Callback Time"
                    onChange={(hm) => {
                      setSubmitError(null);
                      if (!callbackDate) {
                        setCallbackDate(getTodayLocalYmd());
                      }
                      setCallbackTime(hm);
                    }}
                    onQuickPreset={(ymd, hm) => {
                      setSubmitError(null);
                      setCallbackDate(ymd);
                      setCallbackTime(hm);
                    }}
                  />
                  {callbackValidation.timeError && (
                    <Text style={{ fontSize: 12, color: '#f87171', fontWeight: '600' }}>
                      {callbackValidation.timeError}
                    </Text>
                  )}
                </View>
              </View>

              {reminderPreview ? (
                <View
                  style={{
                    backgroundColor: '#090d16',
                    borderWidth: 1,
                    borderColor: 'rgba(16, 185, 129, 0.35)',
                    borderRadius: 8,
                    padding: 10,
                    gap: 3,
                  }}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#34d399' }}>
                    Automatic Reminder Calculated (-10 minutes)
                  </Text>
                  <Text style={{ fontSize: 12, color: '#e2e8f0' }}>
                    Callback: <Text style={{ fontWeight: '700' }}>{reminderPreview.callbackDateFormatted} · {reminderPreview.callbackTimeFormatted}</Text>
                  </Text>
                  <Text style={{ fontSize: 12, color: '#fbbf24' }}>
                    Reminder Date: <Text style={{ fontWeight: '700' }}>{reminderPreview.reminderDateFormatted}</Text> · Reminder Time: <Text style={{ fontWeight: '700' }}>{reminderPreview.reminderTimeFormatted}</Text>
                  </Text>
                </View>
              ) : (
                <Text style={{ fontSize: 11, color: '#94a3b8' }}>
                  Select the exact future Callback Date &amp; Callback Time requested by the customer (local timezone).
                </Text>
              )}
            </View>
          )}

          {/* F. Email Notification Notice */}
          <View
            style={{
              backgroundColor: 'rgba(56, 189, 248, 0.08)',
              borderWidth: 1,
              borderColor: 'rgba(56, 189, 248, 0.25)',
              borderRadius: 10,
              padding: 12,
              gap: 4,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Mail size={13} color="#38bdf8" />
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#38bdf8' }}>
                Automatic Email Notifications
              </Text>
            </View>
            {isCallBackLaterSelected ? (
              <Text style={{ fontSize: 11, color: '#fbbf24', lineHeight: 16 }}>
                {reminderPreview
                  ? `• Callback Reminder Email will be sent automatically at ${reminderPreview.reminderLocal} (10 min before ${reminderPreview.callbackLocal}) from resoniratech@gmail.com to tulasitakur05@gmail.com (CC: resoniratech@gmail.com). No immediate email will be sent on save.`
                  : '• Callback Reminder Email will be sent automatically 10 minutes before your scheduled Callback Time from resoniratech@gmail.com to tulasitakur05@gmail.com (CC: resoniratech@gmail.com). No immediate email will be sent on save.'}
              </Text>
            ) : (
              <Text style={{ fontSize: 11, color: '#cbd5e1', lineHeight: 16 }}>
                • Call Summary Email will be sent on save from resoniratech@gmail.com to tulasitakur05@gmail.com (CC: resoniratech@gmail.com).
              </Text>
            )}
          </View>

          {/* Error */}
          {submitError && (
            <View
              style={{
                backgroundColor: 'rgba(239,68,68,0.1)',
                borderRadius: 8,
                padding: 12,
                borderWidth: 1,
                borderColor: 'rgba(239,68,68,0.2)',
              }}
            >
              <Text style={{ color: '#f87171', fontSize: 13 }}>{submitError}</Text>
            </View>
          )}

          {/* G. Submit */}
          <Button
            title="Log Call & Continue"
            onPress={() => {
              setSubmitError(null);
              saveCall.mutate();
            }}
            loading={saveCall.isPending}
            disabled={
              selectedDispositions.length === 0 ||
              (isCallBackLaterSelected && !callbackValidation.callbackIso)
            }
            size="lg"
          />
        </ScrollView>
      </View>
    </View>
  );
};
