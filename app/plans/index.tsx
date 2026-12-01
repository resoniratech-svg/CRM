// ==============================================================================
// Resonira CRM: Solutions & Service Plans Catalog Station
// Full CRUD: Add new business plans, edit existing packages, and delete
// Tailored for Resonira Technologies (Karimnagar, Telangana)
// ==============================================================================

import React, { useState } from 'react';
import { View, Text, ScrollView, Pressable } from 'react-native';
import {
  Sparkles,
  Plus,
  Clock,
  Edit2,
  Trash2,
  Building2,
  Check,
  AlertCircle,
  Tag,
} from 'lucide-react-native';
import { usePlans, useCreatePlan, useUpdatePlan, useDeletePlan } from '@/features/customers/useCustomerDetail';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { Plan } from '@/lib/supabase/types';

export default function PlansScreen() {
  const { data: plans = [], isLoading } = usePlans();
  const createPlanMutation = useCreatePlan();
  const updatePlanMutation = useUpdatePlan();
  const deletePlanMutation = useDeletePlan();
  const { showToast } = useToast();

  // Modal State
  const [modalVisible, setModalVisible] = useState(false);
  const [editingPlan, setEditingPlan] = useState<Plan | null>(null);

  // Form State
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [validityDays, setValidityDays] = useState('90');
  const [formError, setFormError] = useState<string | null>(null);

  // Delete confirmation
  const [deletePlanId, setDeletePlanId] = useState<string | null>(null);

  const openAddModal = () => {
    setEditingPlan(null);
    setName('');
    setDescription('');
    setPrice('');
    setValidityDays('90');
    setFormError(null);
    setModalVisible(true);
  };

  const openEditModal = (plan: Plan) => {
    setEditingPlan(plan);
    setName(plan.name);
    setDescription(plan.description || '');
    setPrice(String(plan.price));
    setValidityDays(String(plan.validity_days));
    setFormError(null);
    setModalVisible(true);
  };

  const handleSavePlan = async () => {
    if (!name.trim()) {
      setFormError('Please enter a business plan or solution name');
      return;
    }
    const numPrice = parseFloat(price);
    if (isNaN(numPrice) || numPrice < 0) {
      setFormError('Please enter a valid package price in ₹');
      return;
    }
    const numDays = parseInt(validityDays, 10);
    if (isNaN(numDays) || numDays <= 0) {
      setFormError('Please enter valid validity days');
      return;
    }

    setFormError(null);

    try {
      if (editingPlan) {
        // Edit
        await updatePlanMutation.mutateAsync({
          id: editingPlan.id,
          name: name.trim(),
          description: description.trim() || null,
          price: numPrice,
          validity_days: numDays,
        });
        showToast({
          title: 'Plan Updated',
          message: `Successfully updated "${name.trim()}".`,
          type: 'success',
        });
      } else {
        // Add
        await createPlanMutation.mutateAsync({
          name: name.trim(),
          description: description.trim() || null,
          price: numPrice,
          validity_days: numDays,
          is_active: true,
        });
        showToast({
          title: 'Plan Created',
          message: `Added new package "${name.trim()}" to catalog.`,
          type: 'success',
        });
      }
      setModalVisible(false);
    } catch (err: any) {
      showToast({
        title: 'Error Saving Plan',
        message: err.message || 'Could not save business plan.',
        type: 'error',
      });
    }
  };

  const handleDeletePlan = async () => {
    if (!deletePlanId) return;
    try {
      await deletePlanMutation.mutateAsync(deletePlanId);
      showToast({
        title: 'Plan Deleted',
        message: 'The business solution package was removed from catalog.',
        type: 'success',
      });
      setDeletePlanId(null);
    } catch (err: any) {
      showToast({
        title: 'Delete Failed',
        message: err.message || 'Could not delete plan.',
        type: 'error',
      });
    }
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: '#090d16' }} contentContainerStyle={{ padding: 24, gap: 20 }}>
      {/* Header with "+ Add New Business Solution" button */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Sparkles size={24} color="#06b6d4" />
            <Text style={{ fontSize: 22, fontWeight: '800', color: '#f8fafc' }}>
              Business Solutions & Service Plans
            </Text>
          </View>
          <Text style={{ fontSize: 14, color: '#94a3b8' }}>
            Corporate service packages, AI products, and SaaS tiers offered by Resonira Technologies.
          </Text>
        </View>

        <Button
          title="Add New Business Plan"
          variant="primary"
          icon={<Plus size={16} color="#ffffff" />}
          onPress={openAddModal}
        />
      </View>

      {/* Plans Grid */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
        {plans.map((plan) => (
          <Card
            key={plan.id}
            style={{
              flex: 1,
              minWidth: 320,
              gap: 16,
              borderColor: 'rgba(6, 182, 212, 0.3)',
              justifyContent: 'space-between',
            }}
          >
            <View style={{ gap: 12 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <Text style={{ fontSize: 17, fontWeight: '800', color: '#f8fafc', flex: 1, marginRight: 8 }}>
                  {plan.name}
                </Text>
                <Badge label="B2B Plan" variant="blue" size="sm" />
              </View>

              {plan.description && (
                <Text style={{ fontSize: 13, color: '#94a3b8', lineHeight: 20 }}>
                  {plan.description}
                </Text>
              )}
            </View>

            <View style={{ borderTopWidth: 1, borderTopColor: '#1e293b', paddingTop: 14, gap: 12 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <Text style={{ fontSize: 12, color: '#64748b', fontWeight: '600', textTransform: 'uppercase' }}>
                  Package Price
                </Text>
                <Text style={{ fontSize: 24, fontWeight: '900', color: '#10b981' }}>
                  ₹{plan.price.toLocaleString('en-IN')}
                </Text>
              </View>

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Clock size={13} color="#64748b" />
                <Text style={{ fontSize: 12, color: '#94a3b8' }}>
                  Contract Validity: <Text style={{ color: '#f8fafc', fontWeight: '600' }}>{plan.validity_days} days</Text>
                </Text>
              </View>

              {/* Action Buttons: Edit and Delete */}
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                <Button
                  title="Edit"
                  variant="outline"
                  size="sm"
                  icon={<Edit2 size={13} color="#38bdf8" />}
                  style={{ flex: 1 }}
                  onPress={() => openEditModal(plan)}
                />
                <Button
                  title="Delete"
                  variant="danger"
                  size="sm"
                  icon={<Trash2 size={13} color="#ffffff" />}
                  onPress={() => setDeletePlanId(plan.id)}
                />
              </View>
            </View>
          </Card>
        ))}
      </View>

      {/* ADD / EDIT PLAN MODAL */}
      <Modal
        visible={modalVisible}
        onClose={() => setModalVisible(false)}
        title={editingPlan ? 'Edit Business Plan' : 'Add New Business Solution Plan'}
      >
        <View style={{ gap: 16 }}>
          <Input
            label="Plan / Solution Name"
            placeholder="e.g. Kraves AI Recruitment Suite"
            value={name}
            onChangeText={(t) => {
              setName(t);
              setFormError(null);
            }}
          />

          <Input
            label="Description & Services Included"
            placeholder="Summary of deliverables, platform access, support..."
            value={description}
            onChangeText={setDescription}
            multiline
            numberOfLines={3}
          />

          <View style={{ flexDirection: 'row', gap: 12 }}>
            <View style={{ flex: 1 }}>
              <Input
                label="Package Price (₹)"
                placeholder="25000"
                value={price}
                onChangeText={(t) => {
                  setPrice(t);
                  setFormError(null);
                }}
                keyboardType="numeric"
              />
            </View>
            <View style={{ flex: 1 }}>
              <Input
                label="Validity (Days)"
                placeholder="90"
                value={validityDays}
                onChangeText={(t) => {
                  setValidityDays(t);
                  setFormError(null);
                }}
                keyboardType="numeric"
              />
            </View>
          </View>

          {formError ? (
            <View style={{ backgroundColor: 'rgba(239, 68, 68, 0.1)', padding: 10, borderRadius: 8, borderWidth: 1, borderColor: 'rgba(239, 68, 68, 0.3)' }}>
              <Text style={{ color: '#ef4444', fontSize: 13, textAlign: 'center' }}>
                {formError}
              </Text>
            </View>
          ) : null}

          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 12, marginTop: 8 }}>
            <Button
              title="Cancel"
              variant="ghost"
              onPress={() => setModalVisible(false)}
            />
            <Button
              title={editingPlan ? 'Save Changes' : 'Create Business Plan'}
              variant="primary"
              loading={createPlanMutation.isPending || updatePlanMutation.isPending}
              onPress={handleSavePlan}
            />
          </View>
        </View>
      </Modal>

      {/* DELETE CONFIRMATION MODAL */}
      <Modal
        visible={Boolean(deletePlanId)}
        onClose={() => setDeletePlanId(null)}
        title="Delete Business Solution Package"
      >
        <View style={{ gap: 16 }}>
          <Text style={{ fontSize: 14, color: '#f8fafc' }}>
            Are you sure you want to remove this plan from your catalog?
          </Text>
          <Text style={{ fontSize: 12, color: '#94a3b8' }}>
            Existing customers who have already been assigned this plan will keep their historical record, but new customers cannot be offered this package.
          </Text>

          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 12, marginTop: 8 }}>
            <Button
              title="Cancel"
              variant="ghost"
              onPress={() => setDeletePlanId(null)}
            />
            <Button
              title="Delete Package"
              variant="danger"
              loading={deletePlanMutation.isPending}
              onPress={handleDeletePlan}
            />
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}
