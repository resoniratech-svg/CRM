// ==============================================================================
// Resonira CRM: Customer Detail Tabs Panel
// Client: Resonira Technologies (info@resonira.com | 9154289324)
// ==============================================================================

import React, { useState } from 'react';
import { View, Text, ScrollView, Pressable, TextInput, ActivityIndicator } from 'react-native';
import {
  Phone, Mail, MapPin, Tag, User, Building2, PhoneCall,
  Sparkles, List, Clock, AlertCircle, MessageSquare, Calendar,
  Edit2, Trash2, ClipboardCheck
} from 'lucide-react-native';
import { useQuery } from '@tanstack/react-query';
import { Customer, CallbackReminder } from '@/lib/supabase/types';
import { supabase, isConfigured } from '@/lib/supabase/client';
import { Badge, getStatusBadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import {
  useRequirements, useCalls, useCustomerPlans, useCustomerUpdates, useAddNote
} from '@/features/customers/useCustomerDetail';
import { useAuth } from '@/features/auth/AuthContext';
import { useToast } from '@/components/ui/Toast';
import { useActiveDialerDevice } from '@/features/calling/useDevicePresence';
import { isDeviceOnline } from '@/lib/calling/telephony';

type DetailTab = 'overview' | 'requirements' | 'calls' | 'plans' | 'timeline';

function formatDuration(secs: number) {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function formatDate(str?: string | null) {
  if (!str) return '—';
  return new Date(str).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

const DISPOSITION_COLORS: Record<string, string> = {
  Connected: '#10b981', Interested: '#f59e0b', Converted: '#10b981',
  'Not Reachable': '#ef4444', Busy: '#f97316', 'No Answer': '#64748b',
  'Call Back Later': '#38bdf8', 'Not Interested': '#ef4444', 'Wrong Number': '#8b5cf6',
};

interface Props {
  customer: Customer;
  onCallRequest?: () => void;
  onManualCallLog?: (customer: Customer) => void;
  onEdit?: (customer: Customer) => void;
  onDelete?: (customer: Customer) => void;
  isDesktop?: boolean;
}

export const CustomerDetailPanel: React.FC<Props> = ({ customer, onCallRequest, onManualCallLog, onEdit, onDelete, isDesktop }) => {
  const [activeTab, setActiveTab] = useState<DetailTab>('overview');
  const [noteText, setNoteText] = useState('');
  const { profile } = useAuth();
  const { showToast } = useToast();
  const { data: activeDevice } = useActiveDialerDevice(profile?.id || null);
  const dialerOnline = isDeviceOnline(activeDevice);

  const { data: requirements = [], isLoading: reqLoading } = useRequirements(customer.id);
  const { data: calls = [], isLoading: callsLoading } = useCalls(customer.id);
  const { data: plans = [], isLoading: plansLoading } = useCustomerPlans(customer.id);
  const { data: updates = [], isLoading: updatesLoading } = useCustomerUpdates(customer.id);
  const addNote = useAddNote();

  const { data: latestReminder } = useQuery({
    queryKey: ['callback-reminders', 'customer', customer.id],
    enabled: !!customer.next_follow_up_at && isConfigured,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('callback_reminders')
        .select('id,email_status,status,reminder_at,sent_at')
        .eq('customer_id', customer.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) return null;
      return data as Pick<CallbackReminder, 'id' | 'email_status' | 'status' | 'reminder_at' | 'sent_at'> | null;
    },
  });

  const TABS: { id: DetailTab; label: string; icon: any }[] = [
    { id: 'overview', label: 'Overview', icon: User },
    { id: 'requirements', label: `Requirements (${requirements.length})`, icon: List },
    { id: 'calls', label: `Calls (${calls.length})`, icon: PhoneCall },
    { id: 'plans', label: `Plans (${plans.length})`, icon: Sparkles },
    { id: 'timeline', label: 'Timeline', icon: Clock },
  ];

  const handleAddNote = async () => {
    if (!noteText.trim() || !profile) return;
    try {
      await addNote.mutateAsync({ customerId: customer.id, content: noteText.trim(), authorId: profile.id });
      setNoteText('');
      showToast('success', 'Note added', 'Activity recorded in customer timeline');
    } catch (e: any) {
      showToast('error', 'Failed to add note', e.message);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#0f172a' }}>
      {/* Customer Header */}
      <View style={{ padding: isDesktop ? 20 : 16, borderBottomWidth: 1, borderBottomColor: '#1e293b', gap: 12 }}>
        <View
          style={{
            flexDirection: isDesktop ? 'row' : 'column',
            justifyContent: 'space-between',
            alignItems: isDesktop ? 'flex-start' : 'stretch',
            gap: 12,
          }}
        >
          <View style={{ flex: isDesktop ? 1 : undefined, marginRight: isDesktop ? 12 : 0 }}>
            <Text style={{ fontSize: 20, fontWeight: '800', color: '#f8fafc' }} numberOfLines={2}>
              {customer.name}
            </Text>
            {(customer.type_of_business || customer.business_name) && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
                <Building2 size={14} color="#2dd4bf" />
                <Text style={{ fontSize: 14, fontWeight: '600', color: '#2dd4bf' }} numberOfLines={1}>
                  {customer.type_of_business || customer.business_name}
                </Text>
              </View>
            )}
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
              {(customer.lead || customer.lead_temperature) && (
                <Badge
                  label={`Lead: ${customer.lead || customer.lead_temperature}`}
                  variant={(customer.lead || customer.lead_temperature) === 'Hot' ? 'danger' : (customer.lead || customer.lead_temperature) === 'Cold' ? 'neutral' : 'warning'}
                />
              )}
              <Badge label={customer.status} variant={getStatusBadgeVariant(customer.status)} />
            </View>
          </View>
          <View
            style={{
              flexDirection: 'row',
              gap: 8,
              alignItems: 'center',
              flexWrap: 'wrap',
              justifyContent: isDesktop ? 'flex-end' : 'flex-start',
            }}
          >
            {onEdit && (
              <Button
                title="Edit"
                onPress={() => onEdit(customer)}
                variant="secondary"
                size="sm"
                icon={<Edit2 size={13} color="#94a3b8" />}
              />
            )}
            {onDelete && (
              <Button
                title="Delete"
                onPress={() => onDelete(customer)}
                variant="danger"
                size="sm"
                icon={<Trash2 size={13} color="#fff" />}
              />
            )}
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
              title={dialerOnline ? '📞 Call' : '⚠️ Call (Phone Offline)'}
              onPress={() => onCallRequest ? onCallRequest() : null}
              variant={dialerOnline ? 'success' : 'secondary'}
              size="sm"
            />
          </View>
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Phone size={13} color="#0d9488" />
            <Text style={{ fontSize: 13, color: '#e2e8f0', fontWeight: '500' }}>
              {customer.contact_no || customer.primary_phone}
            </Text>
          </View>
          {customer.contacted_date && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Calendar size={13} color="#64748b" />
              <Text style={{ fontSize: 13, color: '#94a3b8' }}>Contacted: {customer.contacted_date}</Text>
            </View>
          )}
          {customer.last_disposition && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Tag size={13} color="#2dd4bf" />
              <Text style={{ fontSize: 13, color: '#2dd4bf' }}>Last Disposition: {customer.last_disposition}</Text>
            </View>
          )}
          {customer.next_follow_up_at && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <Clock size={13} color="#f59e0b" />
              <Text style={{ fontSize: 13, color: '#fbbf24' }}>Follow-up: {formatDate(customer.next_follow_up_at)}</Text>
              {latestReminder && (
                <Badge
                  label={`Email: ${latestReminder.email_status}`}
                  variant={
                    latestReminder.email_status === 'sent'
                      ? 'success'
                      : latestReminder.email_status === 'failed'
                      ? 'danger'
                      : latestReminder.email_status === 'cancelled'
                      ? 'neutral'
                      : 'warning'
                  }
                  size="sm"
                />
              )}
            </View>
          )}
        </View>
      </View>

      {/* Tab Bar */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false}
        style={{ borderBottomWidth: 1, borderBottomColor: '#1e293b', flexGrow: 0 }}
        contentContainerStyle={{ paddingHorizontal: 16 }}
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <Pressable
              key={tab.id}
              onPress={() => setActiveTab(tab.id)}
              style={{
                flexDirection: 'row', alignItems: 'center', gap: 6,
                paddingVertical: 12, paddingHorizontal: 14,
                borderBottomWidth: 2,
                borderBottomColor: isActive ? '#0d9488' : 'transparent',
                marginRight: 4,
              }}
            >
              <Icon size={13} color={isActive ? '#2dd4bf' : '#64748b'} />
              <Text style={{ fontSize: 13, fontWeight: isActive ? '700' : '500', color: isActive ? '#f8fafc' : '#64748b' }}>
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Tab Content */}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 20, gap: 16 }}>

        {/* ── OVERVIEW ── */}
        {activeTab === 'overview' && (
          <View style={{ gap: 16 }}>
            <Card style={{ gap: 14 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: '#0d9488', textTransform: 'uppercase', letterSpacing: 0.5 }}>
                  Business & Contact Profile
                </Text>
                {onEdit && (
                  <Pressable
                    onPress={() => onEdit(customer)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 4, paddingHorizontal: 8, borderRadius: 6, backgroundColor: '#1e293b' }}
                  >
                    <Edit2 size={12} color="#2dd4bf" />
                    <Text style={{ fontSize: 12, color: '#2dd4bf', fontWeight: '600' }}>Edit Details</Text>
                  </Pressable>
                )}
              </View>
              {[
                { label: 'Name', value: customer.name, icon: User },
                { label: 'Type of business', value: customer.type_of_business || customer.business_name || '—', icon: Building2 },
                { label: 'Contact no', value: customer.contact_no || customer.primary_phone, icon: Phone },
                { label: 'Contacted Date', value: customer.contacted_date || '—', icon: Calendar },
                { label: 'Status', value: customer.status, icon: Tag },
                { label: 'Lead', value: customer.lead || customer.lead_temperature || '—', icon: Tag },
                { label: 'Remarks', value: customer.remarks || '—', icon: MessageSquare },
                { label: 'Assigned Agent', value: (customer as any).assigned_agent?.full_name || null, icon: User },
              ].map(({ label, value, icon: Icon }) => (
                value ? (
                  <View key={label} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Icon size={13} color="#64748b" />
                      <Text style={{ fontSize: 13, color: '#64748b' }}>{label}</Text>
                    </View>
                    <Text style={{ fontSize: 13, color: '#e2e8f0', fontWeight: '500', maxWidth: 260 }} numberOfLines={2}>{value}</Text>
                  </View>
                ) : null
              ))}
            </Card>

            <Card style={{ gap: 10 }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#0d9488', textTransform: 'uppercase', letterSpacing: 0.5 }}>
                Lead Timestamps
              </Text>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 12, color: '#64748b' }}>Created</Text>
                <Text style={{ fontSize: 12, color: '#94a3b8' }}>{formatDate(customer.created_at)}</Text>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 12, color: '#64748b' }}>Last Activity</Text>
                <Text style={{ fontSize: 12, color: '#94a3b8' }}>{formatDate(customer.updated_at)}</Text>
              </View>
            </Card>
          </View>
        )}

        {/* ── REQUIREMENTS ── */}
        {activeTab === 'requirements' && (
          <View style={{ gap: 12 }}>
            {reqLoading && <ActivityIndicator color="#0d9488" />}
            {!reqLoading && requirements.length === 0 && (
              <View style={{ alignItems: 'center', paddingVertical: 40, gap: 10 }}>
                <AlertCircle size={36} color="#334155" />
                <Text style={{ color: '#64748b', fontSize: 14 }}>No business requirements recorded yet</Text>
              </View>
            )}
            {requirements.map((req) => (
              <Card key={req.id} style={{ gap: 10 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <Text style={{ fontSize: 15, fontWeight: '700', color: '#f8fafc', flex: 1, marginRight: 8 }}>
                    {req.title}
                  </Text>
                  <Badge
                    label={req.priority}
                    variant={req.priority === 'Urgent' ? 'danger' : req.priority === 'High' ? 'warning' : req.priority === 'Medium' ? 'info' : 'neutral'}
                    size="sm"
                  />
                </View>
                {req.description && (
                  <Text style={{ fontSize: 13, color: '#94a3b8', lineHeight: 20 }}>{req.description}</Text>
                )}
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  {req.budget && (
                    <Text style={{ fontSize: 14, fontWeight: '700', color: '#10b981' }}>
                      ₹{req.budget.toLocaleString('en-IN')}
                    </Text>
                  )}
                  <Badge
                    label={req.status}
                    variant={req.status === 'Addressed' ? 'success' : req.status === 'Cancelled' ? 'danger' : req.status === 'In-Review' ? 'warning' : 'info'}
                    size="sm"
                  />
                </View>
              </Card>
            ))}
          </View>
        )}

        {/* ── CALLS ── */}
        {activeTab === 'calls' && (
          <View style={{ gap: 12 }}>
            {onManualCallLog && (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#111c2e', padding: 12, borderRadius: 10, borderWidth: 1, borderColor: '#1e293b', flexWrap: 'wrap', gap: 8 }}>
                <View style={{ flex: 1, minWidth: 180 }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: '#f8fafc' }}>
                    Forgot to update after a call?
                  </Text>
                  <Text style={{ fontSize: 11, color: '#94a3b8' }}>
                    Log or update a missed call disposition, notes &amp; callback reminder directly.
                  </Text>
                </View>
                <Button
                  title="Update Call Log"
                  onPress={() => onManualCallLog(customer)}
                  variant="primary"
                  size="sm"
                  icon={<ClipboardCheck size={13} color="#fff" />}
                />
              </View>
            )}
            {callsLoading && <ActivityIndicator color="#0d9488" />}
            {!callsLoading && calls.length === 0 && (
              <View style={{ alignItems: 'center', paddingVertical: 40, gap: 10 }}>
                <PhoneCall size={36} color="#334155" />
                <Text style={{ color: '#64748b', fontSize: 14 }}>No calls logged yet</Text>
                <Text style={{ color: '#475569', fontSize: 12, textAlign: 'center' }}>
                  Click &quot;Call&quot; to place a call, or click &quot;Update Call Log&quot; above if you already called this customer.
                </Text>
              </View>
            )}
            {calls.map((call) => {
              const callDisps =
                Array.isArray(call.dispositions) && call.dispositions.length > 0
                  ? call.dispositions
                  : [call.disposition];
              return (
              <Card key={call.id} style={{ gap: 10 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', flex: 1 }}>
                    {callDisps.map((disp) => (
                      <View
                        key={disp}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 5,
                          backgroundColor: '#1e293b',
                          paddingHorizontal: 8,
                          paddingVertical: 3,
                          borderRadius: 6,
                          borderWidth: 1,
                          borderColor: `${DISPOSITION_COLORS[disp] || '#64748b'}55`,
                        }}
                      >
                        <View
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: 3.5,
                            backgroundColor: DISPOSITION_COLORS[disp] || '#64748b',
                          }}
                        />
                        <Text style={{ fontSize: 12, fontWeight: '700', color: '#f8fafc' }}>
                          {disp}
                        </Text>
                      </View>
                    ))}
                  </View>
                  <Text style={{ fontSize: 12, color: '#475569' }}>
                    {formatDate(call.ended_at || call.created_at)}
                  </Text>
                </View>
                {call.notes && (
                  <Text style={{ fontSize: 13, color: '#94a3b8', lineHeight: 20 }}>{call.notes}</Text>
                )}
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                  <Text style={{ fontSize: 12, color: '#64748b' }}>
                    Connected: <Text style={{ color: '#94a3b8' }}>{formatDuration(call.connected_duration_seconds ?? call.duration_seconds)}</Text>
                    {typeof call.total_duration_seconds === 'number' ? ` · Total: ${formatDuration(call.total_duration_seconds)}` : ''}
                  </Text>
                  {call.follow_up_at && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <Calendar size={12} color="#f59e0b" />
                      <Text style={{ fontSize: 12, color: '#fbbf24' }}>
                        Callback: {formatDate(call.follow_up_at)}
                      </Text>
                    </View>
                  )}
                </View>
                {(call as any).agent && (
                  <Text style={{ fontSize: 11, color: '#475569' }}>
                    By: {(call as any).agent.full_name}
                  </Text>
                )}
              </Card>
              );
            })}
          </View>
        )}

        {/* ── PLANS ── */}
        {activeTab === 'plans' && (
          <View style={{ gap: 12 }}>
            {plansLoading && <ActivityIndicator color="#0d9488" />}
            {!plansLoading && plans.length === 0 && (
              <View style={{ alignItems: 'center', paddingVertical: 40, gap: 10 }}>
                <Sparkles size={36} color="#334155" />
                <Text style={{ color: '#64748b', fontSize: 14 }}>No business packages proposed yet</Text>
              </View>
            )}
            {plans.map((cp) => (
              <Card key={cp.id} style={{ gap: 10 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <Text style={{ fontSize: 15, fontWeight: '700', color: '#f8fafc', flex: 1, marginRight: 8 }}>
                    {cp.plan?.name || 'Business Plan'}
                  </Text>
                  <Badge
                    label={cp.status}
                    variant={cp.status === 'Active' || cp.status === 'Accepted' ? 'success' : cp.status === 'Proposed' ? 'warning' : cp.status === 'Rejected' || cp.status === 'Expired' ? 'danger' : 'neutral'}
                    size="sm"
                  />
                </View>
                {cp.plan?.description && (
                  <Text style={{ fontSize: 13, color: '#64748b', lineHeight: 20 }}>{cp.plan.description}</Text>
                )}
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View>
                    <Text style={{ fontSize: 11, color: '#64748b' }}>Customized Contract Fee</Text>
                    <Text style={{ fontSize: 20, fontWeight: '800', color: '#10b981' }}>
                      ₹{cp.customized_price.toLocaleString('en-IN')}
                    </Text>
                    {cp.plan?.price !== cp.customized_price && (
                      <Text style={{ fontSize: 11, color: '#64748b', textDecorationLine: 'line-through' }}>
                        ₹{cp.plan?.price.toLocaleString('en-IN')}
                      </Text>
                    )}
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <Text style={{ fontSize: 12, color: '#64748b' }}>
                      Starts: <Text style={{ color: '#94a3b8' }}>{cp.start_date}</Text>
                    </Text>
                    {cp.end_date && (
                      <Text style={{ fontSize: 12, color: '#64748b' }}>
                        Expires: <Text style={{ color: '#94a3b8' }}>{cp.end_date}</Text>
                      </Text>
                    )}
                  </View>
                </View>
              </Card>
            ))}
          </View>
        )}

        {/* ── TIMELINE ── */}
        {activeTab === 'timeline' && (
          <View style={{ gap: 16 }}>
            {/* Quick note composer */}
            <Card style={{ gap: 10 }}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: '#94a3b8' }}>Add Note to Customer Timeline</Text>
              <View style={{
                backgroundColor: '#0f172a',
                borderRadius: 8,
                borderWidth: 1,
                borderColor: '#334155',
                padding: 10,
              }}>
                <TextInput
                  value={noteText}
                  onChangeText={setNoteText}
                  placeholder="Record call summary, client feedback, or deal progress..."
                  placeholderTextColor="#475569"
                  multiline
                  numberOfLines={3}
                  style={{ color: '#f8fafc', fontSize: 13, lineHeight: 20, minHeight: 60 }}
                />
              </View>
              <Button
                title="Add Note"
                onPress={handleAddNote}
                loading={addNote.isPending}
                disabled={!noteText.trim()}
                size="sm"
                icon={<MessageSquare size={13} color="#ffffff" />}
              />
            </Card>

            {/* Timeline feed */}
            {updatesLoading && <ActivityIndicator color="#0d9488" />}
            {!updatesLoading && updates.length === 0 && (
              <View style={{ alignItems: 'center', paddingVertical: 40, gap: 10 }}>
                <Clock size={36} color="#334155" />
                <Text style={{ color: '#64748b', fontSize: 14 }}>No activity recorded yet</Text>
              </View>
            )}
            {updates.map((update, index) => (
              <View key={update.id} style={{ flexDirection: 'row', gap: 12 }}>
                {/* Timeline line */}
                <View style={{ alignItems: 'center', width: 32 }}>
                  <View style={{
                    width: 28, height: 28, borderRadius: 14,
                    backgroundColor: update.update_type === 'call' ? 'rgba(13,148,136,0.2)' : update.update_type === 'note' ? 'rgba(14,165,233,0.2)' : 'rgba(168,85,247,0.2)',
                    borderWidth: 1.5,
                    borderColor: update.update_type === 'call' ? '#0d9488' : update.update_type === 'note' ? '#0ea5e9' : '#a855f7',
                    alignItems: 'center', justifyContent: 'center',
                  }}>
                    {update.update_type === 'call' && <PhoneCall size={12} color="#0d9488" />}
                    {update.update_type === 'note' && <MessageSquare size={12} color="#0ea5e9" />}
                    {update.update_type === 'status_change' && <Tag size={12} color="#a855f7" />}
                    {update.update_type === 'plan_change' && <Sparkles size={12} color="#f59e0b" />}
                  </View>
                  {index < updates.length - 1 && (
                    <View style={{ width: 1.5, flex: 1, backgroundColor: '#1e293b', marginTop: 4 }} />
                  )}
                </View>

                {/* Content */}
                <View style={{ flex: 1, paddingBottom: 16, gap: 6 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#64748b', textTransform: 'uppercase' }}>
                      {update.update_type.replace('_', ' ')}
                    </Text>
                    <Text style={{ fontSize: 11, color: '#475569' }}>{formatDate(update.created_at)}</Text>
                  </View>
                  <Text style={{ fontSize: 13, color: '#e2e8f0', lineHeight: 20 }}>{update.content}</Text>
                  {update.author && (
                    <Text style={{ fontSize: 11, color: '#475569' }}>By {update.author.full_name}</Text>
                  )}
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
};
