// ==============================================================================
// Resonira CRM: Dedicated Web/PWA Mobile Dialer Companion Route (/companion)
// - /companion?pair=<token> linking + 15s heartbeat
// - Enable Call Alerts: AudioContext unlock + Wake Lock + VAPID PushManager
// - Fast mode toggle (full-screen 1-tap synchronous tel: overlay)
// - Realtime + 3s polling listener + Service Worker push-click receiver
// ==============================================================================

import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  Pressable,
  TextInput,
  ActivityIndicator,
  Platform,
  Switch,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Smartphone,
  Bell,
  Wifi,
  WifiOff,
  ArrowLeft,
  Zap,
} from 'lucide-react-native';
import { useAuth } from '@/features/auth/AuthContext';
import LoginScreen from '../(auth)/login';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { useToast } from '@/components/ui/Toast';
import { IncomingCallOverlay } from '@/components/calls/IncomingCallOverlay';
import { useDialerListener } from '@/features/calling/useCallRequest';
import {
  claimPairingTokenDb,
  fetchAgentDevicesDb,
  registerOrPairDeviceDb,
  setActiveDeviceExclusiveDb,
  updateDeviceDb,
  useCompanionHeartbeat,
} from '@/features/calling/useDevicePresence';
import {
  getStoredPairedDeviceId,
  setStoredPairedDeviceId,
  debugCallingLog,
} from '@/lib/calling/telephony';
import { ringtone } from '@/lib/calling/ringtone';
import {
  enableCompanionAlerts,
  getExistingWebPushSubscription,
  listenServiceWorkerMessages,
  registerServiceWorker,
  requestWakeLock,
  isWakeLockActive,
} from '@/lib/calling/alerts';
import { getFastModeEnabled, setFastModeEnabled } from '@/lib/calling/nativeDialer';
import { Device, DevicePlatform } from '@/lib/supabase/types';

function detectDefaultDeviceLabel(): { name: string; platform: DevicePlatform } {
  if (typeof navigator !== 'undefined') {
    const ua = navigator.userAgent || '';
    if (/iPhone|iPad|iPod/i.test(ua)) return { name: 'Apple iPhone (iOS PWA)', platform: 'ios' };
    if (/Realme|RMX/i.test(ua)) return { name: 'Realme Mobile (Chrome)', platform: 'android' };
    if (/OnePlus/i.test(ua)) return { name: 'OnePlus Mobile (Chrome)', platform: 'android' };
    if (/Samsung|SM-/i.test(ua)) return { name: 'Samsung Galaxy (Chrome)', platform: 'android' };
    if (/Android/i.test(ua)) return { name: 'Android Mobile (Chrome)', platform: 'android' };
  }
  return { name: 'Mobile Companion (Web)', platform: 'web' };
}

export default function CompanionScreen() {
  const { user, profile, isLoading: authLoading, signOut } = useAuth();
  const { showToast } = useToast();
  const router = useRouter();
  const params = useLocalSearchParams<{
    pair?: string;
    call?: string;
    decline?: string;
    callRequestId?: string;
  }>();

  const searchObj =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;

  const urlPairToken = params.pair || searchObj?.get('pair') || undefined;
  const urlCallId = params.call || params.callRequestId || searchObj?.get('call') || undefined;
  const urlDeclineId = params.decline || searchObj?.get('decline') || undefined;

  const [devices, setDevices] = useState<Device[]>([]);
  const [pairedDevice, setPairedDevice] = useState<Device | null>(null);
  const [loadingDevices, setLoadingDevices] = useState(true);
  const [isRegistering, setIsRegistering] = useState(false);

  const defaults = detectDefaultDeviceLabel();
  const [customDeviceName, setCustomDeviceName] = useState(defaults.name);
  const [customPlatform] = useState<DevicePlatform>(defaults.platform);

  // Companion readiness states
  const [audioUnlocked, setAudioUnlocked] = useState(ringtone.isUnlocked());
  const [notifStatus, setNotifStatus] = useState<string>(
    typeof window !== 'undefined' && 'Notification' in window ? window.Notification.permission : 'unsupported'
  );
  const [wakeLockOn, setWakeLockOn] = useState(isWakeLockActive());
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [fastMode, setFastMode] = useState(getFastModeEnabled());

  // 0. Register Service Worker on web & check existing PushManager subscription
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    registerServiceWorker();
    getExistingWebPushSubscription().then((sub) => {
      if (sub) setPushSubscribed(true);
    });
  }, []);

  // 1. Load devices & auto-claim ?pair=<token> once authenticated
  useEffect(() => {
    if (!profile) return;
    let active = true;

    async function initPairing() {
      setLoadingDevices(true);
      try {
        if (urlPairToken) {
          debugCallingLog('companion', `Claiming pair token=${urlPairToken}`);
          const claimed = await claimPairingTokenDb(profile!.id, urlPairToken);
          if (claimed && active) {
            setPairedDevice(claimed);
            setPushSubscribed(Boolean(claimed.push_subscription));
            showToast('success', `Paired to ${claimed.device_name}`, 'This phone is now your active dialer.');
          } else if (active) {
            showToast('error', 'Pairing Link Not Found', 'Select or register this phone below.');
          }
        }

        const list = await fetchAgentDevicesDb(profile!.id);
        if (!active) return;
        setDevices(list);

        if (!urlPairToken) {
          const storedId = getStoredPairedDeviceId();
          const match =
            (storedId ? list.find((d) => d.id === storedId) : null) ||
            list.find((d) => d.is_active) ||
            null;
          if (match) {
            setPairedDevice(match);
            setStoredPairedDeviceId(match.id);
            setPushSubscribed(Boolean(match.push_subscription));
            if (!match.is_active) {
              await setActiveDeviceExclusiveDb(profile!.id, match.id);
            }
          }
        }
      } catch (err: any) {
        debugCallingLog('companion.initPairing', 'Error:', err?.message);
      } finally {
        if (active) setLoadingDevices(false);
      }
    }

    initPairing();
    return () => {
      active = false;
    };
  }, [profile?.id, urlPairToken]);

  // 2. Heartbeat every 15s while companion is open
  const { lastHeartbeatAt } = useCompanionHeartbeat(
    pairedDevice?.id || null,
    Boolean(profile && pairedDevice)
  );

  // 3. Re-acquire wake lock when returning to foreground
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const onVisibility = async () => {
      if (document.visibilityState === 'visible' && audioUnlocked) {
        const locked = await requestWakeLock();
        setWakeLockOn(locked);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [audioUnlocked]);

  // 4. Realtime + 3s Polling Call Listener
  const {
    incomingCall,
    isDialing,
    connectionState,
    lastEventAt,
    acceptCall,
    declineCall,
    handleExternalCallRequestId,
  } = useDialerListener({
    agentId: profile?.id || null,
    deviceId: pairedDevice?.id || null,
    isActive: Boolean(profile && pairedDevice),
    authKey: user?.id || profile?.id || null,
    onTestRequestHandled: () => {
      showToast('success', 'Connection Test Received', 'Desktop test ping acknowledged cleanly.');
    },
  });

  // 5. Handle push-notification deep links (?call=, ?decline=) & Service Worker postMessage
  useEffect(() => {
    if (!profile || !pairedDevice) return;

    if (urlCallId) {
      handleExternalCallRequestId(urlCallId, 'call');
    } else if (urlDeclineId) {
      handleExternalCallRequestId(urlDeclineId, 'decline');
    }

    return listenServiceWorkerMessages((msg) => {
      if (!msg.callRequestId) return;
      if (msg.type === 'DECLINE_PUSH_CALL') {
        handleExternalCallRequestId(msg.callRequestId, 'decline');
      } else if (msg.type === 'INCOMING_PUSH_CALL') {
        handleExternalCallRequestId(msg.callRequestId, 'call');
      }
    });
  }, [profile?.id, pairedDevice?.id, urlCallId, urlDeclineId, handleExternalCallRequestId]);

  const handleEnableAlerts = async () => {
    const res = await enableCompanionAlerts();
    setAudioUnlocked(res.audioUnlocked);
    setNotifStatus(res.notificationPermission);
    setWakeLockOn(res.wakeLockActive);

    if (res.pushSubscription && pairedDevice) {
      await updateDeviceDb(pairedDevice.id, {
        push_subscription: res.pushSubscription,
        last_seen_at: new Date().toISOString(),
      });
      setPushSubscribed(true);
      showToast('success', 'Call Alerts & Web Push Enabled 🔔', 'Locked-screen push, ringtone, and alerts are active.');
    } else if (res.pushError) {
      showToast('info', 'Audio Unlocked (Push Notice)', res.pushError);
    } else if (res.audioUnlocked) {
      showToast('success', 'Call Alerts Enabled 🔔', 'Ringtone audio and foreground alerts are active.');
    }
  };

  const handleToggleFastMode = (val: boolean) => {
    setFastMode(val);
    setFastModeEnabled(val);
  };

  const handleSelectDevice = async (dev: Device) => {
    if (!profile) return;
    try {
      const updated = await setActiveDeviceExclusiveDb(profile.id, dev.id);
      const chosen = updated || { ...dev, is_active: true };
      setPairedDevice(chosen);
      setStoredPairedDeviceId(chosen.id);
      setPushSubscribed(Boolean(chosen.push_subscription));
      const list = await fetchAgentDevicesDb(profile.id);
      setDevices(list);
      showToast('success', `Active Phone: ${chosen.device_name}`, 'Incoming desktop calls will ring on this phone.');
    } catch (err: any) {
      showToast('error', 'Activation Failed', err.message);
    }
  };

  const handleRegisterThisPhone = async () => {
    if (!profile || !customDeviceName.trim()) return;
    setIsRegistering(true);
    try {
      const existingSub = await getExistingWebPushSubscription();
      const created = await registerOrPairDeviceDb({
        agentId: profile.id,
        deviceName: customDeviceName.trim(),
        platform: customPlatform,
      });
      if (existingSub) {
        await updateDeviceDb(created.id, { push_subscription: existingSub });
        setPushSubscribed(true);
      }
      setPairedDevice(created);
      setStoredPairedDeviceId(created.id);
      const list = await fetchAgentDevicesDb(profile.id);
      setDevices(list);
      showToast('success', `Paired ${created.device_name}`, 'Now listening for live call requests.');
    } catch (err: any) {
      showToast('error', 'Registration Failed', err.message);
    } finally {
      setIsRegistering(false);
    }
  };

  if (authLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: '#090d16', justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" color="#0d9488" />
        <Text style={{ color: '#94a3b8', marginTop: 12 }}>Loading Companion Dialer...</Text>
      </View>
    );
  }

  if (!user) {
    return <LoginScreen />;
  }

  const rtBadgeVariant =
    connectionState === 'connected'
      ? 'success'
      : connectionState === 'reconnecting' || connectionState === 'connecting'
        ? 'warning'
        : 'danger';

  const rtBadgeLabel =
    connectionState === 'connected'
      ? 'Realtime Connected'
      : connectionState === 'reconnecting'
        ? 'Reconnecting...'
        : connectionState === 'connecting'
          ? 'Connecting...'
          : 'Standby';

  return (
    <View style={{ flex: 1, backgroundColor: '#090d16' }}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: Platform.OS === 'ios' ? 54 : 24, gap: 18 }}>
        {/* Top Bar */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: '#0d9488', alignItems: 'center', justifyContent: 'center' }}>
              <Smartphone size={22} color="#fff" />
            </View>
            <View>
              <Text style={{ fontSize: 19, fontWeight: '800', color: '#f8fafc' }}>
                Mobile Dialer Companion
              </Text>
              <Text style={{ fontSize: 12, color: '#94a3b8' }}>
                Signed in as {profile?.email}
              </Text>
            </View>
          </View>

          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button
              title="CRM Home"
              size="sm"
              variant="outline"
              icon={<ArrowLeft size={14} color="#2dd4bf" />}
              onPress={() => router.replace('/')}
            />
            <Button title="Sign Out" size="sm" variant="ghost" onPress={signOut} />
          </View>
        </View>

        {/* Realtime, Web Push & Fast Mode Card */}
        <Card style={{ gap: 14, borderColor: connectionState === 'connected' ? '#10b981' : '#f59e0b' }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {connectionState === 'connected' ? (
                <Wifi size={18} color="#10b981" />
              ) : (
                <WifiOff size={18} color="#f59e0b" />
              )}
              <Text style={{ fontSize: 15, fontWeight: '800', color: '#f8fafc' }}>
                {pairedDevice ? pairedDevice.device_name : 'No Device Selected'}
              </Text>
            </View>
            <Badge label={rtBadgeLabel} variant={rtBadgeVariant} size="sm" />
          </View>

          <Button
            title={
              audioUnlocked && pushSubscribed
                ? '✅ Alerts & Web Push Active (Refresh)'
                : '🔔 Enable Call Alerts & Web Push'
            }
            size="lg"
            variant={audioUnlocked ? 'secondary' : 'success'}
            icon={<Bell size={18} color="#fff" />}
            onPress={handleEnableAlerts}
          />

          {/* Required Companion Status Indicators */}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Badge
              label={audioUnlocked ? '🔊 Alerts enabled' : '🔇 Alerts locked'}
              variant={audioUnlocked ? 'success' : 'warning'}
              size="sm"
            />
            <Badge
              label={pushSubscribed ? '📲 Push subscribed' : '🔕 Push not subscribed'}
              variant={pushSubscribed ? 'success' : 'neutral'}
              size="sm"
            />
            <Badge label={`📡 ${rtBadgeLabel}`} variant={rtBadgeVariant} size="sm" />
            <Badge
              label={wakeLockOn ? '☀️ Wake Lock On' : '🌙 Wake Lock Off'}
              variant={wakeLockOn ? 'success' : 'neutral'}
              size="sm"
            />
            <Badge
              label={`💓 Last heartbeat: ${lastHeartbeatAt ? new Date(lastHeartbeatAt).toLocaleTimeString() : 'Pending'}`}
              variant="info"
              size="sm"
            />
            {lastEventAt && (
              <Badge label={`Last Signal: ${new Date(lastEventAt).toLocaleTimeString()}`} variant="info" size="sm" />
            )}
          </View>

          {/* Fast Mode Toggle */}
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              backgroundColor: '#090d16',
              borderRadius: 10,
              borderWidth: 1,
              borderColor: '#1e293b',
              padding: 12,
              gap: 12,
            }}
          >
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 14, fontWeight: '700', color: '#f8fafc' }}>
                Fast mode (Full-screen 1-tap CALL)
              </Text>
              <Text style={{ fontSize: 11, color: '#94a3b8', marginTop: 2, lineHeight: 16 }}>
                When ON, incoming calls open a full-screen CALL button that triggers tel: synchronously before updating Supabase.
              </Text>
            </View>
            <Switch
              value={fastMode}
              onValueChange={handleToggleFastMode}
              trackColor={{ false: '#334155', true: '#0d9488' }}
              thumbColor="#f8fafc"
            />
          </View>
        </Card>

        {/* Paired Device Selection / Registration */}
        <Card style={{ gap: 14 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 15, fontWeight: '800', color: '#f8fafc' }}>
              Linked Phone Identity
            </Text>
            {loadingDevices && <ActivityIndicator size="small" color="#0d9488" />}
          </View>

          {devices.length > 0 && (
            <View style={{ gap: 8 }}>
              {devices.map((dev) => {
                const isSelected = pairedDevice?.id === dev.id;
                return (
                  <Pressable
                    key={dev.id}
                    onPress={() => handleSelectDevice(dev)}
                    style={{
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: 12,
                      borderRadius: 10,
                      backgroundColor: isSelected ? 'rgba(16, 185, 129, 0.1)' : '#090d16',
                      borderWidth: 1,
                      borderColor: isSelected ? '#10b981' : '#1e293b',
                    }}
                  >
                    <View>
                      <Text style={{ fontSize: 14, fontWeight: '700', color: '#f8fafc' }}>
                        {dev.device_name}
                      </Text>
                      <Text style={{ fontSize: 11, color: '#64748b' }}>
                        {dev.platform.toUpperCase()} · {dev.is_active ? 'Active Route' : 'Standby'}
                      </Text>
                    </View>
                    {isSelected ? (
                      <Badge label="This Phone" variant="success" size="sm" />
                    ) : (
                      <Text style={{ fontSize: 12, fontWeight: '700', color: '#38bdf8' }}>Use This Phone</Text>
                    )}
                  </Pressable>
                );
              })}
            </View>
          )}

          {/* Register New Phone Form */}
          <View style={{ borderTopWidth: 1, borderTopColor: '#1e293b', paddingTop: 12, gap: 10 }}>
            <Text style={{ fontSize: 12, fontWeight: '600', color: '#94a3b8' }}>
              Or Register This Phone as a New Dialer
            </Text>
            <TextInput
              value={customDeviceName}
              onChangeText={setCustomDeviceName}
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
              title={isRegistering ? 'Pairing Phone...' : `Pair "${customDeviceName}" & Start Listening`}
              size="md"
              variant="primary"
              loading={isRegistering}
              icon={<Zap size={16} color="#fff" />}
              onPress={handleRegisterThisPhone}
            />
          </View>
        </Card>

        {/* Platform Behavior Guide */}
        <Card style={{ gap: 8, borderColor: 'rgba(56, 189, 248, 0.25)' }}>
          <Text style={{ fontSize: 13, fontWeight: '700', color: '#38bdf8' }}>
            How Calling Works by Platform (PWA / Web)
          </Text>
          <Text style={{ fontSize: 12, color: '#94a3b8', lineHeight: 18 }}>
            • Android Chrome (installed PWA): Push notifications work when locked or backgrounded; one tap on the notification or overlay dials. Tap-free opening of the dialer from a notification is best-effort and depends on the browser.
          </Text>
          <Text style={{ fontSize: 12, color: '#94a3b8', lineHeight: 18 }}>
            • iOS (Safari 16.4+): Web Push only works if this site is added to your Home Screen via Share -&gt; Add to Home Screen; dialing always requires a tap.
          </Text>
          <Text style={{ fontSize: 12, color: '#94a3b8', lineHeight: 18 }}>
            • Plain browser tab (not installed): Works only while the tab stays open and the screen is unlocked (via Realtime + 3s polling).
          </Text>
        </Card>
      </ScrollView>

      {/* Incoming Call Overlay */}
      {incomingCall && (
        <IncomingCallOverlay
          visible={Boolean(incomingCall)}
          customerName={incomingCall.customer_name}
          businessName={incomingCall.business_name}
          phoneNumber={incomingCall.phone_number}
          customerCity={incomingCall.customer_city}
          fastMode={fastMode}
          isDialing={isDialing}
          onAccept={() => acceptCall(incomingCall.id, incomingCall.phone_number)}
          onDecline={() => declineCall(incomingCall.id)}
        />
      )}
    </View>
  );
}
