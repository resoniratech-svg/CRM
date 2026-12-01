// ==============================================================================
// Resonira CRM: Customer Directory Split-View (Desktop) + Stack (Mobile)
// ==============================================================================

import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  View, Text, FlatList, Pressable, useWindowDimensions,
  TextInput, ScrollView, ActivityIndicator, Platform
} from 'react-native';
import {
  Search, X, Filter, Plus, Users, RefreshCw,
  FileSpreadsheet, History, RotateCcw, UploadCloud, CheckCircle2
} from 'lucide-react-native';
import { useAuth } from '@/features/auth/AuthContext';
import {
  useCustomers,
  useDeleteCustomer,
  useImportBatches,
  useCustomerDispositions,
  buildDispositionMemberships,
  ALL_CALL_DISPOSITIONS,
  CustomerFilters,
} from '@/features/customers/useCustomers';
import { CustomerCard } from '@/components/customers/CustomerCard';
import { CustomerDetailPanel } from '@/components/customers/CustomerDetailPanel';
import { CustomerFormModal } from '@/components/customers/CustomerFormModal';
import { CustomerImportModal } from '@/components/import/CustomerImportModal';
import { rollbackImportBatch } from '@/lib/import/importEngine';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { CustomerListSkeleton } from '@/components/ui/Skeleton';
import { Customer, CustomerStatus, CallDisposition } from '@/lib/supabase/types';

const STATUS_FILTERS: (CustomerStatus | '')[] = ['', 'New', 'Interested', 'Follow-up', 'Converted', 'Lost', 'Contacted'];
const STATUS_LABELS: Record<string, string> = {
  '': 'All',
  New: 'New',
  Interested: 'Interested',
  'Follow-up': 'Follow-up',
  Converted: 'Converted',
  Lost: 'Lost',
  Contacted: 'Contacted',
};

interface Props {
  showNewCustomerModal?: boolean;
  onNewCustomerModalClosed?: () => void;
  showImportModalProp?: boolean;
  onImportModalClosed?: () => void;
  initialStatusFilter?: CustomerStatus | '';
  initialDispositionFilter?: CallDisposition | '';
  initialCustomerId?: string | null;
  onCallRequest?: (customer: Customer) => void;
}

export default function CustomersScreen({
  showNewCustomerModal,
  onNewCustomerModalClosed,
  showImportModalProp,
  onImportModalClosed,
  initialStatusFilter,
  initialDispositionFilter,
  initialCustomerId,
  onCallRequest,
}: Props) {
  const { profile, isAdmin } = useAuth();
  const { width } = useWindowDimensions();
  const isDesktop = width >= 1024;

  const [columnTab, setColumnTab] = useState<'customers' | 'history'>('customers');
  const [showImportModal, setShowImportModal] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<CustomerStatus | ''>('');
  const [dispositionFilter, setDispositionFilter] = useState<CallDisposition | ''>('');
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [deleteConfirmCustomer, setDeleteConfirmCustomer] = useState<Customer | null>(null);
  const searchInputRef = useRef<TextInput>(null);

  const deleteCustomerMutation = useDeleteCustomer();
  const { data: batches = [], refetch: refetchBatches } = useImportBatches();
  const { showToast } = useToast();

  const handleEditCustomer = useCallback((c: Customer) => {
    setEditingCustomer(c);
    setShowFormModal(true);
  }, []);

  const handleDeletePrompt = useCallback((c: Customer) => {
    setDeleteConfirmCustomer(c);
  }, []);

  const handleConfirmDelete = async () => {
    if (!deleteConfirmCustomer) return;
    try {
      await deleteCustomerMutation.mutateAsync(deleteConfirmCustomer.id);
      showToast('success', 'Customer Deleted', `${deleteConfirmCustomer.name} was removed.`);
      if (selectedCustomer?.id === deleteConfirmCustomer.id) {
        setSelectedCustomer(null);
      }
      setDeleteConfirmCustomer(null);
    } catch (err: any) {
      showToast('error', 'Delete Failed', err.message);
    }
  };

  const handleRollbackBatch = async (batchId: string) => {
    try {
      const res = await rollbackImportBatch(batchId);
      if (res.success) {
        showToast('success', 'Batch Reverted', `Removed imported leads.`);
        refetch();
        refetchBatches();
      } else {
        showToast('error', 'Revert Failed', 'Could not rollback batch.');
      }
    } catch (e: any) {
      showToast('error', 'Revert Error', e.message);
    }
  };

  // Debounce search
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  // Open form modal from parent
  useEffect(() => {
    if (showNewCustomerModal) { setEditingCustomer(null); setShowFormModal(true); }
  }, [showNewCustomerModal]);

  // Open import modal from parent
  useEffect(() => {
    if (showImportModalProp) setShowImportModal(true);
  }, [showImportModalProp]);

  // Sync requested initial filter (e.g. clicking Interested or Disposition List on Dashboard)
  useEffect(() => {
    if (initialStatusFilter !== undefined) {
      setStatusFilter(initialStatusFilter);
    }
  }, [initialStatusFilter]);

  useEffect(() => {
    if (initialDispositionFilter !== undefined) {
      setDispositionFilter(initialDispositionFilter);
    }
  }, [initialDispositionFilter]);

  const filters: CustomerFilters = { search: debouncedSearch, status: statusFilter };
  const { data: rawCustomers = [], isLoading, error, refetch } = useCustomers(filters, profile?.id || '', isAdmin);
  const { data: allCustomerDispositions = [] } = useCustomerDispositions(Boolean(profile));

  const { customersByDisposition, dispositionsByCustomer } = React.useMemo(
    () => buildDispositionMemberships(rawCustomers, allCustomerDispositions),
    [rawCustomers, allCustomerDispositions]
  );

  const customers = React.useMemo(() => {
    if (!dispositionFilter) return rawCustomers;
    const memberIds = customersByDisposition[dispositionFilter];
    return rawCustomers.filter((c) => memberIds?.has(c.id));
  }, [rawCustomers, dispositionFilter, customersByDisposition]);

  const liveSelectedCustomer = React.useMemo(() => {
    if (!selectedCustomer) return null;
    return customers.find((c) => c.id === selectedCustomer.id) || selectedCustomer;
  }, [customers, selectedCustomer]);

  // Auto-select requested customer (from email deep-link) or first on desktop
  useEffect(() => {
    if (customers.length === 0) return;
    if (initialCustomerId) {
      const target = customers.find((c) => c.id === initialCustomerId);
      if (target) {
        setSelectedCustomer(target);
        return;
      }
    }
    if (isDesktop && !selectedCustomer) {
      setSelectedCustomer(customers[0]);
    }
  }, [customers, isDesktop, initialCustomerId]);

  // Desktop keyboard shortcuts
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
      if (e.key === 'n' || e.key === 'N') {
        if (document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
          setEditingCustomer(null);
          setShowFormModal(true);
        }
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const handleSelectCustomer = (c: Customer) => setSelectedCustomer(c);
  const handleCallRequest = (c: Customer) => onCallRequest?.(c);

  // ── List Pane (always visible on desktop, only view on mobile if no detail selected) ──
  const listPane = (
    <View
      style={
        isDesktop
          ? {
              width: 380,
              minWidth: 380,
              maxWidth: 380,
              flexShrink: 0,
              flexGrow: 0,
              backgroundColor: '#0d1724',
              borderRightWidth: 1,
              borderRightColor: '#1e293b',
              height: '100%',
            }
          : {
              flex: 1,
              width: '100%',
              backgroundColor: '#0d1724',
            }
      }
    >
      {/* Top Toggle: Customers (X) vs Import History (Y) */}
      <View style={{ flexDirection: 'row', paddingHorizontal: 16, paddingTop: 14, gap: 6, borderBottomWidth: 1, borderBottomColor: '#1e293b', paddingBottom: 10 }}>
        <Pressable
          onPress={() => setColumnTab('customers')}
          style={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            paddingVertical: 7,
            borderRadius: 8,
            backgroundColor: columnTab === 'customers' ? '#1e293b' : 'transparent',
            borderWidth: 1,
            borderColor: columnTab === 'customers' ? '#0d9488' : 'transparent',
          }}
        >
          <Users size={14} color={columnTab === 'customers' ? '#2dd4bf' : '#64748b'} />
          <Text style={{ fontSize: 12, fontWeight: '700', color: columnTab === 'customers' ? '#f8fafc' : '#64748b' }}>
            Customers ({customers.length})
          </Text>
        </Pressable>
        <Pressable
          onPress={() => setColumnTab('history')}
          style={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            paddingVertical: 7,
            borderRadius: 8,
            backgroundColor: columnTab === 'history' ? '#1e293b' : 'transparent',
            borderWidth: 1,
            borderColor: columnTab === 'history' ? '#0d9488' : 'transparent',
          }}
        >
          <History size={14} color={columnTab === 'history' ? '#2dd4bf' : '#64748b'} />
          <Text style={{ fontSize: 12, fontWeight: '700', color: columnTab === 'history' ? '#2dd4bf' : '#64748b' }}>
            Import History ({batches.length})
          </Text>
        </Pressable>
      </View>

      {/* Header controls for active tab */}
      {columnTab === 'customers' ? (
        <View style={{ padding: 14, gap: 10, borderBottomWidth: 1, borderBottomColor: '#1e293b' }}>
          <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
            <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', backgroundColor: '#1e293b', borderRadius: 8, paddingHorizontal: 10, borderWidth: 1, borderColor: '#334155' }}>
              <Search size={14} color="#64748b" />
              <TextInput
                ref={searchInputRef}
                value={search}
                onChangeText={setSearch}
                placeholder="Search name, phone, business..."
                placeholderTextColor="#475569"
                style={{ flex: 1, minWidth: 0, paddingVertical: 8, paddingHorizontal: 6, color: '#f8fafc', fontSize: 13 }}
              />
              {search.length > 0 && (
                <Pressable onPress={() => setSearch('')}>
                  <X size={14} color="#64748b" />
                </Pressable>
              )}
            </View>
            <Button
              title="Import"
              onPress={() => setShowImportModal(true)}
              variant="secondary"
              size="sm"
              icon={<FileSpreadsheet size={13} color="#2dd4bf" />}
              style={{ paddingHorizontal: 10, height: 36 }}
              textStyle={{ fontSize: 12, color: '#2dd4bf' }}
            />
            <Button
              title=""
              onPress={() => { setEditingCustomer(null); setShowFormModal(true); }}
              variant="primary"
              size="sm"
              icon={<Plus size={16} color="#fff" />}
              style={{ paddingHorizontal: 10, height: 36 }}
            />
          </View>

          {/* Status Filters */}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {STATUS_FILTERS.map((s) => (
              <Pressable
                key={s || 'all'}
                onPress={() => setStatusFilter(s)}
                style={{
                  paddingVertical: 5,
                  paddingHorizontal: 10,
                  borderRadius: 999,
                  backgroundColor: statusFilter === s ? '#0d9488' : '#1e293b',
                  borderWidth: 1,
                  borderColor: statusFilter === s ? '#2dd4bf' : '#334155',
                }}
              >
                <Text style={{ fontSize: 11, fontWeight: '600', color: statusFilter === s ? '#fff' : '#94a3b8' }}>
                  {STATUS_LABELS[s]}
                </Text>
              </Pressable>
            ))}
          </View>

          {/* Call Outcome Lists (Normalized Multi-Select Memberships) */}
          <View style={{ gap: 5 }}>
            <Text style={{ fontSize: 10, fontWeight: '700', color: '#64748b', textTransform: 'uppercase' }}>
              Call Outcome Lists
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              <Pressable
                onPress={() => setDispositionFilter('')}
                style={{
                  paddingVertical: 4,
                  paddingHorizontal: 9,
                  borderRadius: 999,
                  backgroundColor: dispositionFilter === '' ? '#38bdf8' : '#1e293b',
                  borderWidth: 1,
                  borderColor: dispositionFilter === '' ? '#38bdf8' : '#334155',
                }}
              >
                <Text style={{ fontSize: 11, fontWeight: '600', color: dispositionFilter === '' ? '#0f172a' : '#94a3b8' }}>
                  All Lists
                </Text>
              </Pressable>
              {ALL_CALL_DISPOSITIONS.map((d) => {
                const count = customersByDisposition[d]?.size || 0;
                const active = dispositionFilter === d;
                const label = d === 'Call Back Later' ? `Follow-ups / Call Back Later (${count})` : `${d} (${count})`;
                return (
                  <Pressable
                    key={d}
                    onPress={() => setDispositionFilter(active ? '' : d)}
                    style={{
                      paddingVertical: 4,
                      paddingHorizontal: 9,
                      borderRadius: 999,
                      backgroundColor: active ? '#0d9488' : '#0f172a',
                      borderWidth: 1,
                      borderColor: active ? '#2dd4bf' : '#334155',
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '600', color: active ? '#ffffff' : '#cbd5e1' }}>
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      ) : (
        <View style={{ padding: 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: '#1e293b' }}>
          <View>
            <Text style={{ fontSize: 13, fontWeight: '700', color: '#f8fafc' }}>Imported Batches</Text>
            <Text style={{ fontSize: 11, color: '#64748b' }}>Audit log of spreadsheet uploads</Text>
          </View>
          <Button
            title="+ Upload File"
            onPress={() => setShowImportModal(true)}
            variant="primary"
            size="sm"
            icon={<UploadCloud size={13} color="#fff" />}
            style={{ paddingHorizontal: 10, height: 32 }}
            textStyle={{ fontSize: 12 }}
          />
        </View>
      )}

      {/* List Count + Refresh */}
      {columnTab === 'customers' && (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 8 }}>
          <Text style={{ fontSize: 12, color: '#475569', fontWeight: '500' }}>
            {isLoading ? 'Loading...' : `${customers.length} customer${customers.length !== 1 ? 's' : ''}`}
          </Text>
          <Pressable onPress={() => { refetch(); refetchBatches(); }} style={{ padding: 4 }}>
            <RefreshCw size={14} color="#475569" />
          </Pressable>
        </View>
      )}

      {/* Pane Content */}
      {columnTab === 'history' ? (
        batches.length === 0 ? (
          <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, gap: 12 }}>
            <FileSpreadsheet size={44} color="#334155" />
            <Text style={{ fontSize: 15, fontWeight: '600', color: '#64748b', textAlign: 'center' }}>
              No import history yet
            </Text>
            <Text style={{ fontSize: 12, color: '#475569', textAlign: 'center', maxWidth: 220 }}>
              Upload an Excel or CSV file to see batch history and rollback controls here.
            </Text>
            <Button
              title="Import First File"
              onPress={() => setShowImportModal(true)}
              variant="primary"
              size="sm"
              icon={<FileSpreadsheet size={14} color="#fff" />}
            />
          </View>
        ) : (
          <FlatList
            data={batches}
            keyExtractor={(b) => b.id}
            contentContainerStyle={{ padding: 12 }}
            renderItem={({ item: b }) => (
              <View
                style={{
                  backgroundColor: '#1e293b',
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: '#334155',
                  padding: 12,
                  gap: 8,
                  marginBottom: 8,
                }}
              >
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, marginRight: 8 }}>
                    <FileSpreadsheet size={15} color="#2dd4bf" />
                    <Text style={{ fontSize: 13, fontWeight: '700', color: '#f8fafc' }} numberOfLines={1}>
                      {b.file_name}
                    </Text>
                  </View>
                  <Badge
                    label={b.status === 'rolled_back' ? 'Reverted' : 'Active'}
                    variant={b.status === 'rolled_back' ? 'neutral' : 'success'}
                    size="sm"
                  />
                </View>

                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 12, color: '#94a3b8' }}>
                    {b.imported_count || b.total_rows || 0} rows imported
                  </Text>
                  <Text style={{ fontSize: 11, color: '#64748b' }}>
                    {new Date(b.created_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </Text>
                </View>

                {b.status !== 'rolled_back' && (
                  <View style={{ flexDirection: 'row', justifyContent: 'flex-end', borderTopWidth: 1, borderTopColor: '#0f172a', paddingTop: 8, marginTop: 4 }}>
                    <Pressable
                      onPress={() => handleRollbackBatch(b.id)}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4, paddingHorizontal: 8, borderRadius: 6, backgroundColor: 'rgba(239, 68, 68, 0.1)' }}
                    >
                      <RotateCcw size={12} color="#f87171" />
                      <Text style={{ fontSize: 11, color: '#f87171', fontWeight: '600' }}>Undo / Revert</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            )}
          />
        )
      ) : isLoading ? (
        <CustomerListSkeleton />
      ) : error ? (
        <View style={{ padding: 24, alignItems: 'center', gap: 8 }}>
          <Text style={{ color: '#ef4444', fontSize: 14 }}>Failed to load customers</Text>
          <Button title="Retry" onPress={() => refetch()} size="sm" variant="outline" />
        </View>
      ) : customers.length === 0 ? (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, gap: 14 }}>
          <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: '#1e293b', alignItems: 'center', justifyContent: 'center' }}>
            <Users size={28} color="#0d9488" />
          </View>
          <Text style={{ fontSize: 16, fontWeight: '700', color: '#f8fafc', textAlign: 'center' }}>
            {debouncedSearch || statusFilter ? 'No customers match your filters' : 'No customers yet'}
          </Text>
          <Text style={{ fontSize: 13, color: '#64748b', textAlign: 'center', lineHeight: 18 }}>
            {debouncedSearch || statusFilter
              ? 'Try adjusting your search or status filters.'
              : 'Add your first customer with the 7 aligned columns or import your Excel file.'}
          </Text>
          {!(debouncedSearch || statusFilter) && (
            <View style={{ gap: 8, width: '100%', maxWidth: 200, marginTop: 6 }}>
              <Button title="+ Add Customer" onPress={() => { setEditingCustomer(null); setShowFormModal(true); }} size="sm" variant="primary" />
              <Button title="Import Excel" onPress={() => setShowImportModal(true)} size="sm" variant="outline" icon={<FileSpreadsheet size={13} color="#2dd4bf" />} />
            </View>
          )}
        </View>
      ) : (
        <FlatList
          data={customers}
          keyExtractor={(c) => c.id}
          contentContainerStyle={{ padding: 12 }}
          renderItem={({ item }) => (
            <CustomerCard
              customer={item}
              dispositions={dispositionsByCustomer.get(item.id) || []}
              selected={selectedCustomer?.id === item.id}
              onPress={() => handleSelectCustomer(item)}
            />
          )}
        />
      )}
    </View>
  );

  // ── Detail Pane ──
  const detailPane = liveSelectedCustomer ? (
    <View style={{ flex: 1, minWidth: 0, height: '100%' }}>
      <CustomerDetailPanel
        customer={liveSelectedCustomer}
        isDesktop={isDesktop}
        onCallRequest={() => handleCallRequest(liveSelectedCustomer)}
        onEdit={handleEditCustomer}
        onDelete={handleDeletePrompt}
      />
    </View>
  ) : (
    <View style={{ flex: 1, minWidth: 0, justifyContent: 'center', alignItems: 'center', gap: 16, padding: 32 }}>
      <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: '#1e293b', alignItems: 'center', justifyContent: 'center' }}>
        <Users size={36} color="#0d9488" />
      </View>
      <Text style={{ fontSize: 20, fontWeight: '700', color: '#f8fafc' }}>
        {customers.length === 0 ? 'Customer Directory' : 'Select a customer'}
      </Text>
      <Text style={{ fontSize: 14, color: '#64748b', textAlign: 'center', maxWidth: 440, lineHeight: 22 }}>
        {customers.length === 0
          ? 'Your customer database is ready. Add customers manually with the 7 columns (Name, Type of business, Contact no, Contacted Date, Status, Lead, Remarks) or import your Excel spreadsheet.'
          : 'Choose a lead from the list on the left to see their business profile, contact number, status, and call history.'}
      </Text>
      {customers.length === 0 && (
        <Button
          title="+ Add New Customer"
          onPress={() => { setEditingCustomer(null); setShowFormModal(true); }}
          variant="primary"
          size="md"
        />
      )}
    </View>
  );

  // Mobile: either list or detail (back button)
  if (!isDesktop) {
    if (liveSelectedCustomer) {
      return (
        <View style={{ flex: 1 }}>
          <Pressable
            onPress={() => setSelectedCustomer(null)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 14, borderBottomWidth: 1, borderBottomColor: '#1e293b', backgroundColor: '#0f172a' }}
          >
            <X size={16} color="#94a3b8" />
            <Text style={{ color: '#94a3b8', fontSize: 14 }}>Back to Customers</Text>
          </Pressable>
          <CustomerDetailPanel
            customer={liveSelectedCustomer}
            isDesktop={false}
            onCallRequest={() => handleCallRequest(liveSelectedCustomer)}
            onEdit={handleEditCustomer}
            onDelete={handleDeletePrompt}
          />
          <CustomerFormModal
            visible={showFormModal}
            onClose={() => { setShowFormModal(false); onNewCustomerModalClosed?.(); }}
            existingCustomer={editingCustomer}
          />
          <Modal
            visible={!!deleteConfirmCustomer}
            onClose={() => setDeleteConfirmCustomer(null)}
            title="Delete Customer"
            subtitle={`Are you sure you want to delete ${deleteConfirmCustomer?.name || 'this customer'}?`}
          >
            <View style={{ gap: 16 }}>
              <Text style={{ fontSize: 13, color: '#94a3b8', lineHeight: 20 }}>
                This will permanently delete <Text style={{ color: '#f8fafc', fontWeight: '700' }}>{deleteConfirmCustomer?.name}</Text> ({deleteConfirmCustomer?.contact_no || deleteConfirmCustomer?.primary_phone}) from your database.
              </Text>
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
                <Button title="Cancel" variant="outline" onPress={() => setDeleteConfirmCustomer(null)} style={{ flex: 1 }} />
                <Button title="Delete Customer" variant="danger" loading={deleteCustomerMutation.isPending} onPress={handleConfirmDelete} style={{ flex: 1.5 }} />
              </View>
            </View>
          </Modal>
          <CustomerImportModal
            visible={showImportModal}
            onClose={() => {
              setShowImportModal(false);
              onImportModalClosed?.();
            }}
            onImportSuccess={() => {
              setColumnTab('customers');
              refetch();
              refetchBatches();
            }}
          />
        </View>
      );
    }
    return (
      <View style={{ flex: 1 }}>
        {listPane}
        <CustomerFormModal
          visible={showFormModal}
          onClose={() => { setShowFormModal(false); onNewCustomerModalClosed?.(); }}
          existingCustomer={editingCustomer}
        />
        <CustomerImportModal
          visible={showImportModal}
          onClose={() => {
            setShowImportModal(false);
            onImportModalClosed?.();
          }}
          onImportSuccess={() => {
            setColumnTab('customers');
            refetch();
            refetchBatches();
          }}
        />
      </View>
    );
  }

  // Desktop split view
  return (
    <View style={{ flex: 1, flexDirection: 'row', width: '100%', height: '100%', overflow: 'hidden' }}>
      {listPane}
      {detailPane}
      <CustomerFormModal
        visible={showFormModal}
        onClose={() => { setShowFormModal(false); onNewCustomerModalClosed?.(); }}
        existingCustomer={editingCustomer}
      />
      {/* Delete Confirmation Modal */}
      <Modal
        visible={!!deleteConfirmCustomer}
        onClose={() => setDeleteConfirmCustomer(null)}
        title="Delete Customer"
        subtitle={`Are you sure you want to delete ${deleteConfirmCustomer?.name || 'this customer'}?`}
      >
        <View style={{ gap: 16 }}>
          <Text style={{ fontSize: 13, color: '#94a3b8', lineHeight: 20 }}>
            This will permanently delete <Text style={{ color: '#f8fafc', fontWeight: '700' }}>{deleteConfirmCustomer?.name}</Text> ({deleteConfirmCustomer?.contact_no || deleteConfirmCustomer?.primary_phone}) from your database along with associated records.
          </Text>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
            <Button
              title="Cancel"
              variant="outline"
              onPress={() => setDeleteConfirmCustomer(null)}
              style={{ flex: 1 }}
            />
            <Button
              title="Delete Customer"
              variant="danger"
              loading={deleteCustomerMutation.isPending}
              onPress={handleConfirmDelete}
              style={{ flex: 1.5 }}
            />
          </View>
        </View>
      </Modal>
      {/* Customer Import Modal */}
      <CustomerImportModal
        visible={showImportModal}
        onClose={() => {
          setShowImportModal(false);
          onImportModalClosed?.();
        }}
        onImportSuccess={() => {
          setColumnTab('customers');
          refetch();
          refetchBatches();
        }}
      />
    </View>
  );
}
