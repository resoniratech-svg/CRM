// ==============================================================================
// Resonira CRM: Customer Create/Edit Form Modal
// Exclusively configured for the 7 standard columns:
// Name, Type of business, Contact no, Contacted Date, Status, Lead, Remarks
// ==============================================================================

import React, { useEffect } from 'react';
import { View, Text } from 'react-native';
import { useForm, Controller } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Customer, CustomerStatus } from '@/lib/supabase/types';
import { useCreateCustomer, useUpdateCustomer } from '@/features/customers/useCustomers';
import { useAuth } from '@/features/auth/AuthContext';
import { useToast } from '@/components/ui/Toast';

// E.164 India phone validator
const phoneSchema = z.string()
  .min(10, 'Must be at least 10 digits')
  .transform((val) => {
    const digits = val.replace(/\D/g, '');
    if (digits.startsWith('91') && digits.length === 12) return '+' + digits;
    if (digits.length === 10) return '+91' + digits;
    return val.startsWith('+') ? val : '+' + digits;
  });

const customerSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  type_of_business: z.string().optional().transform((v) => v?.trim() || undefined),
  contact_no: phoneSchema,
  contacted_date: z.string().optional().transform((v) => v?.trim() || undefined),
  status: z.string().default('New'),
  lead: z.string().default('Warm'),
  remarks: z.string().optional().transform((v) => v?.trim() || undefined),
});

type CustomerFormData = z.infer<typeof customerSchema>;

const STATUSES: CustomerStatus[] = ['New', 'Contacted', 'Interested', 'Follow-up', 'Converted', 'Lost'];
const LEAD_OPTIONS = ['Hot', 'Warm', 'Cold', 'Follow Up'];

interface Props {
  visible: boolean;
  onClose: () => void;
  existingCustomer?: Customer | null;
}

export const CustomerFormModal: React.FC<Props> = ({ visible, onClose, existingCustomer }) => {
  const isEdit = !!existingCustomer;
  const { profile } = useAuth();
  const { showToast } = useToast();
  const createCustomer = useCreateCustomer();
  const updateCustomer = useUpdateCustomer();

  const { control, handleSubmit, reset, formState: { errors } } = useForm<CustomerFormData>({
    resolver: zodResolver(customerSchema),
    defaultValues: {
      name: '',
      type_of_business: '',
      contact_no: '',
      contacted_date: '',
      status: 'New',
      lead: 'Warm',
      remarks: '',
    },
  });

  useEffect(() => {
    if (existingCustomer) {
      reset({
        name: existingCustomer.name || '',
        type_of_business: existingCustomer.type_of_business || existingCustomer.business_name || '',
        contact_no: existingCustomer.contact_no || existingCustomer.primary_phone || '',
        contacted_date: existingCustomer.contacted_date || '',
        status: existingCustomer.status || 'New',
        lead: existingCustomer.lead || existingCustomer.lead_temperature || 'Warm',
        remarks: existingCustomer.remarks || '',
      });
    } else {
      reset({
        name: '',
        type_of_business: '',
        contact_no: '',
        contacted_date: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
        status: 'New',
        lead: 'Warm',
        remarks: '',
      });
    }
  }, [existingCustomer, visible]);

  const onSubmit = async (data: CustomerFormData) => {
    try {
      const payload = {
        name: data.name,
        type_of_business: data.type_of_business || null,
        business_name: data.type_of_business || null,
        contact_no: data.contact_no,
        primary_phone: data.contact_no,
        contacted_date: data.contacted_date || null,
        status: data.status as CustomerStatus,
        lead: data.lead || 'Warm',
        lead_temperature: data.lead || 'Warm',
        remarks: data.remarks || null,
        city: 'General',
        source: 'Manual Entry',
        tags: [],
        assigned_agent_id: existingCustomer?.assigned_agent_id || profile?.id,
      };

      if (isEdit && existingCustomer) {
        await updateCustomer.mutateAsync({ id: existingCustomer.id, ...payload });
        showToast('success', 'Customer updated', `${data.name} saved successfully.`);
      } else {
        await createCustomer.mutateAsync(payload as any);
        showToast('success', 'Customer created', `${data.name} added to your sales queue.`);
      }
      onClose();
    } catch (e: any) {
      showToast('error', 'Save failed', e.message);
    }
  };

  const isPending = createCustomer.isPending || updateCustomer.isPending;

  return (
    <Modal
      visible={visible}
      onClose={onClose}
      title={isEdit ? 'Edit Customer' : 'Add New Customer'}
      subtitle="Fill in the customer details below"
    >
      <View style={{ gap: 14 }}>
        {/* 1. Name */}
        <Controller control={control} name="name"
          render={({ field: { onChange, value } }) => (
            <Input
              label="Name *"
              placeholder="e.g. Chanda Santosh"
              value={value}
              onChangeText={onChange}
              error={errors.name?.message}
            />
          )}
        />

        {/* 2. Type of business */}
        <Controller control={control} name="type_of_business"
          render={({ field: { onChange, value } }) => (
            <Input
              label="Type of business"
              placeholder="e.g. waterplant, Organic foods, Ev Hub(OLA)"
              value={value || ''}
              onChangeText={onChange}
            />
          )}
        />

        {/* 3. Contact no */}
        <Controller control={control} name="contact_no"
          render={({ field: { onChange, value } }) => (
            <Input
              label="Contact no * (10-digit mobile)"
              placeholder="e.g. 6301531913"
              value={value}
              onChangeText={onChange}
              keyboardType="phone-pad"
              error={errors.contact_no?.message}
            />
          )}
        />

        {/* 4. Contacted Date */}
        <Controller control={control} name="contacted_date"
          render={({ field: { onChange, value } }) => (
            <Input
              label="Contacted Date"
              placeholder="e.g. 18 Nov, 18/11"
              value={value || ''}
              onChangeText={onChange}
            />
          )}
        />

        {/* 5. Status */}
        <View style={{ gap: 6 }}>
          <Text style={{ fontSize: 13, fontWeight: '500', color: '#94a3b8' }}>Status</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Controller control={control} name="status"
              render={({ field: { onChange, value } }) => (
                <>
                  {STATUSES.map((s) => (
                    <Button
                      key={s}
                      title={s}
                      size="sm"
                      variant={value === s ? 'primary' : 'outline'}
                      onPress={() => onChange(s)}
                    />
                  ))}
                </>
              )}
            />
          </View>
        </View>

        {/* 6. Lead */}
        <View style={{ gap: 6 }}>
          <Text style={{ fontSize: 13, fontWeight: '500', color: '#94a3b8' }}>Lead</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Controller control={control} name="lead"
              render={({ field: { onChange, value } }) => (
                <>
                  {LEAD_OPTIONS.map((opt) => (
                    <Button
                      key={opt}
                      title={opt}
                      size="sm"
                      variant={value === opt ? 'primary' : 'outline'}
                      onPress={() => onChange(opt)}
                    />
                  ))}
                </>
              )}
            />
          </View>
        </View>

        {/* 7. Remarks */}
        <Controller control={control} name="remarks"
          render={({ field: { onChange, value } }) => (
            <Input
              label="Remarks"
              placeholder="e.g. Follow up, He will Reach us, Needs quotation"
              value={value || ''}
              onChangeText={onChange}
            />
          )}
        />

        {/* Action Buttons */}
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
          <Button title="Cancel" onPress={onClose} variant="outline" style={{ flex: 1 }} />
          <Button
            title={isEdit ? 'Save Changes' : 'Add Customer'}
            onPress={handleSubmit(onSubmit)}
            loading={isPending}
            style={{ flex: 2 }}
          />
        </View>
      </View>
    </Modal>
  );
};
