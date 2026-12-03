// ==============================================================================
// Resonira CRM: Main App Entry & Screen Switcher
// Integrated with Device-Targeted Remote Calling, Presence, and Dispositions
// ==============================================================================

import React, { useEffect, useState } from 'react';
import { View, Text, ActivityIndicator, Platform, Pressable, Image } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import LoginScreen from './(auth)/login';
import { ResponsiveShell, ActiveNavTab } from '@/components/layout/ResponsiveShell';
import CustomersScreen from './customers/index';
import DialerPairingScreen from './dialer/index';
import FollowUpsScreen from './follow-ups/index';
import PlansScreen from './plans/index';
import SettingsScreen from './settings/index';
import { DashboardView } from '@/features/dashboard/DashboardView';
import { ActiveCallModal } from '@/components/calls/ActiveCallModal';
import { DispositionModal } from '@/components/calls/DispositionModal';
import { IncomingCallOverlay } from '@/components/calls/IncomingCallOverlay';
import {
  useTriggerCall,
  useCallRequestStatus,
  useDialerListener,
} from '@/features/calling/useCallRequest';
import { useActiveDialerDevice, useCompanionHeartbeat } from '@/features/calling/useDevicePresence';
import { Customer, CustomerStatus, CallDisposition, CallTrackingMetadata } from '@/lib/supabase/types';
import { CallStatusFilter } from '@/features/customers/useCustomers';
import { useToast } from '@/components/ui/Toast';
import {
  isMobileClient,
  isDeviceOnline,
  triggerDirectTel,
  getStoredPairedDeviceId,
  debugCallingError,
} from '@/lib/calling/telephony';
import {
  getAutoDialEnabled,
  getFastModeEnabled,
  getSelectedSimSlot,
  hasNativeDirectCall,
  refreshNativeFcmToken,
  startDialerForegroundService,
  syncNativeBackgroundConfig,
} from '@/lib/calling/nativeDialer';
import { initNativeBackgroundPushTask } from '@/lib/calling/backgroundPush';
import { supabase } from '@/lib/supabase/client';
import { updateDeviceDb } from '@/features/calling/useDevicePresence';

export default function IndexPage() {
  const { user, profile, isLoading } = useAuth();
  const { showToast } = useToast();
  const router = useRouter();
  const params = useLocalSearchParams<{ customerId?: string }>();
  const [activeTab, setActiveTab] = useState<ActiveNavTab>(params.customerId ? 'customers' : 'dashboard');
  const [customerStatusFilter, setCustomerStatusFilter] = useState<CustomerStatus | ''>('');
  const [customerDispositionFilter, setCustomerDispositionFilter] = useState<CallDisposition | ''>('');
  const [customerCallStatusFilter, setCustomerCallStatusFilter] = useState<CallStatusFilter>('');
  const [selectedFollowUpCustomerId, setSelectedFollowUpCustomerId] = useState<string | null>(null);
  const [manualLogCustomer, setManualLogCustomer] = useState<Customer | null>(null);
  const [newCustomerModal, setNewCustomerModal] = useState(false);
  const [importModal, setImportModal] = useState(false);

  useEffect(() => {
    if (params.customerId) {
      setActiveTab('customers');
    }
  }, [params.customerId]);

  // Calling flow state
  const [callingCustomer, setCallingCustomer] = useState<Customer | null>(null);
  const [activeCallRequestId, setActiveCallRequestId] = useState<string | null>(null);
  const [showActiveCall, setShowActiveCall] = useState(false);
  const [showDisposition, setShowDisposition] = useState(false);
  const [callTracking, setCallTracking] = useState<CallTrackingMetadata>({
    connectedDurationSeconds: 0,
    trackingSource: 'desktop_fallback',
  });

  // Live active dialer device + 40s online check
  const { data: activeDevice } = useActiveDialerDevice(profile?.id || null, true);
  const deviceOnline = isDeviceOnline(activeDevice);

  const isMobile = isMobileClient();
  const pairedDeviceId = getStoredPairedDeviceId() || activeDevice?.id || null;

  useEffect(() => {
    if (Platform.OS === 'android') {
      initNativeBackgroundPushTask();
    }
  }, []);

  // Sync native Kotlin Foreground Service + Supabase session + FCM token directly on Android launch
  useEffect(() => {
    if (Platform.OS !== 'android' || !hasNativeDirectCall() || !profile?.id) return;
    let active = true;

    async function bootNativeBackgroundService() {
      const { data } = await supabase.auth.getSession();
      const session = data?.session;
      const targetDevId = pairedDeviceId || activeDevice?.id || '';
      if (!active || !session?.access_token) return;

      await syncNativeBackgroundConfig({
        supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL || '',
        supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '',
        accessToken: session.access_token,
        refreshToken: session.refresh_token || '',
        expiresAtSec: session.expires_at,
        agentId: profile!.id,
        deviceId: targetDevId,
        deviceName: activeDevice?.device_name || 'Android Dialer',
        autoDialEnabled: getAutoDialEnabled(),
        selectedSimSlot: getSelectedSimSlot(),
      });

      if (targetDevId) {
        await startDialerForegroundService().catch(() => {});
        const fcm = await refreshNativeFcmToken();
        if (fcm && active) {
          updateDeviceDb(targetDevId, { fcm_token: fcm }).catch(() => {});
        }
      }
    }

    bootNativeBackgroundService();
    return () => {
      active = false;
    };
  }, [profile?.id, pairedDeviceId, activeDevice?.id, activeDevice?.device_name]);

  // Keep heartbeat alive if user opened "/" directly in mobile companion mode
  useCompanionHeartbeat(pairedDeviceId, Boolean(isMobile && profile && pairedDeviceId));

  const triggerCall = useTriggerCall();
  const {
    status: callStatus,
    callRequest,
    markStatus,
  } = useCallRequestStatus(activeCallRequestId);

  // Mobile Dialer listener: ONLY active on mobile/companion clients, NEVER on desktop
  const { incomingCall, isDialing, acceptCall, declineCall } = useDialerListener({
    agentId: profile?.id || null,
    deviceId: pairedDeviceId,
    isActiveDevice: Boolean(activeDevice && pairedDeviceId === activeDevice.id),
    isActive: Boolean(isMobile && profile),
    authKey: user?.id || profile?.id || null,
  });

  // Initiate outbound call targeted at active device
  const handleCallRequest = async (customer: Customer) => {
    if (!profile) return;

    const phone = customer.contact_no || customer.primary_phone || '';
    setCallingCustomer(customer);
    setActiveCallRequestId(null);
    setShowActiveCall(true);

    // If initiated directly from a mobile phone, launch native dialer immediately
    if (isMobile && phone) {
      triggerDirectTel(phone);
    }

    if (!isMobile && !activeDevice) {
      showToast(
        'info',
        'No Active Mobile Paired',
        'Pair a mobile in Dialer Device, or use "Dial from this Mac".'
      );
    } else if (!isMobile && !deviceOnline) {
      showToast(
        'info',
        `${activeDevice?.device_name || 'Phone'} is Offline`,
        'Open /companion on your phone or use "Dial from this Mac".'
      );
    }

    try {
      const req = await triggerCall.mutateAsync({
        customerId: customer.id,
        agentId: profile.id,
        deviceId: activeDevice?.id || null,
        phoneNumber: phone,
      });
      setActiveCallRequestId(req.id);
      if (deviceOnline) {
        showToast(
          'info',
          'Call Dispatched 📞',
          `Ringing ${activeDevice?.device_name} for ${customer.name}...`
        );
      }
    } catch (err: any) {
      debugCallingError('handleCallRequest', 'Failed to insert call_request:', err);
      showToast(
        'error',
        'Call Dispatch Failed',
        err?.message || 'Could not create call request in Supabase.'
      );
    }
  };

  if (isLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: '#ffffff', justifyContent: 'center', alignItems: 'center', padding: 24 }}>
        <Image
          source={require('@/assets/resonira-logo.png')}
          style={{ width: 132, height: 132, marginBottom: 18 }}
          resizeMode="contain"
        />
        <ActivityIndicator size="large" color="#4f46e5" />
        <Text style={{ marginTop: 12, color: '#334155', fontSize: 14, fontWeight: '600' }}>
          Loading Resonira CRM...
        </Text>
      </View>
    );
  }

  if (!user) {
    return <LoginScreen />;
  }

  const renderContent = () => {
    switch (activeTab) {
      case 'dashboard':
        return (
          <DashboardView
            onNavigateCustomers={(statusFilter, dispositionFilter, callStatusFilter) => {
              setCustomerStatusFilter(statusFilter ?? '');
              setCustomerDispositionFilter(dispositionFilter ?? '');
              setCustomerCallStatusFilter(callStatusFilter ?? '');
              setActiveTab('customers');
            }}
            onNavigateDialer={() => setActiveTab('dialer')}
            onNavigateFollowUps={() => setActiveTab('follow-ups')}
          />
        );

      case 'customers':
        return (
          <CustomersScreen
            showNewCustomerModal={newCustomerModal}
            onNewCustomerModalClosed={() => setNewCustomerModal(false)}
            showImportModalProp={importModal}
            onImportModalClosed={() => setImportModal(false)}
            initialStatusFilter={customerStatusFilter}
            initialDispositionFilter={customerDispositionFilter}
            initialCallStatusFilter={customerCallStatusFilter}
            initialCustomerId={params.customerId || selectedFollowUpCustomerId || null}
            onCallRequest={handleCallRequest}
          />
        );

      case 'follow-ups':
        return (
          <FollowUpsScreen
            onCallRequest={handleCallRequest}
            onManualCallLog={(c) => setManualLogCustomer(c)}
            onSelectCustomer={(c) => {
              setSelectedFollowUpCustomerId(c.id);
              setActiveTab('customers');
            }}
          />
        );

      case 'plans':
        return <PlansScreen />;

      case 'dialer':
        return <DialerPairingScreen />;

      case 'settings':
        return <SettingsScreen />;
    }
  };

  const showAndroidWebApkBanner =
    Platform.OS === 'web' &&
    isMobile &&
    typeof navigator !== 'undefined' &&
    /Android/i.test(navigator.userAgent) &&
    !hasNativeDirectCall();

  return (
    <View style={{ flex: 1 }}>
      {showAndroidWebApkBanner && (
        <Pressable
          onPress={() => router.push('/download')}
          style={{
            backgroundColor: '#042f2e',
            borderBottomWidth: 1,
            borderBottomColor: '#14b8a6',
            paddingHorizontal: 14,
            paddingVertical: 10,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <Text style={{ color: '#5eead4', fontSize: 12, fontWeight: '700', flex: 1 }}>
            Install the Resonira Dialer app for automatic calling
          </Text>
          <Text style={{ color: '#0f172a', backgroundColor: '#14b8a6', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6, fontSize: 11, fontWeight: '800' }}>
            Get APK
          </Text>
        </Pressable>
      )}
      <ResponsiveShell
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        activeDialerDeviceName={
          activeDevice
            ? `${activeDevice.device_name}${activeDevice.selected_sim_label ? ` • ${activeDevice.selected_sim_label}` : ''}`
            : 'No Phone Paired'
        }
        hasActiveDialer={Boolean(activeDevice)}
        isDialerOnline={deviceOnline}
        onOpenNewCustomer={() => {
          setNewCustomerModal(true);
          setActiveTab('customers');
        }}
        onOpenImport={() => {
          setActiveTab('customers');
          setImportModal(true);
        }}
        onFocusSearch={() => setActiveTab('customers')}
      >
        {renderContent()}
      </ResponsiveShell>

      {/* ── Active Outbound Call Modal (Desktop) ── */}
      {callingCustomer && (
        <ActiveCallModal
          visible={showActiveCall}
          customer={callingCustomer}
          callRequestId={activeCallRequestId}
          callRequest={callRequest}
          currentStatus={callStatus}
          activeDeviceName={activeDevice?.device_name || 'No Phone Paired'}
          isDeviceOnline={deviceOnline}
          onRetry={() => handleCallRequest(callingCustomer)}
          onEndCall={(tracking) => {
            markStatus('ended', {
              ended_at: tracking.endedAt || new Date().toISOString(),
              connected_at: tracking.connectedAt || undefined,
              duration_seconds: tracking.connectedDurationSeconds,
              total_duration_seconds: tracking.totalDurationSeconds ?? undefined,
              duration_source: tracking.trackingSource,
            }).catch(() => {});
          }}
          onDispose={(tracking) => {
            setCallTracking(tracking);
            setShowActiveCall(false);
            setShowDisposition(true);
          }}
          onCancel={() => {
            markStatus('cancelled').catch(() => {});
            setShowActiveCall(false);
            setCallingCustomer(null);
            setActiveCallRequestId(null);
          }}
        />
      )}

      {/* ── Mandatory Call Disposition Modal (Desktop) ── */}
      {callingCustomer && profile && (
        <DispositionModal
          visible={showDisposition}
          customer={callingCustomer}
          agentId={profile.id}
          trackingMeta={callTracking}
          onComplete={() => {
            setShowDisposition(false);
            setCallingCustomer(null);
            setActiveCallRequestId(null);
          }}
        />
      )}

      {/* ── Retroactive Update Call Log Modal (Follow-ups) ── */}
      {manualLogCustomer && profile && (
        <DispositionModal
          visible={Boolean(manualLogCustomer)}
          customer={manualLogCustomer}
          agentId={profile.id}
          mode="manual_log"
          onCancel={() => setManualLogCustomer(null)}
          onComplete={() => setManualLogCustomer(null)}
        />
      )}

      {/* ── Incoming Call Overlay (Mobile Dialer Companion ONLY) ── */}
      {isMobile && incomingCall && (
        <IncomingCallOverlay
          visible={Boolean(incomingCall)}
          customerName={incomingCall.customer_name}
          businessName={incomingCall.business_name}
          phoneNumber={incomingCall.phone_number}
          customerCity={incomingCall.customer_city}
          fastMode={getFastModeEnabled()}
          isDialing={isDialing}
          onAccept={() => acceptCall(incomingCall.id, incomingCall.phone_number)}
          onDecline={() => declineCall(incomingCall.id)}
        />
      )}
    </View>
  );
}
