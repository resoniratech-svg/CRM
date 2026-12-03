// ==============================================================================
// Resonira CRM: Follow-ups Queue Screen
// Today's and Overdue follow-ups with 1-click desktop call trigger
// ==============================================================================

import React, { useState, useMemo } from 'react';
import { View, Text, ScrollView, Pressable, useWindowDimensions } from 'react-native';
import { CalendarClock, CheckCircle2, Clock, User, Mail, ClipboardCheck } from 'lucide-react-native';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { useCustomers, isFollowUpCustomer } from '@/features/customers/useCustomers';
import { useActiveDialerDevice } from '@/features/calling/useDevicePresence';
import { isDeviceOnline } from '@/lib/calling/telephony';
import { supabase, isConfigured } from '@/lib/supabase/client';
import { Customer, CallbackReminder, CallbackEmailLog, CallbackEmailStatus } from '@/lib/supabase/types';
import { Card } from '@/components/ui/Card';
import { Badge, BadgeVariant, getStatusBadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DatePickerField, TimePickerField } from '@/components/ui/DateTimePickerFields';
import { useToast } from '@/components/ui/Toast';
import { parseCallbackDateTime } from '@/components/calls/DispositionModal';

interface Props {
  onCallRequest?: (customer: Customer) => void;
  onManualCallLog?: (customer: Customer) => void;
  onSelectCustomer?: (customer: Customer) => void;
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function getEmailStatusBadge(status?: CallbackEmailStatus | 'skipped'): { label: string; variant: BadgeVariant } {
  switch (status) {
    case 'sent':
      return { label: 'Email Sent', variant: 'success' };
    case 'processing':
      return { label: 'Sending…', variant: 'info' };
    case 'retry':
      return { label: 'Retrying', variant: 'warning' };
    case 'failed':
      return { label: 'Email Failed', variant: 'danger' };
    case 'cancelled':
      return { label: 'Cancelled', variant: 'neutral' };
    case 'skipped':
      return { label: 'Skipped', variant: 'neutral' };
    case 'pending':
    default:
      return { label: 'Scheduled (-10m)', variant: 'warning' };
  }
}

export default function FollowUpsScreen({ onCallRequest, onManualCallLog, onSelectCustomer }: Props) {
  const { width } = useWindowDimensions();
  const isCompact = width < 640;
  const { profile, isAdmin } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const { data: customers = [] } = useCustomers({}, profile?.id || '', isAdmin);
  const { data: activeDevice } = useActiveDialerDevice(profile?.id || null);
  const dialerOnline = isDeviceOnline(activeDevice);
  const [filterTab, setFilterTab] = useState<'all' | 'overdue' | 'today' | 'upcoming'>('all');
  const [showEmailLogs, setShowEmailLogs] = useState(true);
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleTime, setRescheduleTime] = useState('');

  const { data: reminders = [] } = useQuery({
    queryKey: ['callback-reminders'],
    refetchInterval: 30000,
    queryFn: async () => {
      if (!isConfigured) return [] as CallbackReminder[];
      const { data, error } = await supabase
        .from('callback_reminders')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200);
      if (error) return [] as CallbackReminder[];
      return (data ?? []) as CallbackReminder[];
    },
  });

  const { data: emailLogs = [] } = useQuery({
    queryKey: ['callback-email-logs'],
    refetchInterval: 30000,
    queryFn: async () => {
      if (!isConfigured) return [] as CallbackEmailLog[];
      const { data, error } = await supabase
        .from('callback_email_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) return [] as CallbackEmailLog[];
      return (data ?? []) as CallbackEmailLog[];
    },
  });

  const updateReminderMutation = useMutation({
    mutationFn: async ({
      id,
      action,
      newCallbackAt,
    }: {
      id: string;
      action: 'cancel' | 'complete' | 'reschedule';
      newCallbackAt?: string;
    }) => {
      const { data, error } = await supabase.rpc('manage_callback_reminder_tx', {
        p_reminder_id: id,
        p_action: action,
        p_new_callback_at: newCallbackAt || null,
      });
      if (!error) return { action };

      if (action !== 'reschedule' && error.message?.includes('manage_callback_reminder_tx')) {
        const payload =
          action === 'cancel'
            ? { status: 'cancelled', email_status: 'cancelled' }
            : { status: 'completed' };
        const fb = await supabase.from('callback_reminders').update(payload).eq('id', id);
        if (fb.error) throw fb.error;
        return { action };
      }
      throw error;
    },
    onSuccess: ({ action }) => {
      qc.invalidateQueries({ queryKey: ['callback-reminders'] });
      qc.invalidateQueries({ queryKey: ['callback-email-logs'] });
      qc.invalidateQueries({ queryKey: ['email-events'] });
      qc.invalidateQueries({ queryKey: ['customers'] });
      setRescheduleId(null);
      setRescheduleDate('');
      setRescheduleTime('');
      showToast(
        'success',
        action === 'cancel'
          ? 'Reminder Cancelled'
          : action === 'reschedule'
          ? 'Callback Rescheduled'
          : 'Callback Marked Completed',
        action === 'cancel'
          ? 'Original email reminder was cancelled.'
          : action === 'reschedule'
          ? 'Original reminder cancelled and new 10-minute alert scheduled.'
          : 'Callback marked completed.'
      );
    },
    onError: (err: any) => {
      showToast('error', 'Update Failed', err?.message || 'Could not update reminder.');
    },
  });

  const latestReminderByCustomer = useMemo(() => {
    const map = new Map<string, CallbackReminder>();
    for (const r of reminders) {
      const existing = map.get(r.customer_id);
      if (!existing) {
        map.set(r.customer_id, r);
      } else if (existing.status !== 'scheduled' && r.status === 'scheduled') {
        map.set(r.customer_id, r);
      }
    }
    return map;
  }, [reminders]);

  const latestLogByReminder = useMemo(() => {
    const map = new Map<string, CallbackEmailLog>();
    for (const log of emailLogs) {
      if (!map.has(log.reminder_id)) {
        map.set(log.reminder_id, log);
      }
    }
    return map;
  }, [emailLogs]);

  // Filter customers who are in Follow-up status or have follow-ups (shared logic with Dashboard)
  const allFollowUps = useMemo(() => {
    return customers.filter(isFollowUpCustomer);
  }, [customers]);

  const todayFollowUps = useMemo(() => {
    const todayStr = new Date().toDateString();
    return allFollowUps.filter((c) => {
      if (c.next_follow_up_at && new Date(c.next_follow_up_at).toDateString() === todayStr) {
        return true;
      }
      const r = (c.remarks || '').toLowerCase();
      const l = (c.lead || '').toLowerCase();
      return r.includes('today') || l.includes('today') || r.includes('hour') || l.includes('hour');
    });
  }, [allFollowUps]);

  const priorityFollowUps = useMemo(() => {
    return allFollowUps.filter((c) => {
      const r = (c.remarks || '').toLowerCase();
      const l = (c.lead || '').toLowerCase();
      return l === 'hot' || l.includes('hot') || l.includes('urgent') || r.includes('urgent');
    });
  }, [allFollowUps]);

  const filteredCustomers = useMemo(() => {
    if (filterTab === 'today') return todayFollowUps;
    if (filterTab === 'overdue') return priorityFollowUps;
    return allFollowUps;
  }, [filterTab, allFollowUps, todayFollowUps, priorityFollowUps]);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: '#090d16' }} contentContainerStyle={{ padding: 24, gap: 20 }}>
      {/* Header */}
      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <CalendarClock size={24} color="#f59e0b" />
          <Text style={{ fontSize: 22, fontWeight: '800', color: '#f8fafc' }}>
            Follow-ups Queue
          </Text>
        </View>
        <Text style={{ fontSize: 14, color: '#94a3b8' }}>
          Schedule and execute customer callback tasks. Click "Call Now" to trigger remote dialing on your paired phone.
        </Text>
      </View>

      {/* Filter Tabs */}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {[
          { id: 'all', label: `All Active (${allFollowUps.length})` },
          { id: 'today', label: `Today's Queue (${todayFollowUps.length})` },
          { id: 'overdue', label: `Priority Alert (${priorityFollowUps.length})` },
          { id: 'upcoming', label: 'Upcoming' },
        ].map((tab) => (
          <Pressable
            key={tab.id}
            onPress={() => setFilterTab(tab.id as any)}
            style={{
              paddingVertical: 6,
              paddingHorizontal: 14,
              borderRadius: 999,
              backgroundColor: filterTab === tab.id ? '#f59e0b' : '#1e293b',
              borderWidth: 1,
              borderColor: filterTab === tab.id ? '#f59e0b' : '#334155',
            }}
          >
            <Text
              style={{
                fontSize: 12,
                fontWeight: '600',
                color: filterTab === tab.id ? '#0f172a' : '#94a3b8',
              }}
            >
              {tab.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {/* Leads List */}
      <View style={{ gap: 12 }}>
        {filteredCustomers.length === 0 ? (
          <Card style={{ alignItems: 'center', paddingVertical: 40, gap: 10 }}>
            <CheckCircle2 size={40} color="#10b981" />
            <Text style={{ fontSize: 16, fontWeight: '700', color: '#f8fafc' }}>
              All Caught Up!
            </Text>
            <Text style={{ fontSize: 13, color: '#64748b', textAlign: 'center' }}>
              No pending callbacks in this queue right now.
            </Text>
          </Card>
        ) : (
          filteredCustomers.map((customer, index) => {
            const isUrgent =
              customer.tags?.includes('Urgent') ||
              (customer.lead || '').toLowerCase().includes('today') ||
              (customer.lead || '').toLowerCase().includes('hour') ||
              (customer.remarks || '').toLowerCase().includes('today') ||
              (customer.remarks || '').toLowerCase().includes('hour');
            const reminder = latestReminderByCustomer.get(customer.id);
            const emailLog = reminder ? latestLogByReminder.get(reminder.id) : undefined;
            const callbackIso = reminder?.callback_at || customer.next_follow_up_at;
            const scheduledEmailIso =
              reminder?.reminder_at ||
              (callbackIso ? new Date(new Date(callbackIso).getTime() - 10 * 60 * 1000).toISOString() : null);
            const emailBadge = reminder
              ? getEmailStatusBadge(reminder.email_status)
              : callbackIso
              ? getEmailStatusBadge('pending')
              : null;
            const errorDetail = reminder?.last_error || emailLog?.error_message;

            return (
              <Card
                key={customer.id}
                style={{
                  gap: 14,
                  borderColor: isUrgent ? 'rgba(245, 158, 11, 0.4)' : '#334155',
                }}
              >
                <View style={{ flexDirection: isCompact ? 'column' : 'row', justifyContent: 'space-between', alignItems: isCompact ? 'stretch' : 'flex-start', gap: 10 }}>
                  <View style={{ gap: 4, flex: isCompact ? undefined : 1, marginRight: isCompact ? 0 : 12 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <Pressable onPress={() => onSelectCustomer?.(customer)}>
                        <Text style={{ fontSize: 16, fontWeight: '700', color: '#f8fafc' }}>
                          {customer.name}
                        </Text>
                      </Pressable>
                      {(customer.lead || customer.lead_temperature) && (
                        <Badge
                          label={customer.lead || customer.lead_temperature!}
                          variant={(customer.lead || customer.lead_temperature) === 'Hot' ? 'danger' : (customer.lead || customer.lead_temperature) === 'Cold' ? 'neutral' : 'warning'}
                          size="sm"
                        />
                      )}
                      <Badge
                        label={customer.status}
                        variant={getStatusBadgeVariant(customer.status)}
                        size="sm"
                      />
                      {isUrgent && (
                        <Badge label="Priority Due" variant="warning" size="sm" />
                      )}
                      {emailBadge && (
                        <Badge label={emailBadge.label} variant={emailBadge.variant} size="sm" />
                      )}
                    </View>
                    <Text style={{ fontSize: 13, color: '#2dd4bf', fontFamily: 'monospace' }}>
                      {customer.type_of_business ? `${customer.type_of_business} · ` : ''}{customer.contact_no || customer.primary_phone}
                    </Text>
                    {customer.remarks && (
                      <Text style={{ fontSize: 12, color: '#94a3b8', fontStyle: 'italic', marginTop: 2 }}>
                        "{customer.remarks}"
                      </Text>
                    )}
                  </View>

                  {/* One-click Call + Update Call Log buttons */}
                  <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    {onManualCallLog && (
                      <Button
                        title="Update Call Log"
                        onPress={() => onManualCallLog(customer)}
                        variant="outline"
                        size="sm"
                        icon={<ClipboardCheck size={13} color="#38bdf8" />}
                      />
                    )}
                    <Button
                      title={dialerOnline ? '📞 Call Now' : '⚠️ Call (Offline)'}
                      onPress={() => onCallRequest?.(customer)}
                      variant={dialerOnline ? 'success' : 'secondary'}
                      size="sm"
                    />
                  </View>
                </View>

                {/* Callback & Automatic Email Reminder Metadata */}
                {(callbackIso || reminder) && (
                  <View
                    style={{
                      backgroundColor: '#0f172a',
                      borderWidth: 1,
                      borderColor: '#1e293b',
                      borderRadius: 10,
                      padding: 10,
                      gap: 6,
                    }}
                  >
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14, alignItems: 'center' }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Clock size={12} color="#f59e0b" />
                        <Text style={{ fontSize: 12, color: '#fbbf24', fontWeight: '600' }}>
                          Callback: {formatDateTime(callbackIso)}
                        </Text>
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Mail size={12} color="#38bdf8" />
                        <Text style={{ fontSize: 12, color: '#cbd5e1' }}>
                          Email Alert (-10m): {formatDateTime(scheduledEmailIso)}
                        </Text>
                      </View>
                    </View>

                    <Text style={{ fontSize: 11, color: '#94a3b8' }}>
                      From: {reminder?.sender_email || 'resoniratech@gmail.com'} → To:{' '}
                      {reminder?.primary_recipient || 'tulasitakur05@gmail.com'} · CC:{' '}
                      {reminder?.cc_recipient || 'resoniratech@gmail.com'}
                    </Text>

                    {reminder?.sent_at && (
                      <Text style={{ fontSize: 11, color: '#34d399' }}>
                        Delivered at: {formatDateTime(reminder.sent_at)}
                        {emailLog?.gmail_message_id ? ` (Gmail ID: ${emailLog.gmail_message_id})` : ''}
                      </Text>
                    )}

                    {errorDetail && (
                      <Text style={{ fontSize: 11, color: '#f87171' }}>
                        Error: {errorDetail}
                      </Text>
                    )}

                    {reminder && reminder.status === 'scheduled' && (
                      <View style={{ gap: 8, marginTop: 4 }}>
                        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                          <Button
                            title="Reschedule"
                            onPress={() => {
                              setRescheduleId(rescheduleId === reminder.id ? null : reminder.id);
                              setRescheduleDate('');
                              setRescheduleTime('');
                            }}
                            variant="secondary"
                            size="sm"
                            disabled={updateReminderMutation.isPending}
                          />
                          <Button
                            title="Mark Completed"
                            onPress={() => updateReminderMutation.mutate({ id: reminder.id, action: 'complete' })}
                            variant="outline"
                            size="sm"
                            disabled={updateReminderMutation.isPending}
                          />
                          <Button
                            title="Cancel Reminder"
                            onPress={() => updateReminderMutation.mutate({ id: reminder.id, action: 'cancel' })}
                            variant="danger"
                            size="sm"
                            disabled={updateReminderMutation.isPending}
                          />
                        </View>
                        {rescheduleId === reminder.id && (
                          <View style={{ gap: 8, paddingTop: 6, borderTopWidth: 1, borderTopColor: '#1e293b' }}>
                            <View style={{ flexDirection: isCompact ? 'column' : 'row', gap: 8 }}>
                              <View style={{ flex: 1, gap: 4 }}>
                                <Text style={{ fontSize: 11, fontWeight: '600', color: '#94a3b8' }}>New Callback Date</Text>
                                <DatePickerField
                                  compact
                                  value={rescheduleDate}
                                  minDate={new Date().toISOString().slice(0, 10)}
                                  onChange={setRescheduleDate}
                                  placeholder="Pick date from calendar"
                                />
                              </View>
                              <View style={{ flex: 1, gap: 4 }}>
                                <Text style={{ fontSize: 11, fontWeight: '600', color: '#94a3b8' }}>New Callback Time</Text>
                                <TimePickerField
                                  compact
                                  showFuturePresets
                                  value={rescheduleTime}
                                  onChange={(hm) => {
                                    if (!rescheduleDate) {
                                      const now = new Date();
                                      setRescheduleDate(
                                        `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
                                      );
                                    }
                                    setRescheduleTime(hm);
                                  }}
                                  onQuickPreset={(ymd, hm) => {
                                    setRescheduleDate(ymd);
                                    setRescheduleTime(hm);
                                  }}
                                  placeholder="Pick time"
                                />
                              </View>
                            </View>
                            <Button
                              title="Save Rescheduled Callback"
                              size="sm"
                              variant="primary"
                              loading={updateReminderMutation.isPending}
                              onPress={() => {
                                try {
                                  const nextIso = parseCallbackDateTime(rescheduleDate, rescheduleTime, {
                                    requireBoth: true,
                                    requireFuture: true,
                                  });
                                  updateReminderMutation.mutate({
                                    id: reminder.id,
                                    action: 'reschedule',
                                    newCallbackAt: nextIso,
                                  });
                                } catch (e: any) {
                                  showToast('error', 'Invalid Date/Time', e.message);
                                }
                              }}
                            />
                          </View>
                        )}
                      </View>
                    )}
                  </View>
                )}

                {/* Contacted Date & Assignment */}
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: '#1e293b', paddingTop: 10 }}>
                  <Text style={{ fontSize: 11, color: '#64748b' }}>
                    {customer.contacted_date ? `Contacted: ${customer.contacted_date}` : ''}
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <User size={12} color="#64748b" />
                    <Text style={{ fontSize: 11, color: '#94a3b8' }}>
                      Assigned: {(customer as any).assigned_agent?.full_name || 'You'}
                    </Text>
                  </View>
                </View>
              </Card>
            );
          })
        )}
      </View>

      {/* Email Delivery Log */}
      <Card style={{ gap: 12 }}>
        <Pressable
          onPress={() => setShowEmailLogs((v) => !v)}
          style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Mail size={18} color="#38bdf8" />
            <Text style={{ fontSize: 16, fontWeight: '700', color: '#f8fafc' }}>
              Callback Email Delivery Log ({emailLogs.length})
            </Text>
          </View>
          <Text style={{ fontSize: 12, color: '#38bdf8', fontWeight: '600' }}>
            {showEmailLogs ? 'Hide' : 'Show'}
          </Text>
        </Pressable>

        {showEmailLogs && (
          emailLogs.length === 0 ? (
            <Text style={{ fontSize: 12, color: '#64748b' }}>
              No callback reminder emails logged yet. Logs appear here once the scheduler sends or retries an email.
            </Text>
          ) : (
            <View style={{ gap: 8 }}>
              {emailLogs.map((log) => {
                const badge = getEmailStatusBadge(log.delivery_status);
                return (
                  <View
                    key={log.id}
                    style={{
                      backgroundColor: '#0f172a',
                      borderWidth: 1,
                      borderColor: '#1e293b',
                      borderRadius: 8,
                      padding: 10,
                      gap: 4,
                    }}
                  >
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <Text style={{ fontSize: 13, fontWeight: '700', color: '#f8fafc', flex: 1 }}>
                        {log.customer_name}
                      </Text>
                      <Badge label={badge.label} variant={badge.variant} size="sm" />
                    </View>
                    <Text style={{ fontSize: 11, color: '#cbd5e1' }}>
                      Callback: {formatDateTime(log.callback_at)} · Scheduled Alert: {formatDateTime(log.scheduled_email_at)}
                    </Text>
                    <Text style={{ fontSize: 11, color: '#94a3b8' }}>
                      From: {log.sender_email} → To: {log.primary_recipient} · CC: {log.cc_recipient}
                    </Text>
                    <Text style={{ fontSize: 11, color: log.sent_at ? '#34d399' : '#64748b' }}>
                      {log.sent_at ? `Sent: ${formatDateTime(log.sent_at)}` : `Logged: ${formatDateTime(log.created_at)}`}
                      {log.gmail_message_id ? ` · ID: ${log.gmail_message_id}` : ''}
                    </Text>
                    {log.error_message && (
                      <Text style={{ fontSize: 11, color: '#f87171' }}>
                        Error: {log.error_message}
                      </Text>
                    )}
                  </View>
                );
              })}
            </View>
          )
        )}
      </Card>
    </ScrollView>
  );
}
