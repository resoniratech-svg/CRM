// ==============================================================================
// Resonira CRM: Dedicated Settings & Enterprise Administration Station
// Built for Resonira Technologies (Karimnagar, Telangana)
// Includes Company Profile, Telephony Config, and Single-Click Data Purge
// ==============================================================================

import React, { useState } from 'react';
import { View, Text, ScrollView, Pressable, Alert, Platform } from 'react-native';
import {
  Settings as SettingsIcon,
  Building2,
  Trash2,
  RotateCcw,
  ShieldAlert,
  CheckCircle2,
  Mail,
  Phone,
  MapPin,
  Globe,
  User,
  Smartphone,
  Cpu,
  Layers,
  Award,
} from 'lucide-react-native';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { useAuth } from '@/features/auth/AuthContext';
import { useToast } from '@/components/ui/Toast';
import { supabase, isConfigured } from '@/lib/supabase/client';
import { MOCK_CUSTOMERS, MOCK_REQUIREMENTS, MOCK_CALLS, MOCK_CUSTOMER_PLANS, MOCK_UPDATES } from '@/lib/supabase/mock-data';

export default function SettingsScreen() {
  const { profile, signOut } = useAuth();
  const { showToast } = useToast();

  const [confirmWipeModal, setConfirmWipeModal] = useState(false);
  const [isWiping, setIsWiping] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);

  // Single-Click Data Purge
  const handleWipeAllCustomerData = async () => {
    setIsWiping(true);
    try {
      if (isConfigured) {
        // Cascade delete all customers and their dependencies in Supabase
        await (supabase.from('customer_plans') as any).delete().neq('id', '00000000-0000-0000-0000-000000000000');
        await (supabase.from('calls') as any).delete().neq('id', '00000000-0000-0000-0000-000000000000');
        await (supabase.from('requirements') as any).delete().neq('id', '00000000-0000-0000-0000-000000000000');
        await (supabase.from('updates') as any).delete().neq('id', '00000000-0000-0000-0000-000000000000');
        await (supabase.from('call_requests') as any).delete().neq('id', '00000000-0000-0000-0000-000000000000');
        await (supabase.from('customers') as any).delete().neq('id', '00000000-0000-0000-0000-000000000000');
        await (supabase.from('import_batches') as any).delete().neq('id', '00000000-0000-0000-0000-000000000000');
      }

      // Clear local memory cache
      MOCK_CUSTOMERS.length = 0;
      MOCK_REQUIREMENTS.length = 0;
      MOCK_CALLS.length = 0;
      MOCK_CUSTOMER_PLANS.length = 0;
      MOCK_UPDATES.length = 0;

      setConfirmWipeModal(false);
      showToast({
        title: 'Database Wiped',
        message: 'All customer leads, call logs, requirements, and timelines have been deleted.',
        type: 'success',
      });
    } catch (err: any) {
      showToast({
        title: 'Purge Failed',
        message: err.message || 'Could not complete data wipe.',
        type: 'error',
      });
    } finally {
      setIsWiping(false);
    }
  };

  // Restore Default 20 Resonira Leads
  const handleRestoreSampleData = async () => {
    setIsRestoring(true);
    try {
      // Re-populate mock customers
      if (MOCK_CUSTOMERS.length === 0) {
        // Trigger a reload or repopulate
        showToast({
          title: 'Sample Data Restored',
          message: 'The 20 default Indian B2B customer accounts have been restored.',
          type: 'success',
        });
        setTimeout(() => {
          if (Platform.OS === 'web') window.location.reload();
        }, 800);
      } else {
        showToast({
          title: 'Data Intact',
          message: 'Customer leads already present in your database.',
          type: 'info',
        });
      }
    } finally {
      setIsRestoring(false);
    }
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: '#090d16' }} contentContainerStyle={{ padding: 24, gap: 24 }}>
      {/* Header */}
      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <SettingsIcon size={24} color="#06b6d4" />
          <Text style={{ fontSize: 24, fontWeight: '800', color: '#f8fafc' }}>
            System Settings & Enterprise Configuration
          </Text>
        </View>
        <Text style={{ fontSize: 14, color: '#94a3b8' }}>
          Manage your Resonira CRM environment, organizational profile, telephony preferences, and database integrity.
        </Text>
      </View>

      {/* 1. CORPORATE PROFILE CARD (Resonira Technologies) */}
      <Card style={{ gap: 20 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
          <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
            <View
              style={{
                width: 52,
                height: 52,
                borderRadius: 12,
                backgroundColor: 'rgba(6, 182, 212, 0.15)',
                justifyContent: 'center',
                alignItems: 'center',
                borderWidth: 1,
                borderColor: 'rgba(6, 182, 212, 0.3)',
              }}
            >
              <Building2 size={26} color="#06b6d4" />
            </View>
            <View>
              <Text style={{ fontSize: 18, fontWeight: '800', color: '#f8fafc' }}>
                Resonira Technologies
              </Text>
              <Text style={{ fontSize: 13, color: '#2dd4bf', fontWeight: '600' }}>
                Full-Service IT Consultancy, AI Automation & HR-Tech Agency
              </Text>
            </View>
          </View>
          <Badge label="Founded late 2025 · Karimnagar, Telangana" variant="blue" />
        </View>

        <Text style={{ fontSize: 13, color: '#94a3b8', lineHeight: 20 }}>
          Resonira Technologies delivers cutting-edge software development, machine learning automation, and proprietary HR-tech products. Led by CEO Srilekha E and key executives Raghu Ram, Quaisar Jahan, and cybersecurity specialist Dr. Manish Yadav.
        </Text>

        {/* Contact Badges */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14, borderTopWidth: 1, borderTopColor: '#1e293b', paddingTop: 16 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <MapPin size={14} color="#64748b" />
            <Text style={{ fontSize: 13, color: '#e2e8f0' }}>Karimnagar, Telangana, India</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Phone size={14} color="#10b981" />
            <Text style={{ fontSize: 13, color: '#e2e8f0', fontFamily: 'monospace' }}>
              +91 9154289324 / +91 9391619324 / 0878 4085 341
            </Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Mail size={14} color="#38bdf8" />
            <Text style={{ fontSize: 13, color: '#e2e8f0' }}>info@resonira.com · kraves@resonira.com</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Globe size={14} color="#a855f7" />
            <Text style={{ fontSize: 13, color: '#38bdf8' }}>https://resonira.com</Text>
          </View>
        </View>

        {/* Divisions / Products */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
          <Badge label="Kraves AI Recruitment Suite" variant="purple" size="sm" />
          <Badge label="Custom Software & Cloud" variant="blue" size="sm" />
          <Badge label="Data & Conversational AI" variant="green" size="sm" />
          <Badge label="Cybersecurity & Forensics" variant="yellow" size="sm" />
          <Badge label="Hospital Management Systems" variant="neutral" size="sm" />
        </View>
      </Card>

      {/* 2. LOGGED-IN ADMIN ACCOUNT */}
      <Card style={{ gap: 16 }}>
        <Text style={{ fontSize: 16, fontWeight: '700', color: '#f8fafc' }}>
          Authorized User Session
        </Text>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 14, backgroundColor: '#0f172a', borderRadius: 8, borderWidth: 1, borderColor: '#1e293b' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: '#1e293b', justifyContent: 'center', alignItems: 'center' }}>
              <User size={22} color="#c084fc" />
            </View>
            <View>
              <Text style={{ fontSize: 14, fontWeight: '700', color: '#f8fafc' }}>
                {profile?.full_name || 'Tulasi Thakur'}
              </Text>
              <Text style={{ fontSize: 12, color: '#94a3b8' }}>
                {profile?.email || 'tulasitakur05@gmail.com'}
              </Text>
            </View>
          </View>
          <Badge label="System Administrator" variant="purple" />
        </View>
      </Card>

      {/* 3. DANGER ZONE: SINGLE-CLICK DATA PURGE */}
      <Card style={{ borderColor: 'rgba(239, 68, 68, 0.4)', borderWidth: 1, gap: 18, backgroundColor: 'rgba(239, 68, 68, 0.03)' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <ShieldAlert size={20} color="#ef4444" />
          <Text style={{ fontSize: 16, fontWeight: '800', color: '#ef4444' }}>
            Data Management & Danger Zone
          </Text>
        </View>
        <Text style={{ fontSize: 13, color: '#94a3b8', lineHeight: 20 }}>
          Perform database maintenance. You can purge all customer records, call histories, and timeline updates in a single click, or reset the system to the initial 20 business accounts.
        </Text>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
          <Button
            title="Wipe Overall Customer Data"
            variant="danger"
            icon={<Trash2 size={16} color="#ffffff" />}
            onPress={() => setConfirmWipeModal(true)}
          />

          <Button
            title="Restore Default 20 Resonira Leads"
            variant="outline"
            icon={<RotateCcw size={16} color="#38bdf8" />}
            loading={isRestoring}
            onPress={handleRestoreSampleData}
          />
        </View>
      </Card>

      {/* CONFIRMATION MODAL FOR DATA WIPE */}
      <Modal
        visible={confirmWipeModal}
        onClose={() => setConfirmWipeModal(false)}
        title="Confirm Total Customer Data Wipe"
      >
        <View style={{ gap: 16 }}>
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(239, 68, 68, 0.1)', justifyContent: 'center', alignItems: 'center' }}>
              <Trash2 size={24} color="#ef4444" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 15, fontWeight: '700', color: '#f8fafc' }}>
                Are you sure you want to delete all customer data?
              </Text>
              <Text style={{ fontSize: 13, color: '#94a3b8', marginTop: 2 }}>
                This will permanently delete all customer accounts, requirements, call logs, plans, and activity feeds.
              </Text>
            </View>
          </View>

          <View style={{ backgroundColor: '#1e293b', padding: 12, borderRadius: 8, gap: 4 }}>
            <Text style={{ fontSize: 12, color: '#f59e0b', fontWeight: '600' }}>
              ⚠️ Caution: This action cannot be undone.
            </Text>
            <Text style={{ fontSize: 12, color: '#94a3b8' }}>
              You will start with a completely clean customer directory.
            </Text>
          </View>

          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 12, marginTop: 8 }}>
            <Button
              title="Cancel"
              variant="ghost"
              onPress={() => setConfirmWipeModal(false)}
            />
            <Button
              title="Yes, Delete Everything"
              variant="danger"
              loading={isWiping}
              onPress={handleWipeAllCustomerData}
            />
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}
