// ==============================================================================
// Resonira CRM: Follow-ups Queue Screen
// Today's and Overdue follow-ups with 1-click desktop call trigger
// ==============================================================================

import React, { useState, useMemo } from 'react';
import { View, Text, ScrollView, Pressable, FlatList } from 'react-native';
import { CalendarClock, PhoneCall, AlertTriangle, CheckCircle2, Clock, Calendar, User } from 'lucide-react-native';
import { useAuth } from '@/features/auth/AuthContext';
import { useCustomers, isFollowUpCustomer } from '@/features/customers/useCustomers';
import { useActiveDialerDevice } from '@/features/calling/useDevicePresence';
import { isDeviceOnline } from '@/lib/calling/telephony';
import { useCalls } from '@/features/customers/useCustomerDetail';
import { Customer, Call } from '@/lib/supabase/types';
import { Card } from '@/components/ui/Card';
import { Badge, getStatusBadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';

interface Props {
  onCallRequest?: (customer: Customer) => void;
  onSelectCustomer?: (customer: Customer) => void;
}

export default function FollowUpsScreen({ onCallRequest, onSelectCustomer }: Props) {
  const { profile, isAdmin } = useAuth();
  const { data: customers = [], isLoading } = useCustomers({}, profile?.id || '', isAdmin);
  const { data: activeDevice } = useActiveDialerDevice(profile?.id || null);
  const dialerOnline = isDeviceOnline(activeDevice);
  const [filterTab, setFilterTab] = useState<'all' | 'overdue' | 'today' | 'upcoming'>('all');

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
            return (
              <Card
                key={customer.id}
                style={{
                  gap: 14,
                  borderColor: isUrgent ? 'rgba(245, 158, 11, 0.4)' : '#334155',
                }}
              >
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <View style={{ gap: 4, flex: 1, marginRight: 12 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Text style={{ fontSize: 16, fontWeight: '700', color: '#f8fafc' }}>
                        {customer.name}
                      </Text>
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

                  {/* One-click Call button */}
                  <Button
                    title={dialerOnline ? '📞 Call Now' : '⚠️ Call (Offline)'}
                    onPress={() => onCallRequest?.(customer)}
                    variant={dialerOnline ? 'success' : 'secondary'}
                    size="sm"
                  />
                </View>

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
    </ScrollView>
  );
}
