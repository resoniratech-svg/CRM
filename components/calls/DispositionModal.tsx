// ==============================================================================
// Resonira CRM: Mandatory Disposition Modal (Desktop & Mobile)
// Maps:
//   Interested      -> status 'Interested' (+ next_follow_up_at if picked)
//   Call Back Later -> status 'Follow-up'  (next_follow_up_at required)
//   Converted       -> status 'Converted'
//   Not Interested  -> status 'Lost'
// Always records last_disposition + last_called_at and checks BOTH DB writes.
// ==============================================================================

import React, { useState, useEffect } from 'react';
import { View, Text, Pressable, TextInput, ScrollView } from 'react-native';
import { PhoneCall, Calendar, Clock, AlertCircle } from 'lucide-react-native';
import { Customer, CallDisposition, CustomerStatus } from '@/lib/supabase/types';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase, supabaseRest, isConfigured } from '@/lib/supabase/client';
import { useToast } from '@/components/ui/Toast';
import { debugCallingLog, debugCallingWarn, debugCallingError } from '@/lib/calling/telephony';

const DISPOSITIONS: { value: CallDisposition; label: string; color: string }[] = [
  { value: 'Connected', label: '✅ Connected', color: '#10b981' },
  { value: 'Interested', label: '⭐ Interested', color: '#14b8a6' },
  { value: 'Converted', label: '🏆 Converted', color: '#3b82f6' },
  { value: 'Call Back Later', label: '🔄 Call Back Later', color: '#f59e0b' },
  { value: 'Not Reachable', label: '📵 Not Reachable', color: '#ef4444' },
  { value: 'Busy', label: '🔴 Busy', color: '#f97316' },
  { value: 'No Answer', label: '🔇 No Answer', color: '#94a3b8' },
  { value: 'Not Interested', label: '❌ Not Interested', color: '#ef4444' },
  { value: 'Wrong Number', label: '🚫 Wrong Number', color: '#8b5cf6' },
];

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

interface DispositionModalProps {
  visible: boolean;
  customer: Customer;
  agentId: string;
  durationSeconds: number;
  onComplete: () => void;
}

export const DispositionModal: React.FC<DispositionModalProps> = ({
  visible,
  customer,
  agentId,
  durationSeconds,
  onComplete,
}) => {
  const qc = useQueryClient();
  const { showToast } = useToast();
  const [disposition, setDisposition] = useState<CallDisposition | null>(null);
  const [notes, setNotes] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [followUpTime, setFollowUpTime] = useState('');
  const [duration, setDuration] = useState(durationSeconds);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setDuration(durationSeconds);
      setSubmitError(null);
    }
  }, [durationSeconds, visible]);

  const formatDuration = (secs: number) => {
    const m = Math.floor(secs / 60).toString().padStart(2, '0');
    const s = (secs % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const saveCall = useMutation({
    mutationFn: async () => {
      if (!disposition) {
        throw new Error('Please select a call disposition.');
      }

      const trimmedDate = followUpDate.trim();
      if (disposition === 'Call Back Later' && !trimmedDate) {
        throw new Error('Follow-up date (YYYY-MM-DD) is required for "Call Back Later".');
      }

      let followUpAt: string | null = null;
      if (trimmedDate) {
        const parsed = new Date(`${trimmedDate}T${followUpTime.trim() || '09:00'}:00`);
        if (Number.isNaN(parsed.getTime())) {
          throw new Error('Invalid follow-up date format. Use YYYY-MM-DD (e.g. 2026-12-05).');
        }
        followUpAt = parsed.toISOString();
      }

      const nowIso = new Date().toISOString();
      const callPayload = {
        customer_id: customer.id,
        agent_id: agentId,
        disposition,
        notes: notes.trim() || null,
        duration_seconds: duration,
        follow_up_at: followUpAt,
      };

      const mappedStatus = mapDispositionToCustomerStatus(disposition, Boolean(followUpAt));
      const customerPatch: Record<string, any> = {
        last_disposition: disposition,
        last_called_at: nowIso,
        updated_at: nowIso,
      };
      if (mappedStatus) {
        customerPatch.status = mappedStatus;
      }
      if (followUpAt) {
        customerPatch.next_follow_up_at = followUpAt;
      }

      if (isConfigured) {
        // 1. Insert call record (check error; fallback to supabaseRest if RLS blocks anon/client)
        debugCallingLog('DispositionModal.callsInsert', 'Payload:', callPayload);
        let callPath = 'supabase';
        let insertRes = await supabase.from('calls').insert(callPayload).select().single();

        if (insertRes.error) {
          debugCallingWarn(
            'DispositionModal.callsInsert',
            'Primary client failed, falling back to supabaseRest:',
            insertRes.error.message
          );
          callPath = 'supabaseRest';
          const restInsert = await supabaseRest('calls', { method: 'POST', body: callPayload });
          if (restInsert.error || !restInsert.data) {
            const errMsg = restInsert.error?.message || insertRes.error.message || 'Failed to insert call record';
            debugCallingError('DispositionModal.callsInsert', 'Both primary and supabaseRest failed:', errMsg);
            throw new Error(errMsg);
          }
          insertRes = {
            data: Array.isArray(restInsert.data) ? restInsert.data[0] : restInsert.data,
            error: null,
          } as any;
        }
        debugCallingLog('DispositionModal.callsInsert', `Saved via path=${callPath}`, insertRes.data);

        // 2. Update customer record (check error explicitly; never succeed silently on failure)
        debugCallingLog('DispositionModal.customersUpdate', 'Payload:', {
          customerId: customer.id,
          patch: customerPatch,
        });

        let customerPath = 'supabase';
        let updRes = await supabase
          .from('customers')
          .update(customerPatch)
          .eq('id', customer.id)
          .select()
          .single();

        // Retry without newly added migration columns ONLY if schema hasn't been migrated yet
        if (updRes.error?.message?.includes('Could not find the')) {
          debugCallingWarn(
            'DispositionModal.customersUpdate',
            'New tracking columns missing pre-migration; retrying status/updated_at only:',
            updRes.error.message
          );
          const legacyPatch: Record<string, any> = { updated_at: nowIso };
          if (mappedStatus) legacyPatch.status = mappedStatus;
          updRes = await supabase
            .from('customers')
            .update(legacyPatch)
            .eq('id', customer.id)
            .select()
            .single();
        }

        if (updRes.error || !updRes.data) {
          debugCallingWarn(
            'DispositionModal.customersUpdate',
            'Primary client update failed, falling back to supabaseRest:',
            updRes.error?.message || 'No rows updated'
          );
          customerPath = 'supabaseRest';
          const restUpd = await supabaseRest(`customers?id=eq.${customer.id}`, {
            method: 'PATCH',
            body: customerPatch,
          });
          if (restUpd.error || !restUpd.data || (Array.isArray(restUpd.data) && restUpd.data.length === 0)) {
            const errMsg =
              restUpd.error?.message ||
              updRes.error?.message ||
              'Customer status update was rejected (check RLS policy)';
            debugCallingError('DispositionModal.customersUpdate', 'Both primary and supabaseRest failed:', {
              customerPatch,
              errMsg,
            });
            throw new Error(errMsg);
          }
          updRes = {
            data: Array.isArray(restUpd.data) ? restUpd.data[0] : restUpd.data,
            error: null,
          } as any;
        }

        debugCallingLog('DispositionModal.customersUpdate', `Response via path=${customerPath}:`, updRes.data);
      }

      return { callPayload, customerPatch };
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['calls'] }),
        qc.invalidateQueries({ queryKey: ['calls', customer.id] }),
        qc.invalidateQueries({ queryKey: ['dashboard-calls'] }),
        qc.invalidateQueries({ queryKey: ['customers'] }),
        qc.invalidateQueries({ queryKey: ['customer', customer.id] }),
        qc.invalidateQueries({ queryKey: ['updates', customer.id] }),
        qc.invalidateQueries({ queryKey: ['follow-ups'] }),
        qc.invalidateQueries({ queryKey: ['dashboard-metrics'] }),
      ]);

      showToast(
        'success',
        'Call & Status Saved! 📞',
        `${disposition} · ${formatDuration(duration)}`
      );

      setDisposition(null);
      setNotes('');
      setFollowUpDate('');
      setFollowUpTime('');
      setSubmitError(null);
      onComplete();
    },
    onError: (err: any) => {
      const msg = err?.message || 'Failed to save call disposition or customer status.';
      setSubmitError(msg);
      showToast('error', 'Save Failed', msg);
    },
  });

  if (!visible) return null;

  const isDateRequired = disposition === 'Call Back Later';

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
          maxWidth: 520,
          maxHeight: '95%',
          shadowColor: '#000',
          shadowOffset: { width: 0, height: 20 },
          shadowOpacity: 0.5,
          shadowRadius: 30,
          overflow: 'hidden',
        }}
      >
        {/* Header — Non-dismissable notice */}
        <View
          style={{
            backgroundColor: 'rgba(13, 148, 136, 0.15)',
            borderBottomWidth: 1,
            borderBottomColor: '#1e293b',
            padding: 20,
            gap: 6,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <PhoneCall size={20} color="#0d9488" />
            <Text style={{ fontSize: 18, fontWeight: '800', color: '#f8fafc' }}>
              Log Call Disposition
            </Text>
          </View>
          <Text style={{ fontSize: 13, color: '#94a3b8' }}>
            {customer.name} · {customer.contact_no || customer.primary_phone}
          </Text>
          <View
            style={{
              backgroundColor: 'rgba(239, 68, 68, 0.1)',
              borderRadius: 6,
              paddingHorizontal: 10,
              paddingVertical: 5,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              marginTop: 4,
            }}
          >
            <AlertCircle size={12} color="#f87171" />
            <Text style={{ fontSize: 12, color: '#f87171', fontWeight: '600' }}>
              Mandatory — this modal cannot be skipped
            </Text>
          </View>
        </View>

        <ScrollView contentContainerStyle={{ padding: 20, gap: 20 }}>
          {/* Call Duration */}
          <View style={{ gap: 8 }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: '#94a3b8' }}>
              Call Duration (seconds)
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Clock size={14} color="#64748b" />
              <TextInput
                value={String(duration)}
                onChangeText={(v) => setDuration(parseInt(v, 10) || 0)}
                keyboardType="number-pad"
                style={{
                  flex: 1,
                  backgroundColor: '#1e293b',
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: '#334155',
                  color: '#f8fafc',
                  fontSize: 15,
                  fontWeight: '700',
                  padding: 10,
                  fontFamily: 'monospace',
                }}
              />
              <Text style={{ fontSize: 14, color: '#94a3b8' }}>{formatDuration(duration)}</Text>
            </View>
          </View>

          {/* Disposition Selection */}
          <View style={{ gap: 10 }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: '#94a3b8' }}>
              Disposition *
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {DISPOSITIONS.map((d) => (
                <Pressable
                  key={d.value}
                  onPress={() => {
                    setDisposition(d.value);
                    setSubmitError(null);
                  }}
                  style={{
                    paddingVertical: 8,
                    paddingHorizontal: 14,
                    borderRadius: 8,
                    backgroundColor: disposition === d.value ? `${d.color}25` : '#1e293b',
                    borderWidth: 1.5,
                    borderColor: disposition === d.value ? d.color : '#334155',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 13,
                      fontWeight: '600',
                      color: disposition === d.value ? d.color : '#64748b',
                    }}
                  >
                    {d.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>

          {/* Notes */}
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
                placeholder="What was discussed? Customer requirements, deal size, software needs, objections..."
                placeholderTextColor="#475569"
                multiline
                numberOfLines={4}
                style={{ color: '#f8fafc', fontSize: 13, lineHeight: 20, minHeight: 80 }}
              />
            </View>
          </View>

          {/* Follow-up Scheduling */}
          <View style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Calendar size={14} color={isDateRequired ? '#f59e0b' : '#94a3b8'} />
              <Text style={{ fontSize: 13, fontWeight: '600', color: isDateRequired ? '#fbbf24' : '#94a3b8' }}>
                {isDateRequired
                  ? 'Schedule Follow-up * (Required for Call Back Later)'
                  : 'Schedule Follow-up (optional — keeps Interested in Follow-ups too)'}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Input
                placeholder="Date (YYYY-MM-DD)"
                value={followUpDate}
                onChangeText={setFollowUpDate}
                containerStyle={{ flex: 1 }}
              />
              <Input
                placeholder="Time (HH:MM)"
                value={followUpTime}
                onChangeText={setFollowUpTime}
                containerStyle={{ flex: 1 }}
              />
            </View>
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

          {/* Submit */}
          <Button
            title="Log Call & Continue"
            onPress={() => {
              setSubmitError(null);
              saveCall.mutate();
            }}
            loading={saveCall.isPending}
            disabled={!disposition}
            size="lg"
          />
        </ScrollView>
      </View>
    </View>
  );
};
