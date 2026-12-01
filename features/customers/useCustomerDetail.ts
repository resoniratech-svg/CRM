// ==============================================================================
// Resonira CRM: Requirements, Plans, Calls, Updates hooks
// ==============================================================================

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase, isConfigured } from '@/lib/supabase/client';
import {
  MOCK_REQUIREMENTS, MOCK_CALLS, MOCK_CUSTOMER_PLANS, MOCK_PLANS, MOCK_PROFILES
} from '@/lib/supabase/mock-data';
import { Requirement, Call, CustomerPlan, CustomerUpdate, Plan } from '@/lib/supabase/types';

// ─── Requirements ─────────────────────────────────────────────────────────────

export function useRequirements(customerId: string | null) {
  return useQuery({
    queryKey: ['requirements', customerId],
    enabled: !!customerId,
    queryFn: async () => {
      if (!customerId) return [];
      if (isConfigured) {
        const { data, error } = await supabase
          .from('requirements')
          .select('*')
          .eq('customer_id', customerId)
          .order('created_at', { ascending: false });
        if (error) throw error;
        return data as Requirement[];
      }
      return MOCK_REQUIREMENTS.filter((r) => r.customer_id === customerId);
    },
  });
}

export function useCreateRequirement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: Partial<Requirement>) => {
      if (isConfigured) {
        const { data: created, error } = await supabase.from('requirements').insert(data).select().single();
        if (error) throw error;
        return created;
      }
      return { ...data, id: 'req-' + Date.now(), created_at: new Date().toISOString(), updated_at: new Date().toISOString() } as Requirement;
    },
    onSuccess: (_, vars) => { qc.invalidateQueries({ queryKey: ['requirements', vars.customer_id] }); },
  });
}

export function useUpdateRequirement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...data }: Partial<Requirement> & { id: string }) => {
      if (isConfigured) {
        const { data: updated, error } = await supabase.from('requirements').update(data).eq('id', id).select().single();
        if (error) throw error;
        return updated;
      }
      return { id, ...data } as Requirement;
    },
    onSuccess: (data) => { qc.invalidateQueries({ queryKey: ['requirements', (data as any).customer_id] }); },
  });
}

// ─── Calls ────────────────────────────────────────────────────────────────────

export function useCalls(customerId: string | null) {
  return useQuery({
    queryKey: ['calls', customerId],
    enabled: !!customerId,
    queryFn: async () => {
      if (!customerId) return [];
      if (isConfigured) {
        const { data, error } = await supabase
          .from('calls')
          .select('*, agent:profiles(id,full_name)')
          .eq('customer_id', customerId)
          .order('created_at', { ascending: false });
        if (error) throw error;
        return data as Call[];
      }
      return MOCK_CALLS
        .filter((c) => c.customer_id === customerId)
        .map((c) => ({ ...c, agent: MOCK_PROFILES.find((p) => p.id === c.agent_id) || null }));
    },
  });
}

// ─── Plans ────────────────────────────────────────────────────────────────────

export function usePlans() {
  return useQuery({
    queryKey: ['plans'],
    queryFn: async () => {
      if (isConfigured) {
        const { data, error } = await supabase.from('plans').select('*').eq('is_active', true);
        if (error) throw error;
        return data as Plan[];
      }
      return [...MOCK_PLANS];
    },
    staleTime: 1000 * 60 * 10,
  });
}

export function useCreatePlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (plan: Omit<Plan, 'id' | 'created_at'>) => {
      if (isConfigured) {
        const { data, error } = await (supabase.from('plans') as any)
          .insert(plan)
          .select()
          .single();
        if (error) throw error;
        return data as Plan;
      }
      const newPlan: Plan = {
        ...plan,
        id: 'c-custom-' + Date.now(),
        created_at: new Date().toISOString(),
      };
      MOCK_PLANS.unshift(newPlan);
      return newPlan;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['plans'] });
    },
  });
}

export function useUpdatePlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...updates }: Partial<Plan> & { id: string }) => {
      if (isConfigured) {
        const { data, error } = await (supabase.from('plans') as any)
          .update(updates)
          .eq('id', id)
          .select()
          .single();
        if (error) throw error;
        return data as Plan;
      }
      const idx = MOCK_PLANS.findIndex((p) => p.id === id);
      if (idx !== -1) {
        MOCK_PLANS[idx] = { ...MOCK_PLANS[idx], ...updates };
        return MOCK_PLANS[idx];
      }
      throw new Error('Plan not found');
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['plans'] });
    },
  });
}

export function useDeletePlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      if (isConfigured) {
        const { error } = await (supabase.from('plans') as any)
          .delete()
          .eq('id', id);
        if (error) throw error;
      }
      const idx = MOCK_PLANS.findIndex((p) => p.id === id);
      if (idx !== -1) {
        MOCK_PLANS.splice(idx, 1);
      }
      return id;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['plans'] });
    },
  });
}

export function useCustomerPlans(customerId: string | null) {
  return useQuery({
    queryKey: ['customer_plans', customerId],
    enabled: !!customerId,
    queryFn: async () => {
      if (!customerId) return [];
      if (isConfigured) {
        const { data, error } = await supabase
          .from('customer_plans')
          .select('*, plan:plans(*)')
          .eq('customer_id', customerId)
          .order('created_at', { ascending: false });
        if (error) throw error;
        return data as CustomerPlan[];
      }
      return MOCK_CUSTOMER_PLANS
        .filter((cp) => cp.customer_id === customerId)
        .map((cp) => ({ ...cp, plan: MOCK_PLANS.find((p) => p.id === cp.plan_id) || null }));
    },
  });
}

export function useAssignPlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: Partial<CustomerPlan>) => {
      if (isConfigured) {
        const { data: created, error } = await supabase.from('customer_plans').insert(data).select().single();
        if (error) throw error;
        return created;
      }
      return { ...data, id: 'cp-' + Date.now(), created_at: new Date().toISOString(), updated_at: new Date().toISOString() } as CustomerPlan;
    },
    onSuccess: (_, vars) => { qc.invalidateQueries({ queryKey: ['customer_plans', vars.customer_id] }); },
  });
}

// ─── Timeline Updates ─────────────────────────────────────────────────────────

export function useCustomerUpdates(customerId: string | null) {
  return useQuery({
    queryKey: ['updates', customerId],
    enabled: !!customerId,
    queryFn: async () => {
      if (!customerId) return [];
      if (isConfigured) {
        const { data, error } = await supabase
          .from('updates')
          .select('*, author:profiles(id,full_name,avatar_url)')
          .eq('customer_id', customerId)
          .order('created_at', { ascending: false });
        if (error) throw error;
        return data as CustomerUpdate[];
      }
      // Build mock timeline from calls
      const callUpdates: CustomerUpdate[] = MOCK_CALLS
        .filter((c) => c.customer_id === customerId)
        .map((c) => ({
          id: 'upd-' + c.id,
          customer_id: customerId,
          author_id: c.agent_id,
          update_type: 'call' as const,
          content: `Call disposition: ${c.disposition}${c.notes ? ' — ' + c.notes : ''}`,
          metadata: { disposition: c.disposition, duration_seconds: c.duration_seconds },
          created_at: c.created_at,
          author: MOCK_PROFILES.find((p) => p.id === c.agent_id) || null,
        }));
      return callUpdates.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    },
    refetchInterval: 10000,
  });
}

export function useAddNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ customerId, content, authorId }: { customerId: string; content: string; authorId: string }) => {
      if (isConfigured) {
        const { data, error } = await supabase.from('updates').insert({
          customer_id: customerId,
          author_id: authorId,
          update_type: 'note',
          content,
        }).select().single();
        if (error) throw error;
        return data;
      }
      return { id: 'note-' + Date.now(), customer_id: customerId, author_id: authorId, update_type: 'note', content, created_at: new Date().toISOString() };
    },
    onSuccess: (_, vars) => { qc.invalidateQueries({ queryKey: ['updates', vars.customerId] }); },
  });
}
