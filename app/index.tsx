// ==============================================================================
// Resonira CRM: Main App Entry & Screen Switcher
// Integrated with Device-Targeted Remote Calling, Presence, and Dispositions
// ==============================================================================

import React, { useState } from 'react';
import { View, Text, ActivityIndicator } from 'react-native';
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
import { Customer, CustomerStatus } from '@/lib/supabase/types';
import { useToast } from '@/components/ui/Toast';
import {
  isMobileClient,
  isDeviceOnline,
  triggerDirectTel,
  getStoredPairedDeviceId,
  debugCallingError,
} from '@/lib/calling/telephony';
import { getFastModeEnabled } from '@/lib/calling/nativeDialer';

export default function IndexPage() {
  const { user, profile, isLoading } = useAuth();
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<ActiveNavTab>('dashboard');
  const [customerStatusFilter, setCustomerStatusFilter] = useState<CustomerStatus | ''>('');
  const [newCustomerModal, setNewCustomerModal] = useState(false);
  const [importModal, setImportModal] = useState(false);

  // Calling flow state
  const [callingCustomer, setCallingCustomer] = useState<Customer | null>(null);
  const [activeCallRequestId, setActiveCallRequestId] = useState<string | null>(null);
  const [showActiveCall, setShowActiveCall] = useState(false);
  const [showDisposition, setShowDisposition] = useState(false);
  const [callDuration, setCallDuration] = useState(0);

  // Live active dialer device + 40s online check
  const { data: activeDevice } = useActiveDialerDevice(profile?.id || null, true);
  const deviceOnline = isDeviceOnline(activeDevice);

  const isMobile = isMobileClient();
  const pairedDeviceId = getStoredPairedDeviceId() || activeDevice?.id || null;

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
      <View style={{ flex: 1, backgroundColor: '#090d16', justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" color="#0d9488" />
        <Text style={{ marginTop: 12, color: '#94a3b8', fontSize: 14 }}>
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
            onNavigateCustomers={(statusFilter) => {
              setCustomerStatusFilter(statusFilter ?? '');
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
            onCallRequest={handleCallRequest}
          />
        );

      case 'follow-ups':
        return (
          <FollowUpsScreen
            onCallRequest={handleCallRequest}
            onSelectCustomer={() => setActiveTab('customers')}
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

  return (
    <View style={{ flex: 1 }}>
      <ResponsiveShell
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        activeDialerDeviceName={activeDevice?.device_name || 'No Phone Paired'}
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
          onEndCall={() => {
            markStatus('ended').catch(() => {});
          }}
          onDispose={(durationSecs) => {
            setCallDuration(durationSecs);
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
          durationSeconds={callDuration}
          onComplete={() => {
            setShowDisposition(false);
            setCallingCustomer(null);
            setActiveCallRequestId(null);
          }}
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
