// ==============================================================================
// Resonira CRM: Customer Card (list item)
// Client: Resonira Technologies (info@resonira.com | 9154289324)
// ==============================================================================

import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { Phone, MapPin, Building2, Clock } from 'lucide-react-native';
import { Customer, CallDisposition } from '@/lib/supabase/types';
import { Badge, getStatusBadgeVariant } from '@/components/ui/Badge';

interface CustomerCardProps {
  customer: Customer;
  dispositions?: CallDisposition[];
  isCalled?: boolean;
  onPress: () => void;
  selected?: boolean;
}

function timeAgo(dateStr: string) {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export const CustomerCard: React.FC<CustomerCardProps> = ({ customer, dispositions = [], isCalled, onPress, selected }) => {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({
        backgroundColor: selected ? '#132033' : pressed ? '#1a2d44' : '#1e293b',
        borderRadius: 10,
        borderWidth: 1,
        borderColor: selected ? '#0d9488' : '#334155',
        borderLeftWidth: selected ? 3 : 1,
        padding: 14,
        gap: 8,
        marginBottom: 8,
      })}
    >
      {/* Top Row: Name + Status + Lead */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <Text style={{ fontSize: 15, fontWeight: '700', color: '#f8fafc', flex: 1, marginRight: 8 }} numberOfLines={1}>
          {customer.name}
        </Text>
        <View style={{ flexDirection: 'row', gap: 4, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          {typeof isCalled === 'boolean' && (
            <Badge
              label={isCalled ? 'Called' : 'Not Called'}
              variant={isCalled ? 'success' : 'warning'}
              size="sm"
            />
          )}
          {(customer.lead || customer.lead_temperature) ? (
            <Badge
              label={customer.lead || customer.lead_temperature!}
              variant={(customer.lead || customer.lead_temperature) === 'Hot' ? 'danger' : (customer.lead || customer.lead_temperature) === 'Cold' ? 'neutral' : 'warning'}
              size="sm"
            />
          ) : null}
          <Badge label={customer.status} variant={getStatusBadgeVariant(customer.status)} size="sm" />
        </View>
      </View>

      {/* Type of business (if present) */}
      {(customer.type_of_business || customer.business_name) ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <Building2 size={12} color="#2dd4bf" />
          <Text style={{ fontSize: 12, fontWeight: '600', color: '#2dd4bf' }} numberOfLines={1}>
            {customer.type_of_business || customer.business_name}
          </Text>
        </View>
      ) : null}

      {/* Remarks if available */}
      {customer.remarks ? (
        <Text style={{ fontSize: 11, color: '#94a3b8', fontStyle: 'italic' }} numberOfLines={1}>
          "{customer.remarks}"
        </Text>
      ) : null}

      {/* Active List Memberships (multi-select call outcomes) */}
      {dispositions.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
          {dispositions.map((disp) => (
            <Badge
              key={disp}
              label={disp}
              variant={
                disp === 'Converted' || disp === 'Connected'
                  ? 'success'
                  : disp === 'Interested'
                  ? 'info'
                  : disp === 'Call Back Later'
                  ? 'warning'
                  : disp === 'Not Interested' || disp === 'Not Reachable' || disp === 'Wrong Number'
                  ? 'danger'
                  : 'neutral'
              }
              size="sm"
            />
          ))}
        </View>
      )}

      {/* Contact no & Contacted Date */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <Phone size={12} color="#0d9488" />
          <Text style={{ fontSize: 12, color: '#e2e8f0', fontFamily: 'monospace', fontWeight: '500' }}>
            {customer.contact_no || customer.primary_phone}
          </Text>
        </View>
        {customer.contacted_date ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Clock size={11} color="#64748b" />
            <Text style={{ fontSize: 11, color: '#94a3b8' }}>{customer.contacted_date}</Text>
          </View>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Clock size={10} color="#475569" />
            <Text style={{ fontSize: 10, color: '#475569' }}>{timeAgo(customer.updated_at)}</Text>
          </View>
        )}
      </View>
    </Pressable>
  );
};
