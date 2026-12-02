// ==============================================================================
// Resonira CRM: Comprehensive Sales & Calling Analytics Dashboard
// Real-time metrics powered by live Supabase customer and call logs
// Client: Resonira Technologies (info@resonira.com | 9154289324)
// ==============================================================================

import React, { useMemo } from 'react';
import { View, Text, ScrollView, Pressable } from 'react-native';
import {
  PhoneCall, Users, CalendarClock, Sparkles, TrendingUp,
  Smartphone, ArrowRight, User, Clock, Flame, CheckCircle, PhoneOff
} from 'lucide-react-native';
import { useAuth } from '@/features/auth/AuthContext';
import {
  useCustomers,
  useAllCalls,
  isFollowUpCustomer,
  useCustomerDispositions,
  buildDispositionMemberships,
  buildCalledCustomerIdSet,
  ALL_CALL_DISPOSITIONS,
  CallStatusFilter,
} from '@/features/customers/useCustomers';
import { CustomerStatus, CallDisposition } from '@/lib/supabase/types';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';

interface DashboardViewProps {
  onNavigateCustomers: (
    statusFilter?: CustomerStatus | '',
    dispositionFilter?: CallDisposition | '',
    callStatusFilter?: CallStatusFilter
  ) => void;
  onNavigateDialer: () => void;
  onNavigateFollowUps: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  onNavigateCustomers,
  onNavigateDialer,
  onNavigateFollowUps,
}) => {
  const { profile, isAdmin } = useAuth();

  // 1. Live Customers & Normalized Dispositions from Supabase
  const { data: customers = [], isLoading: customersLoading } = useCustomers({}, profile?.id || '', isAdmin);
  const { data: customerDispositions = [] } = useCustomerDispositions(Boolean(profile));

  const { customersByDisposition } = useMemo(
    () => buildDispositionMemberships(customers, customerDispositions),
    [customers, customerDispositions]
  );

  // Total Leads
  const totalLeads = customers.length;

  // 2. Live Calls & Called Coverage
  const { data: calls = [] } = useAllCalls(Boolean(profile));

  const calledCustomerIds = useMemo(
    () => buildCalledCustomerIdSet(customers, calls, customerDispositions),
    [customers, calls, customerDispositions]
  );
  const calledPeopleCount = useMemo(
    () => customers.filter((c) => calledCustomerIds.has(c.id)).length,
    [customers, calledCustomerIds]
  );
  const notCalledPeopleCount = Math.max(0, totalLeads - calledPeopleCount);
  const calledPercent = totalLeads > 0 ? Math.round((calledPeopleCount / totalLeads) * 100) : 0;
  const notCalledPercent = totalLeads > 0 ? Math.round((notCalledPeopleCount / totalLeads) * 100) : 0;

  // Follow-ups (synchronized with Follow-ups queue)
  const followUpLeads = useMemo(() => {
    return customers.filter(isFollowUpCustomer);
  }, [customers]);

  const urgentFollowUps = useMemo(() => {
    return followUpLeads.filter((c) => {
      const remarks = (c.remarks || '').toLowerCase();
      const lead = (c.lead || '').toLowerCase();
      return (
        lead === 'hot' ||
        lead.includes('hot') ||
        lead.includes('today') ||
        lead.includes('hour') ||
        remarks.includes('today') ||
        remarks.includes('1hour') ||
        remarks.includes('one hour') ||
        remarks.includes('office')
      );
    }).length;
  }, [followUpLeads]);

  // Calls
  const callsToday = useMemo(() => {
    const today = new Date().toDateString();
    return calls.filter((c) => {
      try {
        return new Date(c.created_at).toDateString() === today;
      } catch {
        return false;
      }
    }).length;
  }, [calls]);

  const connectedCalls = useMemo(() => {
    return calls.filter((c) => {
      const list = Array.isArray(c.dispositions) && c.dispositions.length > 0 ? c.dispositions : [c.disposition];
      return list.includes('Connected') || list.includes('Interested') || list.includes('Converted');
    }).length;
  }, [calls]);

  const connectRate = calls.length > 0 ? Math.round((connectedCalls / calls.length) * 100) : 0;

  // Conversions
  const convertedLeads = useMemo(() => {
    return customers.filter((c) => {
      const status = (c.status || '').toLowerCase();
      const remarks = (c.remarks || '').toLowerCase();
      const lead = (c.lead || '').toLowerCase();
      return (
        status.includes('converted') ||
        status.includes('selected') ||
        status.includes('visited') ||
        remarks.includes('converted') ||
        remarks.includes('closed') ||
        lead.includes('converted')
      );
    });
  }, [customers]);

  const dealsConvertedCount = convertedLeads.length;
  const estimatedRevenue = dealsConvertedCount * 45000;
  const revenueDisplay = dealsConvertedCount > 0 ? `₹${estimatedRevenue.toLocaleString('en-IN')}` : '₹0';

  // Lead Temperature Distribution (includes explicit Interested pipeline count)
  const leadDistribution = useMemo(() => {
    let hot = 0;
    let interested = 0;
    let warm = 0;
    let cold = 0;

    customers.forEach((c) => {
      const lead = (c.lead || '').toLowerCase();
      const status = (c.status || '').toLowerCase();
      const remarks = (c.remarks || '').toLowerCase();
      const lastDisp = (c.last_disposition || '').toLowerCase();

      const isFollow =
        status.includes('follow') ||
        status.includes('call back') ||
        remarks.includes('follow') ||
        remarks.includes('call back') ||
        lead.includes('call back') ||
        lead.includes('follow') ||
        lead.includes('come') ||
        lead.includes('office') ||
        lead.includes('days') ||
        lead.includes('hour');

      if (status === 'interested' || (lastDisp === 'interested' && status !== 'converted' && status !== 'lost')) {
        interested++;
      } else if (
        lead === 'hot' ||
        lead.includes('hot') ||
        lead.includes('today') ||
        lead.includes('billing') ||
        lead.includes('website') ||
        status.includes('need')
      ) {
        hot++;
      } else if (
        lead === 'warm' ||
        lead.includes('warm') ||
        isFollow
      ) {
        warm++;
      } else if (
        lead === 'cold' ||
        lead.includes('cold') ||
        lead.includes('not') ||
        lead.includes('no req') ||
        status.includes('lost')
      ) {
        cold++;
      }
    });

    const other = Math.max(0, totalLeads - (hot + interested + warm + cold));
    return { hot, interested, warm, cold, other };
  }, [customers, totalLeads]);

  // Call Dispositions Breakdown
  const dispositionsBreakdown = useMemo(() => {
    const total = calls.length;
    if (total === 0) {
      return [
        { label: 'Connected', count: 0, percent: 0, color: '#10b981' },
        { label: 'Interested', count: 0, percent: 0, color: '#f59e0b' },
        { label: 'Converted', count: 0, percent: 0, color: '#3b82f6' },
        { label: 'Call Back Later', count: 0, percent: 0, color: '#38bdf8' },
        { label: 'Not Reachable', count: 0, percent: 0, color: '#ef4444' },
        { label: 'No Answer / Busy', count: 0, percent: 0, color: '#64748b' },
      ];
    }
    const counts: Record<string, number> = {
      Connected: 0,
      Interested: 0,
      Converted: 0,
      'Call Back Later': 0,
      'Not Reachable': 0,
      'No Answer': 0,
    };
    calls.forEach((c) => {
      const d = c.disposition || 'Connected';
      if (counts[d] !== undefined) counts[d]++;
      else counts['Connected']++;
    });
    return [
      { label: 'Connected', count: counts['Connected'], percent: Math.round((counts['Connected'] / total) * 100), color: '#10b981' },
      { label: 'Interested', count: counts['Interested'], percent: Math.round((counts['Interested'] / total) * 100), color: '#f59e0b' },
      { label: 'Converted', count: counts['Converted'], percent: Math.round((counts['Converted'] / total) * 100), color: '#3b82f6' },
      { label: 'Call Back Later', count: counts['Call Back Later'], percent: Math.round((counts['Call Back Later'] / total) * 100), color: '#38bdf8' },
      { label: 'Not Reachable', count: counts['Not Reachable'], percent: Math.round((counts['Not Reachable'] / total) * 100), color: '#ef4444' },
      { label: 'No Answer / Busy', count: counts['No Answer'], percent: Math.round((counts['No Answer'] / total) * 100), color: '#64748b' },
    ];
  }, [calls]);

  const conversionRateDisplay = totalLeads > 0 ? `${((dealsConvertedCount / totalLeads) * 100).toFixed(1)}%` : '0.0%';

  return (
    <ScrollView style={{ flex: 1, backgroundColor: '#090d16' }} contentContainerStyle={{ padding: 24, gap: 24 }}>
      {/* Welcome Banner */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <View style={{ gap: 4 }}>
          <Text style={{ fontSize: 24, fontWeight: '800', color: '#f8fafc' }}>
            Welcome back, {profile?.full_name?.split(' ')[0] || 'Tulasi'}
          </Text>
          <Text style={{ fontSize: 14, color: '#94a3b8' }}>
            Resonira Technologies Sales Operations · {isAdmin ? 'Live Supabase Database View' : 'Account Executive View'}
          </Text>
        </View>

        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button
            title="📞 Dialer Companion"
            onPress={onNavigateDialer}
            variant="secondary"
            size="sm"
          />
          <Button
            title="Customers Workspace"
            onPress={() => onNavigateCustomers('')}
            variant="primary"
            size="sm"
          />
        </View>
      </View>

      {/* Top 4 KPI Cards - 100% REAL DATA & Fully Clickable */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
        {/* KPI 1: Active Leads */}
        <Card
          onPress={() => onNavigateCustomers('')}
          style={{
            flex: 1,
            minWidth: 220,
            gap: 8,
            borderWidth: 1,
            borderColor: '#1e293b',
          }}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 12, color: '#94a3b8', fontWeight: '700', textTransform: 'uppercase' }}>
              Active Business Leads
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Users size={18} color="#38bdf8" />
              <ArrowRight size={13} color="#64748b" />
            </View>
          </View>
          <Text style={{ fontSize: 30, fontWeight: '800', color: '#f8fafc' }}>
            {customersLoading ? '...' : totalLeads}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Badge label="In Supabase" variant="info" size="sm" />
              <Text style={{ fontSize: 12, color: '#64748b' }}>Live customer database</Text>
            </View>
            <Text style={{ fontSize: 11, color: '#38bdf8', fontWeight: '700' }}>Open Leads →</Text>
          </View>
        </Card>

        {/* KPI 2: Follow-ups Due */}
        <Card
          onPress={onNavigateFollowUps}
          style={{
            flex: 1,
            minWidth: 220,
            gap: 8,
            borderWidth: 1,
            borderColor: '#1e293b',
          }}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 12, color: '#94a3b8', fontWeight: '700', textTransform: 'uppercase' }}>
              Follow-ups Due
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <CalendarClock size={18} color="#f59e0b" />
              <ArrowRight size={13} color="#64748b" />
            </View>
          </View>
          <Text style={{ fontSize: 30, fontWeight: '800', color: '#f8fafc' }}>
            {customersLoading ? '...' : followUpLeads.length}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {urgentFollowUps > 0 ? (
                <Badge label={`${urgentFollowUps} Priority`} variant="warning" size="sm" />
              ) : (
                <Badge label="Scheduled" variant="neutral" size="sm" />
              )}
              <Text style={{ fontSize: 12, color: '#64748b' }}>Pending callbacks</Text>
            </View>
            <Text style={{ fontSize: 11, color: '#f59e0b', fontWeight: '700' }}>View Due →</Text>
          </View>
        </Card>

        {/* KPI 3: Calls Logged */}
        <Card
          onPress={onNavigateDialer}
          style={{
            flex: 1,
            minWidth: 220,
            gap: 8,
            borderWidth: 1,
            borderColor: '#1e293b',
          }}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 12, color: '#94a3b8', fontWeight: '700', textTransform: 'uppercase' }}>
              Total Calls Logged
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <PhoneCall size={18} color="#0d9488" />
              <ArrowRight size={13} color="#64748b" />
            </View>
          </View>
          <Text style={{ fontSize: 30, fontWeight: '800', color: '#f8fafc' }}>
            {calls.length}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {calls.length > 0 ? (
                <Badge label={`${connectRate}% Connected`} variant="success" size="sm" />
              ) : (
                <Badge label="Ready to Dial" variant="neutral" size="sm" />
              )}
              <Text style={{ fontSize: 12, color: '#64748b' }}>{callsToday} today</Text>
            </View>
            <Text style={{ fontSize: 11, color: '#2dd4bf', fontWeight: '700' }}>Open Dialer →</Text>
          </View>
        </Card>

        {/* KPI 4: Deals Converted */}
        <Card
          onPress={() => onNavigateCustomers('Converted')}
          style={{
            flex: 1,
            minWidth: 220,
            gap: 8,
            borderWidth: 1,
            borderColor: '#1e293b',
          }}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 12, color: '#94a3b8', fontWeight: '700', textTransform: 'uppercase' }}>
              Deals Converted
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <TrendingUp size={18} color="#10b981" />
              <ArrowRight size={13} color="#64748b" />
            </View>
          </View>
          <Text style={{ fontSize: 30, fontWeight: '800', color: '#10b981' }}>
            {dealsConvertedCount}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Badge label="Converted Deals" variant="success" size="sm" />
              <Text style={{ fontSize: 12, color: '#64748b' }}>Won customers</Text>
            </View>
            <Text style={{ fontSize: 11, color: '#10b981', fontWeight: '700' }}>Customers →</Text>
          </View>
        </Card>
      </View>

      {/* 2 Grid Boxes: Called People vs Not Called People */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
        {/* Grid Box 1: Called People */}
        <Card
          onPress={() => onNavigateCustomers('', '', 'called')}
          style={{
            flex: 1,
            minWidth: 260,
            gap: 10,
            borderWidth: 1,
            borderColor: 'rgba(16, 185, 129, 0.35)',
            backgroundColor: '#0d1926',
          }}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: 'rgba(16, 185, 129, 0.16)', alignItems: 'center', justifyContent: 'center' }}>
                <PhoneCall size={16} color="#10b981" />
              </View>
              <View>
                <Text style={{ fontSize: 13, fontWeight: '800', color: '#f8fafc', textTransform: 'uppercase' }}>
                  Called People
                </Text>
                <Text style={{ fontSize: 11, color: '#94a3b8' }}>
                  Leads with at least 1 logged call
                </Text>
              </View>
            </View>
            <ArrowRight size={15} color="#10b981" />
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
            <Text style={{ fontSize: 32, fontWeight: '800', color: '#10b981' }}>
              {customersLoading ? '...' : calledPeopleCount}
            </Text>
            <Badge label={`${calledPercent}% of ${totalLeads}`} variant="success" size="sm" />
          </View>

          <View style={{ height: 6, backgroundColor: '#1e293b', borderRadius: 3, overflow: 'hidden' }}>
            <View style={{ height: '100%', width: `${calledPercent}%`, backgroundColor: '#10b981', borderRadius: 3 }} />
          </View>

          <Text style={{ fontSize: 11, color: '#34d399', fontWeight: '700' }}>
            View Called People →
          </Text>
        </Card>

        {/* Grid Box 2: Not Called People */}
        <Card
          onPress={() => onNavigateCustomers('', '', 'not_called')}
          style={{
            flex: 1,
            minWidth: 260,
            gap: 10,
            borderWidth: 1,
            borderColor: 'rgba(245, 158, 11, 0.35)',
            backgroundColor: '#0d1926',
          }}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: 'rgba(245, 158, 11, 0.16)', alignItems: 'center', justifyContent: 'center' }}>
                <PhoneOff size={16} color="#f59e0b" />
              </View>
              <View>
                <Text style={{ fontSize: 13, fontWeight: '800', color: '#f8fafc', textTransform: 'uppercase' }}>
                  Not Called People
                </Text>
                <Text style={{ fontSize: 11, color: '#94a3b8' }}>
                  Pending leads not yet called in CRM
                </Text>
              </View>
            </View>
            <ArrowRight size={15} color="#f59e0b" />
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
            <Text style={{ fontSize: 32, fontWeight: '800', color: '#fbbf24' }}>
              {customersLoading ? '...' : notCalledPeopleCount}
            </Text>
            <Badge label={`${notCalledPercent}% of ${totalLeads}`} variant="warning" size="sm" />
          </View>

          <View style={{ height: 6, backgroundColor: '#1e293b', borderRadius: 3, overflow: 'hidden' }}>
            <View style={{ height: '100%', width: `${notCalledPercent}%`, backgroundColor: '#f59e0b', borderRadius: 3 }} />
          </View>

          <Text style={{ fontSize: 11, color: '#fbbf24', fontWeight: '700' }}>
            Open Not Called Queue →
          </Text>
        </Card>
      </View>

      {/* Main Grid: Disposition Breakdown & Quick Access */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 20 }}>
        {/* Real Lead Temperature & Pipeline Breakdown */}
        <Card style={{ flex: 2, minWidth: 340, gap: 16 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View>
              <Text style={{ fontSize: 16, fontWeight: '700', color: '#f8fafc' }}>
                Lead Temperature Pipeline
              </Text>
              <Text style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>
                Live distribution across {totalLeads} customer leads in your database
              </Text>
            </View>
            <Badge label="Real Data" variant="purple" size="sm" />
          </View>

          <View style={{ gap: 14 }}>
            {[
              {
                label: 'Hot Leads',
                count: leadDistribution.hot,
                percent: totalLeads > 0 ? Math.round((leadDistribution.hot / totalLeads) * 100) : 0,
                color: '#ef4444',
                icon: Flame,
                action: () => onNavigateCustomers(''),
              },
              {
                label: 'Interested Leads',
                count: leadDistribution.interested,
                percent: totalLeads > 0 ? Math.round((leadDistribution.interested / totalLeads) * 100) : 0,
                color: '#14b8a6',
                icon: Sparkles,
                action: () => onNavigateCustomers('Interested'),
              },
              {
                label: 'Warm Leads / Follow-up',
                count: leadDistribution.warm,
                percent: totalLeads > 0 ? Math.round((leadDistribution.warm / totalLeads) * 100) : 0,
                color: '#f59e0b',
                icon: Clock,
                action: onNavigateFollowUps,
              },
              {
                label: 'Cold / Unqualified Leads',
                count: leadDistribution.cold,
                percent: totalLeads > 0 ? Math.round((leadDistribution.cold / totalLeads) * 100) : 0,
                color: '#64748b',
                icon: Users,
                action: () => onNavigateCustomers('Lost'),
              },
              {
                label: 'New / Other Inquiries',
                count: leadDistribution.other,
                percent: totalLeads > 0 ? Math.round((leadDistribution.other / totalLeads) * 100) : 0,
                color: '#38bdf8',
                icon: CheckCircle,
                action: () => onNavigateCustomers('New'),
              },
            ].map((item) => (
              <Pressable
                key={item.label}
                onPress={item.action}
                style={({ pressed }) => [
                  { gap: 6, padding: 6, borderRadius: 8 },
                  { cursor: 'pointer' } as any,
                  pressed && { backgroundColor: 'rgba(255,255,255,0.05)' },
                ]}
              >
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: item.color }} />
                    <Text style={{ fontSize: 13, color: '#e2e8f0', fontWeight: '600' }}>
                      {item.label}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={{ fontSize: 13, color: '#94a3b8', fontWeight: '700' }}>
                      {item.count} <Text style={{ color: '#64748b', fontWeight: '400' }}>({item.percent}%)</Text>
                    </Text>
                    <ArrowRight size={12} color="#64748b" />
                  </View>
                </View>
                <View style={{ height: 6, backgroundColor: '#1e293b', borderRadius: 3, overflow: 'hidden' }}>
                  <View
                    style={{
                      height: '100%',
                      width: `${item.percent}%`,
                      backgroundColor: item.color,
                      borderRadius: 3,
                    }}
                  />
                </View>
              </Pressable>
            ))}
          </View>
        </Card>

        {/* Remote Calling Action Card */}
        <Card style={{ flex: 1, minWidth: 280, gap: 14, borderColor: 'rgba(13, 148, 136, 0.4)' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: 'rgba(13, 148, 136, 0.2)', alignItems: 'center', justifyContent: 'center' }}>
              <Smartphone size={20} color="#2dd4bf" />
            </View>
            <View>
              <Text style={{ fontSize: 15, fontWeight: '700', color: '#f8fafc' }}>
                Remote Calling Flow
              </Text>
              <Text style={{ fontSize: 11, color: '#2dd4bf', fontWeight: '600' }}>
                Desktop Trigger → Mobile Phone
              </Text>
            </View>
          </View>

          <Text style={{ fontSize: 13, color: '#94a3b8', lineHeight: 20 }}>
            Outbound calls are initiated from your desktop with 1 click. Your paired phone dials automatically and logs durations and dispositions to Supabase.
          </Text>

          <View style={{ gap: 8, borderTopWidth: 1, borderTopColor: '#1e293b', paddingTop: 12 }}>
            <Pressable
              onPress={() => onNavigateCustomers('')}
              style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6, cursor: 'pointer' } as any}
            >
              <Text style={{ fontSize: 13, color: '#2dd4bf', fontWeight: '600' }}>
                Open Customer Directory ({totalLeads})
              </Text>
              <ArrowRight size={14} color="#2dd4bf" />
            </Pressable>
            <Pressable
              onPress={onNavigateFollowUps}
              style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6, cursor: 'pointer' } as any}
            >
              <Text style={{ fontSize: 13, color: '#f59e0b', fontWeight: '600' }}>
                Review Follow-ups Due ({followUpLeads.length})
              </Text>
              <ArrowRight size={14} color="#f59e0b" />
            </Pressable>
          </View>
        </Card>
      </View>

      {/* Normalized Customer Disposition Lists (All 9 Outcomes with Multi-Membership Counts) */}
      <Card style={{ gap: 14 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <View>
            <Text style={{ fontSize: 16, fontWeight: '700', color: '#f8fafc' }}>
              Customer Call Outcome Lists
            </Text>
            <Text style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>
              Multi-select memberships preserved across calls — click any outcome list to filter Customers
            </Text>
          </View>
          <Badge label="Multi-List Routing" variant="info" size="sm" />
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {ALL_CALL_DISPOSITIONS.map((disp) => {
            const count = customersByDisposition[disp]?.size || 0;
            const label = disp === 'Call Back Later' ? 'Follow-ups / Call Back Later' : disp;
            const color =
              disp === 'Connected' || disp === 'Converted'
                ? '#10b981'
                : disp === 'Interested'
                ? '#14b8a6'
                : disp === 'Call Back Later'
                ? '#f59e0b'
                : disp === 'Busy'
                ? '#f97316'
                : disp === 'Wrong Number'
                ? '#8b5cf6'
                : '#ef4444';
            return (
              <Pressable
                key={disp}
                onPress={() => onNavigateCustomers('', disp)}
                style={({ pressed }) => [
                  {
                    minWidth: 160,
                    flex: 1,
                    backgroundColor: '#0d1724',
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: count > 0 ? `${color}55` : '#1e293b',
                    padding: 12,
                    gap: 4,
                  },
                  { cursor: 'pointer' } as any,
                  pressed && { backgroundColor: '#162438' },
                ]}
              >
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
                  <ArrowRight size={12} color="#64748b" />
                </View>
                <Text style={{ fontSize: 22, fontWeight: '800', color: '#f8fafc' }}>{count}</Text>
                <Text style={{ fontSize: 12, fontWeight: '600', color: '#cbd5e1' }} numberOfLines={1}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </Card>

      {/* Admin View: Team Performance Scoreboard (100% REAL DATA) */}
      {isAdmin && (
        <Card style={{ gap: 16 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View>
              <Text style={{ fontSize: 16, fontWeight: '700', color: '#f8fafc' }}>
                Sales Operations Scoreboard
              </Text>
              <Text style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>
                Live activity and conversion attribution from Supabase (Click any metric to open module)
              </Text>
            </View>
            <Badge label="Live Activity" variant="success" size="sm" />
          </View>

          <View style={{ gap: 12 }}>
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                backgroundColor: '#0d1724',
                borderRadius: 10,
                padding: 16,
                borderWidth: 1,
                borderColor: '#1e293b',
                flexWrap: 'wrap',
                gap: 12,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: '#1e293b', alignItems: 'center', justifyContent: 'center' }}>
                  <User size={20} color="#38bdf8" />
                </View>
                <View>
                  <Text style={{ fontSize: 15, fontWeight: '700', color: '#f8fafc' }}>
                    {profile?.full_name || 'Tulasi Thakur'}
                  </Text>
                  <Text style={{ fontSize: 12, color: '#64748b' }}>
                    Admin & Sales Operations Head · {profile?.email || 'tulasitakur05@gmail.com'}
                  </Text>
                </View>
              </View>

              <View style={{ flexDirection: 'row', gap: 20, alignItems: 'center', flexWrap: 'wrap' }}>
                <Pressable
                  onPress={() => onNavigateCustomers('')}
                  style={({ pressed }) => [
                    { alignItems: 'center', padding: 8, borderRadius: 8 },
                    { cursor: 'pointer' } as any,
                    pressed && { backgroundColor: 'rgba(255,255,255,0.06)' },
                  ]}
                >
                  <Text style={{ fontSize: 11, color: '#64748b', textTransform: 'uppercase', fontWeight: '600' }}>Total Leads</Text>
                  <Text style={{ fontSize: 16, fontWeight: '700', color: '#f8fafc' }}>{totalLeads} →</Text>
                </Pressable>

                <Pressable
                  onPress={onNavigateDialer}
                  style={({ pressed }) => [
                    { alignItems: 'center', padding: 8, borderRadius: 8 },
                    { cursor: 'pointer' } as any,
                    pressed && { backgroundColor: 'rgba(255,255,255,0.06)' },
                  ]}
                >
                  <Text style={{ fontSize: 11, color: '#64748b', textTransform: 'uppercase', fontWeight: '600' }}>Calls Logged</Text>
                  <Text style={{ fontSize: 16, fontWeight: '700', color: '#0d9488' }}>{calls.length} →</Text>
                </Pressable>

                <Pressable
                  onPress={onNavigateFollowUps}
                  style={({ pressed }) => [
                    { alignItems: 'center', padding: 8, borderRadius: 8 },
                    { cursor: 'pointer' } as any,
                    pressed && { backgroundColor: 'rgba(255,255,255,0.06)' },
                  ]}
                >
                  <Text style={{ fontSize: 11, color: '#64748b', textTransform: 'uppercase', fontWeight: '600' }}>Follow-ups</Text>
                  <Text style={{ fontSize: 16, fontWeight: '700', color: '#f59e0b' }}>{followUpLeads.length} →</Text>
                </Pressable>

                <Pressable
                  onPress={() => onNavigateCustomers('Converted')}
                  style={({ pressed }) => [
                    { alignItems: 'center', padding: 8, borderRadius: 8 },
                    { cursor: 'pointer' } as any,
                    pressed && { backgroundColor: 'rgba(255,255,255,0.06)' },
                  ]}
                >
                  <Text style={{ fontSize: 11, color: '#64748b', textTransform: 'uppercase', fontWeight: '600' }}>Conversions</Text>
                  <Text style={{ fontSize: 16, fontWeight: '700', color: '#10b981' }}>{dealsConvertedCount} →</Text>
                </Pressable>

                <Pressable
                  onPress={() => onNavigateCustomers('Converted')}
                  style={({ pressed }) => [
                    { alignItems: 'flex-end', padding: 8, borderRadius: 8 },
                    { cursor: 'pointer' } as any,
                    pressed && { backgroundColor: 'rgba(255,255,255,0.06)' },
                  ]}
                >
                  <Text style={{ fontSize: 11, color: '#64748b', textTransform: 'uppercase', fontWeight: '600' }}>Conversion Rate</Text>
                  <Text style={{ fontSize: 16, fontWeight: '800', color: '#2dd4bf' }}>{conversionRateDisplay} →</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Card>
      )}
    </ScrollView>
  );
};
