// ==============================================================================
// Resonira CRM: Multi-Device Outbound Dialer Manager
// - Live Phone Online / Offline status (< 40s heartbeat)
// - QR Code + /companion?pair=<token> instant mobile pairing
// - Exclusive 1-click active device switching
// - End-to-end Connection Test with Realtime latency diagnostic checklist
// ==============================================================================

import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  Pressable,
  ActivityIndicator,
  TextInput,
  Image,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  Smartphone,
  CheckCircle2,
  Wifi,
  WifiOff,
  RefreshCw,
  PhoneCall,
  Check,
  QrCode,
  Copy,
  ExternalLink,
  Trash2,
  Power,
  Activity,
  Clock,
} from 'lucide-react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase, supabaseRest, isConfigured } from '@/lib/supabase/client';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { useToast } from '@/components/ui/Toast';
import {
  fetchAgentDevicesDb,
  registerOrPairDeviceDb,
  refreshPairingTokenDb,
  setActiveDeviceExclusiveDb,
  updateDeviceDb,
} from '@/features/calling/useDevicePresence';
import { useTriggerCall, useCallRequestStatus } from '@/features/calling/useCallRequest';
import {
  isDeviceOnline,
  formatLastSeenAgo,
  getStoredLanHostUrl,
  isDisallowedPairHost,
  setStoredLanHostUrl,
  triggerDirectTel,
  debugCallingLog,
} from '@/lib/calling/telephony';
import { Linking } from 'react-native';
import { Device, DevicePlatform } from '@/lib/supabase/types';

const POPULAR_BRANDS: { name: string; platform: DevicePlatform }[] = [
  { name: 'Realme Narzo N65', platform: 'android' },
  { name: 'OnePlus 11 (Android)', platform: 'android' },
  { name: 'Apple iPhone (iOS)', platform: 'ios' },
  { name: 'Samsung Galaxy', platform: 'android' },
  { name: 'Vivo Mobile', platform: 'android' },
  { name: 'Oppo Mobile', platform: 'android' },
  { name: 'Xiaomi / Redmi', platform: 'android' },
];

export default function DialerPairingScreen() {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isCompact = width < 768;

  const [isSwitching, setIsSwitching] = useState<string | null>(null);
  const [isRegistering, setIsRegistering] = useState(false);
  const [isRefreshingQr, setIsRefreshingQr] = useState(false);

  // New Device Form state
  const [deviceName, setDeviceName] = useState('Realme Narzo N65');
  const [platform, setPlatform] = useState<DevicePlatform>('android');
  const [phoneNumber, setPhoneNumber] = useState(profile?.phone || '+919701613332');

  // Companion Base URL for QR Code
  const [companionBaseUrl, setCompanionBaseUrl] = useState(getStoredLanHostUrl());

  // Connection Test state
  const triggerTestMutation = useTriggerCall();
  const [testRequestId, setTestRequestId] = useState<string | null>(null);
  const [testStartMs, setTestStartMs] = useState<number | null>(null);
  const [testInsertOk, setTestInsertOk] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const [testRoundTripMs, setTestRoundTripMs] = useState<number | null>(null);
  const { callRequest: testRequest, status: testStatus } = useCallRequestStatus(testRequestId);

  // Force re-render every 5s so "Xs ago" / 40s Online threshold stays accurate
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 5000);
    return () => clearInterval(t);
  }, []);

  // Fetch devices with live 10s polling + Realtime subscription
  const { data: devicesList = [], isLoading, refetch } = useQuery<Device[]>({
    queryKey: ['agent-devices', profile?.id || 'all'],
    enabled: isConfigured,
    refetchInterval: 10000,
    queryFn: () => fetchAgentDevicesDb(profile?.id),
  });

  useEffect(() => {
    if (!isConfigured || !profile?.id) return;
    const uniqueChannel = `dialer_mgr_devices_${profile.id}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const ch = supabase
      .channel(uniqueChannel)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'devices', filter: `agent_id=eq.${profile.id}` },
        () => {
          queryClient.invalidateQueries({ queryKey: ['agent-devices'] });
          queryClient.invalidateQueries({ queryKey: ['active-device'] });
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [profile?.id, queryClient]);

  const activeDevice = devicesList.find((d) => d.is_active) || null;
  const activeOnline = isDeviceOnline(activeDevice);

  // Measure Connection Test round-trip when acknowledged by phone
  useEffect(() => {
    if (!testStartMs || !testRequest) return;
    if (
      (testStatus === 'dialing' ||
        testStatus === 'connected' ||
        testStatus === 'ended' ||
        testRequest.accepted_at) &&
      testRoundTripMs === null
    ) {
      setTestRoundTripMs(Date.now() - testStartMs);
    }
  }, [testRequest, testStatus, testStartMs, testRoundTripMs]);

  const handleSaveBaseUrl = (val: string) => {
    setCompanionBaseUrl(val);
    setStoredLanHostUrl(val);
  };

  async function handleSwitchActiveDevice(device: Device) {
    if (!profile) return;
    setIsSwitching(device.id);
    try {
      await setActiveDeviceExclusiveDb(profile.id, device.id);
      await queryClient.invalidateQueries({ queryKey: ['agent-devices'] });
      await queryClient.invalidateQueries({ queryKey: ['active-device'] });
      showToast('success', `Switched to ${device.device_name}`, 'New outbound calls will route to this phone.');
    } catch (err: any) {
      showToast('error', 'Switch Failed', err.message);
    } finally {
      setIsSwitching(null);
    }
  }

  async function handleDisconnectActive() {
    if (!activeDevice) return;
    try {
      await updateDeviceDb(activeDevice.id, { is_active: false });
      await queryClient.invalidateQueries({ queryKey: ['agent-devices'] });
      await queryClient.invalidateQueries({ queryKey: ['active-device'] });
      showToast('info', 'Device Disconnected', 'No phone is currently active.');
    } catch (err: any) {
      showToast('error', 'Disconnect Failed', err.message);
    }
  }

  async function handleDeleteDevice(deviceId: string, name: string) {
    try {
      const res = await supabase.from('devices').delete().eq('id', deviceId);
      if (res.error) {
        await supabaseRest(`devices?id=eq.${deviceId}`, { method: 'DELETE' });
      }
      await queryClient.invalidateQueries({ queryKey: ['agent-devices'] });
      await queryClient.invalidateQueries({ queryKey: ['active-device'] });
      showToast('info', 'Device Removed', `${name} was removed from your dialer list.`);
    } catch (err: any) {
      showToast('error', 'Remove Error', err.message);
    }
  }

  async function handleRegisterNewDevice() {
    if (!profile) return;
    if (!deviceName.trim()) {
      showToast('error', 'Device Name Required', 'Please enter a name for your mobile device.');
      return;
    }

    setIsRegistering(true);
    try {
      const created = await registerOrPairDeviceDb({
        agentId: profile.id,
        deviceName: deviceName.trim(),
        platform,
      });
      await queryClient.invalidateQueries({ queryKey: ['agent-devices'] });
      await queryClient.invalidateQueries({ queryKey: ['active-device'] });
      showToast('success', `Registered ${created.device_name}`, 'Scan the QR code on your phone to link and come online.');
    } catch (err: any) {
      showToast('error', 'Registration Failed', err.message);
    } finally {
      setIsRegistering(false);
    }
  }

  async function handleRunConnectionTest() {
    if (!profile || !activeDevice) {
      showToast('error', 'No Active Device', 'Select or register an active phone first.');
      return;
    }

    setTestRequestId(null);
    setTestInsertOk(false);
    setTestError(null);
    setTestRoundTripMs(null);
    const started = Date.now();
    setTestStartMs(started);

    try {
      debugCallingLog('connectionTest', `Triggering test call_request for device=${activeDevice.id}`);
      // Look up one customer id if available (backward-compatible if customer_id is NOT NULL pre-migration)
      let testCustomerId: string | null = null;
      const { data: firstCust } = await supabase.from('customers').select('id').limit(1).maybeSingle();
      if (firstCust?.id) testCustomerId = firstCust.id;

      const req = await triggerTestMutation.mutateAsync({
        customerId: testCustomerId,
        agentId: profile.id,
        deviceId: activeDevice.id,
        phoneNumber: '+910000000000',
        isTest: true,
      });
      setTestInsertOk(true);
      setTestRequestId(req.id);
    } catch (err: any) {
      setTestError(err.message || 'Failed to insert test call_request');
      showToast('error', 'Connection Test Failed', err.message);
    }
  }

  const rawCandidateBase = (companionBaseUrl || '').trim().replace(/\/+$/, '');
  const cleanBase = isDisallowedPairHost(rawCandidateBase)
    ? getStoredLanHostUrl()
    : rawCandidateBase;
  const downloadPageUrl = `${cleanBase}/download`;
  const apkDirectUrl = `${cleanBase}/downloads/resonira.apk`;
  const downloadQrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(downloadPageUrl)}`;

  // Short-lived single-use token ONLY (never raw device ID)
  const pairToken = activeDevice?.pairing_token || '';
  const isPairExpired = Boolean(
    activeDevice?.pairing_token_expires_at &&
      Date.now() > new Date(activeDevice.pairing_token_expires_at).getTime()
  );
  const hasValidPairToken = Boolean(pairToken && !isPairExpired);
  const pairUrl = hasValidPairToken
    ? `${cleanBase}/companion?pair=${encodeURIComponent(pairToken)}`
    : `${cleanBase}/companion`;
  const pairQrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(pairUrl)}`;

  const handleGenerateTimedQrLink = async () => {
    if (!activeDevice) {
      showToast('error', 'No Active Device', 'Register or select an active device first.');
      return;
    }
    setIsRefreshingQr(true);
    try {
      const updated = await refreshPairingTokenDb(activeDevice.id);
      if (updated) {
        await queryClient.invalidateQueries({ queryKey: ['agent-devices'] });
        await queryClient.invalidateQueries({ queryKey: ['active-device'] });
        showToast('success', 'Fresh 5-Min QR Generated', 'Scan this QR code from your mobile companion within 5 minutes.');
      } else {
        showToast('error', 'QR Refresh Failed', 'Could not update pairing token in Supabase.');
      }
    } catch (err: any) {
      showToast('error', 'QR Refresh Failed', err?.message || 'Unknown error');
    } finally {
      setIsRefreshingQr(false);
    }
  };

  const handleCopyPairUrl = async () => {
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(pairUrl);
        showToast('success', 'Link Copied', 'Open this URL on your phone Chrome/Safari.');
        return;
      }
      showToast('info', 'Companion URL', pairUrl);
    } catch {
      showToast('info', 'Companion URL', pairUrl);
    }
  };

  const formatExpiryTime = (iso?: string | null) => {
    if (!iso) return '.';
    try {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return '.';
      return ` (valid until ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`;
    } catch {
      return '.';
    }
  };

  const testReceivedOnPhone = Boolean(
    testRequest?.ringing_at ||
      testStatus === 'dialing' ||
      testStatus === 'connected' ||
      testStatus === 'ended'
  );
  const testPhoneAcked = Boolean(
    testRequest?.accepted_at ||
      testStatus === 'dialing' ||
      testStatus === 'connected' ||
      testStatus === 'ended'
  );

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: '#090d16' }}
      contentContainerStyle={{
        padding: isCompact ? 14 : 24,
        paddingBottom: Math.max(insets.bottom, 20) + 16,
        gap: isCompact ? 14 : 20,
      }}
    >
      {/* Page Header */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <View style={{ gap: 6, flex: isCompact ? undefined : 1, width: isCompact ? '100%' : undefined, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Smartphone size={22} color="#38bdf8" />
            <Text style={{ fontSize: isCompact ? 18 : 22, fontWeight: '800', color: '#f8fafc', flexShrink: 1 }}>
              Multi-Mobile Dialer & Companion Pairing
            </Text>
          </View>
          <Text style={{ fontSize: 13, color: '#94a3b8', lineHeight: 19 }}>
            Pair your phone via `/companion` to receive desktop call requests in under 2 seconds via Supabase Realtime.
          </Text>
        </View>

        <Button
          title="Refresh Status"
          size="sm"
          variant="outline"
          icon={<RefreshCw size={14} color="#2dd4bf" />}
          onPress={() => refetch()}
        />
      </View>

      {/* Mobile Native Companion Quick Launch */}
      {(Platform.OS !== 'web' || isCompact) && (
        <Card style={{ gap: 10, borderColor: '#14b8a6', backgroundColor: '#042f2e' }}>
          <Text style={{ fontSize: 15, fontWeight: '800', color: '#5eead4' }}>
            {Platform.OS !== 'web' ? 'Resonira Native Auto-Dialer Setup' : 'Open Phone Companion Mode'}
          </Text>
          <Text style={{ fontSize: 12, color: '#cbd5e1', lineHeight: 18 }}>
            Configure SIM selection, background permissions, and live auto-dial listener on this phone.
          </Text>
          <Button
            title="Open Auto-Dialer & Permissions (/companion)"
            size="md"
            variant="success"
            icon={<Smartphone size={16} color="#fff" />}
            onPress={() => router.push('/companion')}
          />
        </Card>
      )}

      {/* ─── 1. CURRENT ACTIVE DIALER & ONLINE PRESENCE ────────────── */}
      {isLoading ? (
        <Card style={{ alignItems: 'center', paddingVertical: 24 }}>
          <ActivityIndicator color="#0d9488" />
          <Text style={{ color: '#64748b', marginTop: 10, fontSize: 13 }}>Checking active dialer device...</Text>
        </Card>
      ) : activeDevice ? (
        <Card
          style={{
            gap: 16,
            borderColor: activeOnline ? '#10b981' : '#ef4444',
            backgroundColor: activeOnline ? '#0c1a17' : '#181014',
          }}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
            <View style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                {activeOnline ? <Wifi size={20} color="#10b981" /> : <WifiOff size={20} color="#ef4444" />}
                <Text style={{ fontSize: 20, fontWeight: '800', color: '#f8fafc' }}>
                  {activeDevice.device_name}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Badge
                  label={activeOnline ? '🟢 Phone Connected' : '🔴 Phone Disconnected'}
                  variant={activeOnline ? 'success' : 'danger'}
                  size="sm"
                />
                <Badge label={activeDevice.platform.toUpperCase()} variant="info" size="sm" />
                <Badge
                  label={`SIM: ${activeDevice.selected_sim_label || 'System Default'}`}
                  variant="neutral"
                  size="sm"
                />
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Clock size={12} color="#94a3b8" />
                  <Text style={{ fontSize: 12, color: '#94a3b8' }}>
                    Last seen: {formatLastSeenAgo(activeDevice.last_seen_at)}
                  </Text>
                </View>
              </View>
            </View>

            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <Button
                title="🧪 Connection Test"
                onPress={handleRunConnectionTest}
                loading={triggerTestMutation.isPending}
                variant="primary"
                size="sm"
                icon={<Activity size={14} color="#fff" />}
              />
              <Button
                title="Disconnect"
                onPress={handleDisconnectActive}
                variant="danger"
                size="sm"
                icon={<Power size={14} color="#fff" />}
              />
            </View>
          </View>

          {/* Live Connection Test Checklist */}
          {(testStartMs || testError) && (
            <View
              style={{
                backgroundColor: '#090d16',
                borderRadius: 12,
                borderWidth: 1,
                borderColor: '#1e293b',
                padding: 14,
                gap: 8,
              }}
            >
              <Text style={{ fontSize: 13, fontWeight: '800', color: '#38bdf8' }}>
                Live Connection Test Diagnostic
              </Text>
              {testError ? (
                <Text style={{ fontSize: 12, color: '#f87171' }}>❌ {testError}</Text>
              ) : (
                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 12, color: testInsertOk ? '#34d399' : '#94a3b8' }}>
                    {testInsertOk ? '✅' : '⏳'} 1. DB insert OK ({testRequestId ? testRequestId.slice(0, 8) : '...'})
                  </Text>
                  <Text style={{ fontSize: 12, color: testReceivedOnPhone ? '#34d399' : '#fbbf24' }}>
                    {testReceivedOnPhone ? '✅' : '⏳'} 2. Realtime event received on phone
                  </Text>
                  <Text style={{ fontSize: 12, color: testPhoneAcked ? '#34d399' : '#fbbf24' }}>
                    {testPhoneAcked ? '✅' : '⏳'} 3. Phone acknowledged
                  </Text>
                  <Text style={{ fontSize: 12, color: testRoundTripMs !== null ? '#2dd4bf' : '#64748b', fontWeight: '700' }}>
                    {testRoundTripMs !== null
                      ? `⚡ 4. Round trip in ${testRoundTripMs} ms`
                      : testStatus === 'expired'
                        ? '❌ 4. Timed out (phone /companion tab may be closed or asleep)'
                        : '⏳ 4. Waiting for round-trip acknowledgment...'}
                  </Text>
                </View>
              )}
            </View>
          )}
        </Card>
      ) : (
        <Card style={{ gap: 10, borderColor: 'rgba(239, 68, 68, 0.4)', backgroundColor: '#181014' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <WifiOff size={22} color="#ef4444" />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: '#f87171' }}>
                No Active Mobile Connected
              </Text>
              <Text style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>
                Activate a saved device below or register your mobile phone first.
              </Text>
            </View>
          </View>
        </Card>
      )}

      {/* ─── 2A. INSTALL RESONIRA ANDROID APP (DOWNLOAD QR) ─────────── */}
      <Card style={{ gap: 14, borderColor: 'rgba(16, 185, 129, 0.4)' }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Smartphone size={18} color="#10b981" />
            <Text style={{ fontSize: 16, fontWeight: '800', color: '#f8fafc' }}>
              A. Install Resonira Android App
            </Text>
          </View>
          <Badge label="APK v1.0.0 • Android 10+" variant="success" size="sm" />
        </View>

        <View style={{ flexDirection: isCompact ? 'column' : 'row', gap: 16, alignItems: isCompact ? 'stretch' : 'center' }}>
          {Platform.OS === 'web' && (
            <View style={{ backgroundColor: '#ffffff', padding: 10, borderRadius: 12, alignSelf: isCompact ? 'center' : 'flex-start', alignItems: 'center', gap: 4 }}>
              <Image source={{ uri: downloadQrUrl }} style={{ width: 148, height: 148 }} />
              <Text style={{ fontSize: 10, fontWeight: '700', color: '#0f172a' }}>QR A: Download App</Text>
            </View>
          )}

          <View style={{ flex: isCompact ? undefined : 1, minWidth: 0, width: isCompact ? '100%' : undefined, gap: 10 }}>
            <Text style={{ fontSize: 13, color: '#cbd5e1', lineHeight: 19 }}>
              Scan <Text style={{ fontWeight: '700', color: '#34d399' }}>QR A</Text> on your Android phone to open the public download page and install the Resonira APK (never needs Netlify login).
            </Text>
            <View style={{ backgroundColor: '#090d16', borderRadius: 8, padding: 10, borderWidth: 1, borderColor: '#1e293b', gap: 4 }}>
              <Text style={{ fontSize: 11, color: '#64748b' }}>Public Download Page URL:</Text>
              <Text style={{ fontSize: 12, color: '#34d399', fontFamily: 'monospace' }} selectable>
                {downloadPageUrl}
              </Text>
              <Text style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>Direct Signed APK URL (v1.0.0):</Text>
              <Text style={{ fontSize: 12, color: '#94a3b8', fontFamily: 'monospace' }} selectable>
                {apkDirectUrl}
              </Text>
            </View>

            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <Button
                title="Download APK (v1.0.0)"
                size="sm"
                variant="success"
                icon={<Smartphone size={14} color="#fff" />}
                onPress={() => {
                  if (Platform.OS === 'web' && typeof window !== 'undefined') {
                    window.open(apkDirectUrl, '_blank');
                  } else {
                    Linking.openURL(apkDirectUrl).catch(() => {});
                  }
                }}
              />
              <Button
                title="Open /download Page"
                size="sm"
                variant="outline"
                icon={<ExternalLink size={13} color="#2dd4bf" />}
                onPress={() => router.push('/download')}
              />
            </View>
          </View>
        </View>
      </Card>

      {/* ─── 2B. PAIR EXISTING MOBILE (ONE-TIME PAIRING QR) ─────────── */}
      <Card style={{ gap: 14, borderColor: 'rgba(56, 189, 248, 0.35)' }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <QrCode size={18} color="#38bdf8" />
            <Text style={{ fontSize: 16, fontWeight: '800', color: '#f8fafc' }}>
              B. Pair Existing Mobile
            </Text>
          </View>
          <Badge
            label={hasValidPairToken ? 'Single-Use Token Ready' : 'Click Generate Pairing QR'}
            variant={hasValidPairToken ? 'info' : 'warning'}
            size="sm"
          />
        </View>

        <View style={{ flexDirection: isCompact ? 'column' : 'row', gap: 16, alignItems: isCompact ? 'stretch' : 'center' }}>
          {Platform.OS === 'web' && hasValidPairToken && (
            <View style={{ backgroundColor: '#ffffff', padding: 10, borderRadius: 12, alignSelf: isCompact ? 'center' : 'flex-start', alignItems: 'center', gap: 4 }}>
              <Image source={{ uri: pairQrImageUrl }} style={{ width: 148, height: 148 }} />
              <Text style={{ fontSize: 10, fontWeight: '700', color: '#0f172a' }}>QR B: Pair Device (5m)</Text>
            </View>
          )}

          <View style={{ flex: isCompact ? undefined : 1, minWidth: 0, width: isCompact ? '100%' : undefined, gap: 10 }}>
            <View style={{ gap: 4 }}>
              <Text style={{ fontSize: 12, color: '#94a3b8', fontWeight: '600' }}>
                Public Production Host URL
              </Text>
              <TextInput
                value={companionBaseUrl}
                onChangeText={handleSaveBaseUrl}
                placeholder="https://crm-9t61.netlify.app"
                placeholderTextColor="#475569"
                style={{
                  backgroundColor: '#090d16',
                  borderWidth: 1,
                  borderColor: '#334155',
                  borderRadius: 8,
                  padding: 10,
                  color: '#f8fafc',
                  fontSize: 13,
                  fontFamily: 'monospace',
                }}
              />
            </View>

            <View style={{ backgroundColor: '#090d16', borderRadius: 8, padding: 10, borderWidth: 1, borderColor: '#1e293b', gap: 4 }}>
              <Text style={{ fontSize: 11, color: '#64748b' }}>One-Time Device Pairing Link:</Text>
              <Text style={{ fontSize: 12, color: hasValidPairToken ? '#2dd4bf' : '#fbbf24', fontFamily: 'monospace' }} selectable>
                {hasValidPairToken ? pairUrl : 'Token consumed or expired — click "Generate Pairing QR" below'}
              </Text>
              <Text style={{ fontSize: 11, color: '#94a3b8' }}>
                Single-use & expires in 5 minutes{hasValidPairToken ? formatExpiryTime(activeDevice?.pairing_token_expires_at) : '.'}
              </Text>
            </View>

            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {activeDevice && (
                <Button
                  title="Generate Pairing QR"
                  size="sm"
                  variant="primary"
                  loading={isRefreshingQr}
                  icon={<QrCode size={13} color="#fff" />}
                  onPress={handleGenerateTimedQrLink}
                />
              )}
              <Button
                title="Copy Pairing URL"
                size="sm"
                variant="secondary"
                disabled={!hasValidPairToken}
                icon={<Copy size={13} color="#e2e8f0" />}
                onPress={handleCopyPairUrl}
              />
              <Button
                title="Open Companion"
                size="sm"
                variant="outline"
                icon={<ExternalLink size={13} color="#2dd4bf" />}
                onPress={() => router.push('/companion')}
              />
            </View>
          </View>
        </View>
      </Card>

      {/* ─── 3. SAVED MOBILE DEVICES & 1-CLICK SWITCHER ─────────────── */}
      <Card style={{ gap: 14 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View>
            <Text style={{ fontSize: 16, fontWeight: '800', color: '#f8fafc' }}>
              My Saved Mobile Devices
            </Text>
            <Text style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>
              Switching active device updates exclusive routing in Supabase
            </Text>
          </View>
          <Badge label={`${devicesList.length} Devices`} variant="neutral" size="sm" />
        </View>

        {devicesList.length === 0 ? (
          <View style={{ padding: 20, alignItems: 'center', backgroundColor: '#090d16', borderRadius: 10 }}>
            <Text style={{ fontSize: 13, color: '#64748b' }}>No saved devices yet. Register your phone below.</Text>
          </View>
        ) : (
          <View style={{ gap: 10 }}>
            {devicesList.map((dev) => {
              const online = isDeviceOnline(dev);
              return (
                <View
                  key={dev.id}
                  style={{
                    flexDirection: isCompact ? 'column' : 'row',
                    justifyContent: 'space-between',
                    alignItems: isCompact ? 'stretch' : 'center',
                    backgroundColor: dev.is_active ? 'rgba(16, 185, 129, 0.08)' : '#0d1724',
                    borderWidth: 1,
                    borderColor: dev.is_active ? (online ? '#10b981' : '#f59e0b') : '#1e293b',
                    borderRadius: 10,
                    padding: 12,
                    gap: 10,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: isCompact ? undefined : 1, minWidth: 0 }}>
                    <View
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: 18,
                        backgroundColor: dev.is_active ? 'rgba(16, 185, 129, 0.2)' : '#1e293b',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <Smartphone size={18} color={dev.is_active ? '#10b981' : '#94a3b8'} />
                    </View>
                    <View style={{ gap: 4, flex: 1, minWidth: 0 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                        <Text style={{ fontSize: 14, fontWeight: '700', color: '#f8fafc' }} numberOfLines={1}>
                          {dev.device_name}
                        </Text>
                        {dev.is_active && (
                          <Badge
                            label={online ? 'ACTIVE · ONLINE' : 'ACTIVE · OFFLINE'}
                            variant={online ? 'success' : 'warning'}
                            size="sm"
                          />
                        )}
                      </View>
                      <Text style={{ fontSize: 12, color: '#64748b' }}>
                        {dev.platform.toUpperCase()} · Last seen {formatLastSeenAgo(dev.last_seen_at)}
                      </Text>
                    </View>
                  </View>

                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: isCompact ? 'space-between' : 'flex-end', gap: 8 }}>
                    {dev.is_active ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6, backgroundColor: 'rgba(16, 185, 129, 0.15)' }}>
                        <Check size={14} color="#10b981" />
                        <Text style={{ fontSize: 12, fontWeight: '700', color: '#10b981' }}>Active Route</Text>
                      </View>
                    ) : (
                      <Button
                        title={isSwitching === dev.id ? 'Switching...' : '⚡ Switch to this Mobile'}
                        size="sm"
                        variant="secondary"
                        loading={isSwitching === dev.id}
                        onPress={() => handleSwitchActiveDevice(dev)}
                      />
                    )}

                    <Pressable
                      onPress={() => handleDeleteDevice(dev.id, dev.device_name)}
                      style={{ padding: 8, borderRadius: 6, backgroundColor: 'rgba(239, 68, 68, 0.1)' }}
                    >
                      <Trash2 size={15} color="#ef4444" />
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </Card>

      {/* ─── 4. REGISTER & CONNECT A NEW MOBILE PHONE ──────────────── */}
      <Card style={{ gap: 14 }}>
        <Text style={{ fontSize: 16, fontWeight: '800', color: '#f8fafc' }}>
          Register New Mobile Device
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {POPULAR_BRANDS.map((b) => (
            <Pressable
              key={b.name}
              onPress={() => {
                setDeviceName(b.name);
                setPlatform(b.platform);
              }}
              style={{
                paddingVertical: 7,
                paddingHorizontal: 12,
                borderRadius: 8,
                backgroundColor: deviceName === b.name ? '#0d9488' : '#1e293b',
                borderWidth: 1,
                borderColor: deviceName === b.name ? '#2dd4bf' : '#334155',
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: '600', color: deviceName === b.name ? '#ffffff' : '#94a3b8' }}>
                {b.name}
              </Text>
            </Pressable>
          ))}
        </View>

        <TextInput
          value={deviceName}
          onChangeText={setDeviceName}
          placeholder="e.g. Realme Narzo N65"
          placeholderTextColor="#475569"
          style={{
            backgroundColor: '#090d16',
            borderWidth: 1,
            borderColor: '#334155',
            borderRadius: 8,
            padding: 12,
            color: '#f8fafc',
            fontSize: 14,
          }}
        />

        <Button
          title={isRegistering ? 'Registering Device...' : `Save & Activate "${deviceName}"`}
          onPress={handleRegisterNewDevice}
          loading={isRegistering}
          variant="primary"
          size="lg"
          icon={<PhoneCall size={18} color="#fff" />}
        />

        {Platform.OS === 'web' && (
          <Button
            title={`Test Local Mac Dialer (${phoneNumber})`}
            onPress={() => triggerDirectTel(phoneNumber)}
            variant="ghost"
            size="sm"
          />
        )}
      </Card>
    </ScrollView>
  );
}
