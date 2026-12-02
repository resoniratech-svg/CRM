// ==============================================================================
// Resonira CRM: Imported Batch File Data Viewer
// Displays all imported rows inside an Import History batch (e.g. Leads Sheet.xlsx)
// ==============================================================================

import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  FlatList,
  Pressable,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import {
  FileSpreadsheet,
  Search,
  X,
  ArrowLeft,
  RotateCcw,
  PhoneCall,
} from 'lucide-react-native';
import { Customer, ImportBatch } from '@/lib/supabase/types';
import { Badge, getStatusBadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';

interface ImportBatchViewerProps {
  batch: ImportBatch & { status?: string };
  rows: Customer[];
  isLoading: boolean;
  isDesktop: boolean;
  onBack?: () => void;
  onSelectCustomer: (customer: Customer) => void;
  onRollback?: (batchId: string) => void;
}

export const ImportBatchViewer: React.FC<ImportBatchViewerProps> = ({
  batch,
  rows,
  isLoading,
  isDesktop,
  onBack,
  onSelectCustomer,
  onRollback,
}) => {
  const [query, setQuery] = useState('');

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        (r.name || '').toLowerCase().includes(q) ||
        (r.type_of_business || r.business_name || '').toLowerCase().includes(q) ||
        (r.contact_no || r.primary_phone || '').toLowerCase().includes(q) ||
        (r.remarks || '').toLowerCase().includes(q) ||
        (r.status || '').toLowerCase().includes(q) ||
        (r.lead || r.lead_temperature || '').toLowerCase().includes(q)
    );
  }, [rows, query]);

  return (
    <View style={{ flex: 1, backgroundColor: '#0f172a' }}>
      {/* Header */}
      <View
        style={{
          padding: 16,
          borderBottomWidth: 1,
          borderBottomColor: '#1e293b',
          backgroundColor: '#0d1724',
          gap: 12,
        }}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 200 }}>
            {onBack && (
              <Pressable
                onPress={onBack}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  paddingVertical: 6,
                  paddingHorizontal: 10,
                  borderRadius: 8,
                  backgroundColor: '#1e293b',
                  borderWidth: 1,
                  borderColor: '#334155',
                }}
              >
                <ArrowLeft size={14} color="#cbd5e1" />
                {!isDesktop && (
                  <Text style={{ fontSize: 12, color: '#cbd5e1', fontWeight: '600' }}>Back</Text>
                )}
              </Pressable>
            )}
            <View style={{ width: 36, height: 36, borderRadius: 9, backgroundColor: 'rgba(13, 148, 136, 0.15)', alignItems: 'center', justifyContent: 'center' }}>
              <FileSpreadsheet size={18} color="#2dd4bf" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: '#f8fafc' }} numberOfLines={1}>
                {batch.file_name}
              </Text>
              <Text style={{ fontSize: 12, color: '#94a3b8' }}>
                {rows.length > 0
                  ? `Showing ${filteredRows.length} of ${rows.length} active record(s)`
                  : `${batch.imported_count || batch.total_rows || 0} row(s) recorded`}
                {' · '}
                {new Date(batch.created_at).toLocaleDateString('en-GB', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </Text>
            </View>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Badge
              label={batch.status === 'rolled_back' ? 'Reverted' : 'Active'}
              variant={batch.status === 'rolled_back' ? 'neutral' : 'success'}
              size="sm"
            />
            {batch.status !== 'rolled_back' && onRollback && (
              <Pressable
                onPress={() => onRollback(batch.id)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  paddingVertical: 6,
                  paddingHorizontal: 10,
                  borderRadius: 8,
                  backgroundColor: 'rgba(239, 68, 68, 0.12)',
                  borderWidth: 1,
                  borderColor: 'rgba(239, 68, 68, 0.3)',
                }}
              >
                <RotateCcw size={12} color="#f87171" />
                <Text style={{ fontSize: 12, color: '#f87171', fontWeight: '600' }}>Undo / Revert</Text>
              </Pressable>
            )}
          </View>
        </View>

        {/* Search inside batch */}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: '#1e293b',
            borderRadius: 8,
            paddingHorizontal: 10,
            borderWidth: 1,
            borderColor: '#334155',
          }}
        >
          <Search size={14} color="#64748b" />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={`Search rows inside ${batch.file_name}...`}
            placeholderTextColor="#64748b"
            style={{
              flex: 1,
              paddingVertical: 8,
              paddingHorizontal: 8,
              color: '#f8fafc',
              fontSize: 13,
            }}
          />
          {query.length > 0 && (
            <Pressable onPress={() => setQuery('')}>
              <X size={14} color="#64748b" />
            </Pressable>
          )}
        </View>
      </View>

      {/* Body */}
      {isLoading ? (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: 10 }}>
          <ActivityIndicator size="large" color="#0d9488" />
          <Text style={{ fontSize: 13, color: '#94a3b8' }}>Loading spreadsheet rows...</Text>
        </View>
      ) : filteredRows.length === 0 ? (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 28, gap: 10 }}>
          <FileSpreadsheet size={40} color="#334155" />
          <Text style={{ fontSize: 15, fontWeight: '700', color: '#cbd5e1', textAlign: 'center' }}>
            {batch.status === 'rolled_back'
              ? 'This import batch was reverted'
              : query
              ? 'No matching rows in this file'
              : 'No active customer rows linked to this file'}
          </Text>
          <Text style={{ fontSize: 12, color: '#64748b', textAlign: 'center', maxWidth: 340 }}>
            {query
              ? 'Try clearing the search box above.'
              : 'Rows may have been deleted, reverted, or imported without batch tracking.'}
          </Text>
          {query ? (
            <Button title="Clear Search" size="sm" variant="outline" onPress={() => setQuery('')} />
          ) : null}
        </View>
      ) : isDesktop ? (
        <ScrollView horizontal style={{ flex: 1 }} contentContainerStyle={{ minWidth: '100%' }}>
          <View style={{ flex: 1, minWidth: 940 }}>
            <View
              style={{
                flexDirection: 'row',
                backgroundColor: '#090d16',
                borderBottomWidth: 1,
                borderBottomColor: '#1e293b',
                paddingVertical: 10,
                paddingHorizontal: 14,
              }}
            >
              <Text style={{ width: 44, fontSize: 11, fontWeight: '700', color: '#64748b' }}>#</Text>
              <Text style={{ width: 170, fontSize: 11, fontWeight: '700', color: '#64748b' }}>NAME</Text>
              <Text style={{ width: 170, fontSize: 11, fontWeight: '700', color: '#64748b' }}>TYPE OF BUSINESS</Text>
              <Text style={{ width: 135, fontSize: 11, fontWeight: '700', color: '#64748b' }}>CONTACT NO</Text>
              <Text style={{ width: 110, fontSize: 11, fontWeight: '700', color: '#64748b' }}>STATUS</Text>
              <Text style={{ width: 85, fontSize: 11, fontWeight: '700', color: '#64748b' }}>LEAD</Text>
              <Text style={{ width: 115, fontSize: 11, fontWeight: '700', color: '#64748b' }}>CONTACTED DATE</Text>
              <Text style={{ flex: 1, minWidth: 160, fontSize: 11, fontWeight: '700', color: '#64748b' }}>REMARKS</Text>
            </View>
            <FlatList
              data={filteredRows}
              keyExtractor={(item) => item.id}
              renderItem={({ item, index }) => (
                <Pressable
                  onPress={() => onSelectCustomer(item)}
                  style={({ pressed }) => [
                    {
                      flexDirection: 'row',
                      alignItems: 'center',
                      borderBottomWidth: 1,
                      borderBottomColor: '#1e293b',
                      paddingVertical: 10,
                      paddingHorizontal: 14,
                      backgroundColor: pressed ? '#162438' : 'transparent',
                    },
                    { cursor: 'pointer' } as any,
                  ]}
                >
                  <Text style={{ width: 44, fontSize: 12, color: '#64748b' }}>{index + 1}</Text>
                  <Text style={{ width: 170, fontSize: 13, fontWeight: '600', color: '#f8fafc', paddingRight: 8 }} numberOfLines={1}>
                    {item.name}
                  </Text>
                  <Text style={{ width: 170, fontSize: 12, color: '#2dd4bf', paddingRight: 8 }} numberOfLines={1}>
                    {item.type_of_business || item.business_name || '—'}
                  </Text>
                  <Text style={{ width: 135, fontSize: 12, color: '#e2e8f0', fontFamily: 'monospace' }}>
                    {item.contact_no || item.primary_phone || '—'}
                  </Text>
                  <View style={{ width: 110, paddingRight: 8 }}>
                    <Badge label={item.status} variant={getStatusBadgeVariant(item.status)} size="sm" />
                  </View>
                  <Text style={{ width: 85, fontSize: 12, color: '#fbbf24' }} numberOfLines={1}>
                    {item.lead || item.lead_temperature || '—'}
                  </Text>
                  <Text style={{ width: 115, fontSize: 12, color: '#94a3b8' }} numberOfLines={1}>
                    {item.contacted_date || '—'}
                  </Text>
                  <Text style={{ flex: 1, minWidth: 160, fontSize: 12, color: '#94a3b8' }} numberOfLines={1}>
                    {item.remarks || '—'}
                  </Text>
                </Pressable>
              )}
            />
          </View>
        </ScrollView>
      ) : (
        <FlatList
          data={filteredRows}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ padding: 12, gap: 8 }}
          renderItem={({ item, index }) => (
            <Pressable
              onPress={() => onSelectCustomer(item)}
              style={{
                backgroundColor: '#1e293b',
                borderRadius: 10,
                borderWidth: 1,
                borderColor: '#334155',
                padding: 12,
                gap: 6,
              }}
            >
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <Text style={{ fontSize: 14, fontWeight: '700', color: '#f8fafc', flex: 1 }} numberOfLines={1}>
                  #{index + 1} · {item.name}
                </Text>
                <Badge label={item.status} variant={getStatusBadgeVariant(item.status)} size="sm" />
              </View>
              <Text style={{ fontSize: 12, color: '#2dd4bf', fontWeight: '600' }} numberOfLines={1}>
                {item.type_of_business || item.business_name || 'General Business'}
              </Text>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 12, color: '#e2e8f0', fontFamily: 'monospace' }}>
                  {item.contact_no || item.primary_phone}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <PhoneCall size={12} color="#38bdf8" />
                  <Text style={{ fontSize: 11, color: '#38bdf8', fontWeight: '600' }}>Open Profile →</Text>
                </View>
              </View>
              {item.remarks ? (
                <Text style={{ fontSize: 11, color: '#94a3b8' }} numberOfLines={1}>
                  {item.remarks}
                </Text>
              ) : null}
            </Pressable>
          )}
        />
      )}
    </View>
  );
};
