// ==============================================================================
// Resonira CRM: Customer data hooks using TanStack Query + Supabase
// Client: Resonira Technologies (info@resonira.com | 9154289324)
// ==============================================================================

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase, isConfigured } from '@/lib/supabase/client';
import { MOCK_CUSTOMERS, MOCK_PROFILES } from '@/lib/supabase/mock-data';
import { Customer, CustomerStatus, CallDisposition, CustomerDisposition, Call } from '@/lib/supabase/types';

export type CallStatusFilter = '' | 'called' | 'not_called';

export const ALL_CALL_DISPOSITIONS: CallDisposition[] = [
  'Connected',
  'Interested',
  'Converted',
  'Call Back Later',
  'Not Reachable',
  'Busy',
  'No Answer',
  'Not Interested',
  'Wrong Number',
];

export interface CustomerFilters {
  search?: string;
  status?: CustomerStatus | '';
  disposition?: CallDisposition | '';
  agentId?: string;
  tags?: string[];
}

export function isFollowUpCustomer(c: Customer): boolean {
  const status = (c.status || '').toLowerCase();
  const remarks = (c.remarks || '').toLowerCase();
  const lead = (c.lead || '').toLowerCase();

  // Closed outcomes are never pending follow-ups
  if (status === 'converted' || status === 'lost') {
    return false;
  }

  // Interested customers appear in Follow-ups ONLY if they have a scheduled follow-up date
  if (status === 'interested') {
    return Boolean(c.next_follow_up_at);
  }

  return (
    status.includes('follow') ||
    status.includes('call back') ||
    Boolean(c.next_follow_up_at) ||
    remarks.includes('follow') ||
    remarks.includes('reach us') ||
    remarks.includes('call back') ||
    remarks.includes('office') ||
    remarks.includes('come') ||
    lead.includes('follow') ||
    lead.includes('call back') ||
    lead.includes('warm') ||
    lead.includes('office') ||
    lead.includes('come') ||
    lead.includes('days') ||
    lead.includes('hour')
  );
}

function applyFilters(customers: Customer[], filters: CustomerFilters, myId: string, isAdmin: boolean) {
  let list = customers;

  // RLS: agents see only their assigned customers
  if (!isAdmin) {
    list = list.filter((c) => c.assigned_agent_id === myId);
  }

  if (filters.search) {
    const q = filters.search.toLowerCase();
    list = list.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.type_of_business || c.business_name || '').toLowerCase().includes(q) ||
        (c.contact_no || c.primary_phone || '').includes(q) ||
        (c.remarks || '').toLowerCase().includes(q) ||
        (c.lead || '').toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q) ||
        (c.city || '').toLowerCase().includes(q)
    );
  }

  if (filters.status) {
    list = list.filter((c) => c.status === filters.status);
  }

  if (filters.agentId) {
    list = list.filter((c) => c.assigned_agent_id === filters.agentId);
  }

  if (filters.tags && filters.tags.length > 0) {
    list = list.filter((c) =>
      filters.tags!.some((tag) => c.tags.includes(tag))
    );
  }

  return list;
}

export function useCustomers(
  filters: CustomerFilters = {},
  myId: string,
  isAdmin: boolean
) {
  return useQuery({
    queryKey: ['customers', filters, myId, isAdmin],
    queryFn: async () => {
      if (isConfigured) {
        const PAGE_SIZE = 1000;
        const collectPages = async (withJoin: boolean): Promise<Customer[]> => {
          const all: Customer[] = [];
          let from = 0;
          while (true) {
            let query = supabase
              .from('customers')
              .select(withJoin ? '*, assigned_agent:profiles(id,full_name,avatar_url)' : '*')
              .order('updated_at', { ascending: false })
              .range(from, from + PAGE_SIZE - 1);

            if (filters.status) query = query.eq('status', filters.status);
            if (filters.search) {
              query = query.or(
                `name.ilike.%${filters.search}%,type_of_business.ilike.%${filters.search}%,contact_no.ilike.%${filters.search}%,remarks.ilike.%${filters.search}%`
              );
            }
            if (!isAdmin) query = query.eq('assigned_agent_id', myId);

            const { data, error } = await query;
            if (error) throw error;
            const page = (data || []) as unknown as Customer[];
            all.push(...page);
            if (page.length < PAGE_SIZE) break;
            from += PAGE_SIZE;
          }
          return all;
        };

        try {
          return await collectPages(true);
        } catch (error) {
          console.error('Customer fetch query error:', error);
          try {
            return await collectPages(false);
          } catch {
            throw error;
          }
        }
      }
      // mock
      const enriched = MOCK_CUSTOMERS.map((c) => ({
        ...c,
        assigned_agent: MOCK_PROFILES.find((p) => p.id === c.assigned_agent_id) || null,
      }));
      return applyFilters(enriched, filters, myId, isAdmin);
    },
    staleTime: 1000 * 30,
  });
}

export function useBatchCustomers(batchId: string | null) {
  return useQuery({
    queryKey: ['batch-customers', batchId],
    enabled: Boolean(batchId),
    queryFn: async () => {
      if (!batchId) return [] as Customer[];
      if (!isConfigured) {
        return MOCK_CUSTOMERS.filter((c) => c.import_batch_id === batchId) as Customer[];
      }
      const PAGE_SIZE = 1000;
      const all: Customer[] = [];
      let from = 0;
      while (true) {
        const { data, error } = await supabase
          .from('customers')
          .select('*, assigned_agent:profiles(id,full_name,avatar_url)')
          .eq('import_batch_id', batchId)
          .order('created_at', { ascending: true })
          .range(from, from + PAGE_SIZE - 1);

        if (error) {
          const fallback = await supabase
            .from('customers')
            .select('*')
            .eq('import_batch_id', batchId)
            .order('created_at', { ascending: true })
            .range(from, from + PAGE_SIZE - 1);
          if (fallback.error) throw fallback.error;
          const page = (fallback.data || []) as Customer[];
          all.push(...page);
          if (page.length < PAGE_SIZE) break;
          from += PAGE_SIZE;
          continue;
        }
        const page = (data || []) as Customer[];
        all.push(...page);
        if (page.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
      }
      return all;
    },
    staleTime: 1000 * 30,
  });
}

export function useAllCalls(enabled = true) {
  return useQuery({
    queryKey: ['dashboard-calls'],
    enabled,
    queryFn: async () => {
      if (!isConfigured) return [] as Call[];
      const PAGE_SIZE = 1000;
      const all: Call[] = [];
      let from = 0;
      while (true) {
        const { data, error } = await supabase
          .from('calls')
          .select('*')
          .order('created_at', { ascending: false })
          .range(from, from + PAGE_SIZE - 1);
        if (error || !data) break;
        const page = data as Call[];
        all.push(...page);
        if (page.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
      }
      return all;
    },
    staleTime: 1000 * 30,
  });
}

export function buildCalledCustomerIdSet(
  customers: Pick<Customer, 'id' | 'last_called_at' | 'last_disposition' | 'last_dispositions'>[],
  calls: Pick<Call, 'customer_id'>[],
  dispositions: Pick<CustomerDisposition, 'customer_id'>[]
): Set<string> {
  const calledIds = new Set<string>();
  for (const call of calls) {
    if (call.customer_id) calledIds.add(call.customer_id);
  }
  for (const disp of dispositions) {
    if (disp.customer_id) calledIds.add(disp.customer_id);
  }
  for (const c of customers) {
    if (
      c.last_called_at ||
      c.last_disposition ||
      (Array.isArray(c.last_dispositions) && c.last_dispositions.length > 0)
    ) {
      calledIds.add(c.id);
    }
  }
  return calledIds;
}

export function useCustomerDispositions(enabled = true) {
  return useQuery({
    queryKey: ['customer-dispositions'],
    enabled,
    queryFn: async () => {
      if (!isConfigured) return [] as CustomerDisposition[];
      const { data, error } = await supabase
        .from('customer_dispositions')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) {
        return [] as CustomerDisposition[];
      }
      return (data ?? []) as CustomerDisposition[];
    },
    staleTime: 1000 * 30,
  });
}

export function buildDispositionMemberships(
  customers: Customer[],
  rows: CustomerDisposition[]
): {
  customersByDisposition: Record<CallDisposition, Set<string>>;
  dispositionsByCustomer: Map<string, CallDisposition[]>;
} {
  const customersByDisposition = {} as Record<CallDisposition, Set<string>>;
  for (const d of ALL_CALL_DISPOSITIONS) {
    customersByDisposition[d] = new Set<string>();
  }
  const dispositionsByCustomer = new Map<string, CallDisposition[]>();

  const addMembership = (customerId: string, disp: CallDisposition) => {
    if (!customersByDisposition[disp]) return;
    customersByDisposition[disp].add(customerId);
    const list = dispositionsByCustomer.get(customerId) || [];
    if (!list.includes(disp)) {
      list.push(disp);
      dispositionsByCustomer.set(customerId, list);
    }
  };

  for (const row of rows) {
    addMembership(row.customer_id, row.disposition);
  }

  for (const c of customers) {
    if (Array.isArray(c.last_dispositions)) {
      for (const d of c.last_dispositions) {
        addMembership(c.id, d);
      }
    } else if (c.last_disposition) {
      for (const part of String(c.last_disposition).split('+')) {
        const clean = part.trim() as CallDisposition;
        if (ALL_CALL_DISPOSITIONS.includes(clean)) {
          addMembership(c.id, clean);
        }
      }
    }
  }

  return { customersByDisposition, dispositionsByCustomer };
}

export function useCustomer(id: string | null) {
  return useQuery({
    queryKey: ['customer', id],
    queryFn: async () => {
      if (!id) return null;
      if (isConfigured) {
        const { data, error } = await supabase
          .from('customers')
          .select('*, assigned_agent:profiles(id,full_name,avatar_url)')
          .eq('id', id)
          .single();
        if (error) throw error;
        return data as Customer;
      }
      const c = MOCK_CUSTOMERS.find((c) => c.id === id) || null;
      if (!c) return null;
      return {
        ...c,
        assigned_agent: MOCK_PROFILES.find((p) => p.id === c.assigned_agent_id) || null,
      } as Customer;
    },
    enabled: !!id,
  });
}

export function useCreateCustomer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: Partial<Customer>) => {
      if (isConfigured) {
        let res = await supabase.from('customers').insert(data).select().single();
        if (res.error && res.error.message?.includes('foreign key')) {
          const { assigned_agent_id, ...withoutAgent } = data as any;
          res = await supabase.from('customers').insert(withoutAgent).select().single();
        }
        if (res.error) throw res.error;
        return res.data;
      }
      return { ...data, id: 'mock-' + Date.now(), created_at: new Date().toISOString(), updated_at: new Date().toISOString() } as Customer;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['customers'] }); },
  });
}

export function useUpdateCustomer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...data }: Partial<Customer> & { id: string }) => {
      if (isConfigured) {
        const res = await supabase.from('customers').update(data).eq('id', id).select().single();
        if (res.error) throw res.error;
        return res.data;
      }
      return { id, ...data } as Customer;
    },
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: ['customers'] });
      qc.invalidateQueries({ queryKey: ['customer', vars.id] });
    },
  });
}

export function useDeleteCustomer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      if (isConfigured) {
        const res = await supabase.from('customers').delete().eq('id', id);
        if (res.error) throw res.error;
        return id;
      }
      return id;
    },
    onSuccess: (id) => {
      qc.invalidateQueries({ queryKey: ['customers'] });
      qc.removeQueries({ queryKey: ['customer', id] });
    },
  });
}

export function useImportBatches() {
  return useQuery({
    queryKey: ['import_batches'],
    queryFn: async () => {
      let batches: any[] = [];
      if (isConfigured) {
        try {
          const { data, error } = await supabase
            .from('import_batches')
            .select('*')
            .order('created_at', { ascending: false });
          if (!error && data) {
            batches = data;
          }
        } catch {}
      }
      if (typeof window !== 'undefined') {
        try {
          const local = JSON.parse(localStorage.getItem('crm_import_batches') || '[]');
          if (local && local.length > 0) {
            const existingIds = new Set(batches.map((b) => b.id));
            local.forEach((b: any) => {
              if (!existingIds.has(b.id)) batches.push(b);
            });
          }
        } catch {}
      }
      return batches;
    },
  });
}
