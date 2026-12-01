// ==============================================================================
// Resonira CRM: Unified Mobile Companion Route (/companion)
// - Native Android APK: Permissions onboarding, Foreground Service, Auto-Dial
//   (zero-tap ACTION_CALL), Dual-SIM selector, 15s heartbeat, Local Dial Log
// - Mobile Web / iOS Browser: PWA 1-tap Fast Mode overlay + Web Push + APK link
// ==============================================================================

import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  Pressable,
  TextInput,
  ActivityIndicator,
  Platform,
  Switch,
  useWindowDimensions,
  Image,
  Linking,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Smartphone,
  Bell,
  Wifi,
  WifiOff,
  ArrowLeft,
  Zap,
  ShieldCheck,
  Download,
  History,
  Activity,
} from 'lucide-react-native';
import { supabase } from '@/lib/supabase/client';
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
  loadStoredPairedDeviceId,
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
import {
  AndroidPermissionsStatus,
  BackgroundDiagnostics,
  DialAttemptLog,
  SimSlotInfo,
  checkAndroidPermissions,
  getAutoDialEnabled,
  getAvailableSimSlots,
  getDialLogs,
  getFastModeEnabled,
  getManufacturerGuide,
  getNativeBackgroundDiagnostics,
  getSelectedSimSlot,
  hasNativeDirectCall,
  loadAutoDialEnabled,
  loadSelectedSimSlot,
  openOemAutostartSettings,
  refreshNativeFcmToken,
  requestAndroidRuntimePermissions,
  requestBatteryOptimizationExemption,
  requestOverlayPermissionSetting,
  setAutoDialEnabled,
  setFastModeEnabled,
  setSelectedSimSlot,
  startDialerForegroundService,
  stopDialerForegroundService,
  syncNativeBackgroundConfig,
  triggerNativeBackgroundTest,
} from '@/lib/calling/nativeDialer';
import { initNativeBackgroundPushTask } from '@/lib/calling/backgroundPush';
import { Device, DevicePlatform } from '@/lib/supabase/types';

function detectDefaultDeviceLabel(): { name: string; platform: DevicePlatform } {
  if (Platform.OS === 'android') return { name: 'Resonira Android Dialer', platform: 'android' };
  if (Platform.OS === 'ios') return { name: 'Apple iPhone (iOS PWA)', platform: 'ios' };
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
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isCompact = width < 640;
  const params = useLocalSearchParams<{
    pair?: string;
    call?: string;
    decline?: string;
    callRequestId?: string;
  }>();

  const searchObj =
    Platform.OS === 'web' && typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search)
      : null;

  const urlPairToken = params.pair || searchObj?.get('pair') || undefined;
  const urlCallId = params.call || params.callRequestId || searchObj?.get('call') || undefined;
  const urlDeclineId = params.decline || searchObj?.get('decline') || undefined;

  const isNativeAndroid = Platform.OS === 'android' && hasNativeDirectCall();
  const isAndroidWebBrowser =
    Platform.OS === 'web' &&
    typeof navigator !== 'undefined' &&
    /Android/i.test(navigator.userAgent || '');

  const [devices, setDevices] = useState<Device[]>([]);
  const [pairedDevice, setPairedDevice] = useState<Device | null>(null);
  const [loadingDevices, setLoadingDevices] = useState(true);
  const [isRegistering, setIsRegistering] = useState(false);

  const defaults = detectDefaultDeviceLabel();
  const [customDeviceName, setCustomDeviceName] = useState(defaults.name);
  const [customPlatform] = useState<DevicePlatform>(defaults.platform);

  // Web & Native Alert states
  const [audioUnlocked, setAudioUnlocked] = useState(isNativeAndroid || ringtone.isUnlocked());
  const [wakeLockOn, setWakeLockOn] = useState(isNativeAndroid || isWakeLockActive());
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [fastMode, setFastMode] = useState(getFastModeEnabled());

  // Native Android Auto-Dial, Permissions, Dual-SIM, Foreground Service & Dial Log
  const [autoDial, setAutoDial] = useState(getAutoDialEnabled());
  const [simSlot, setSimSlot] = useState<number | null>(getSelectedSimSlot());
  const [simSlots, setSimSlots] = useState<SimSlotInfo[]>([]);
  const [perms, setPerms] = useState<AndroidPermissionsStatus | null>(null);
  const [diag, setDiag] = useState<BackgroundDiagnostics | null>(null);
  const [testingBg, setTestingBg] = useState(false);
  const [bgTestResult, setBgTestResult] = useState<string | null>(null);
  const [fgServiceRunning, setFgServiceRunning] = useState(false);
  const [dialLogs, setDialLogs] = useState<DialAttemptLog[]>([]);

  const refreshDialLogs = useCallback(() => {
    getDialLogs().then(setDialLogs).catch(() => {});
  }, []);

  const refreshAndroidState = useCallback(async () => {
    if (!isNativeAndroid) return;
    const p = await checkAndroidPermissions();
    setPerms(p);
    const d = await getNativeBackgroundDiagnostics();
    if (d) {
      setDiag(d);
      setFgServiceRunning(d.foregroundServiceRunning);
    }
    const slots = await getAvailableSimSlots();
    setSimSlots(slots);
    const savedAuto = await loadAutoDialEnabled();
    setAutoDial(savedAuto);
    const savedSim = await loadSelectedSimSlot();
    setSimSlot(savedSim);
  }, [isNativeAndroid]);

  // 0. Init Web SW / Native Background Push Task & Foreground Service
  useEffect(() => {
    refreshDialLogs();
    if (Platform.OS === 'web') {
      registerServiceWorker();
      getExistingWebPushSubscription().then((sub) => {
        if (sub) setPushSubscribed(true);
      });
    } else if (isNativeAndroid) {
      initNativeBackgroundPushTask();
      refreshAndroidState();
    }
  }, [isNativeAndroid, refreshAndroidState, refreshDialLogs]);

  // 1. Load devices & auto-claim ?pair=<token> (5m expiry) once authenticated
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
            setPushSubscribed(Boolean(claimed.push_subscription || claimed.expo_push_token?.startsWith('Expo')));
            showToast('success', `Paired to ${claimed.device_name}`, 'This phone is now your active dialer.');
          } else if (active) {
            showToast('error', 'Pairing Link Not Found', 'Select or register this phone below.');
          }
        }

        const list = await fetchAgentDevicesDb(profile!.id);
        if (!active) return;
        setDevices(list);

        if (!urlPairToken) {
          const storedId = (await loadStoredPairedDeviceId()) || getStoredPairedDeviceId();
          let match =
            (storedId ? list.find((d) => d.id === storedId) : null) ||
            list.find((d) => d.is_active) ||
            null;

          // Auto-register native Android app on first sign-in if no Android device exists yet
          if (!match && isNativeAndroid) {
            match = await registerOrPairDeviceDb({
              agentId: profile!.id,
              deviceName: customDeviceName,
              platform: 'android',
            });
            setDevices((prev) => [match!, ...prev]);
          }

          if (match) {
            setPairedDevice(match);
            setStoredPairedDeviceId(match.id);
            setPushSubscribed(Boolean(match.push_subscription || match.expo_push_token?.startsWith('Expo')));
            if (!match.is_active) {
              await setActiveDeviceExclusiveDb(profile!.id, match.id);
            }
          }
        }
      } catch (err: any) {
        showToast('error', 'Pairing Notice', err?.message || 'Could not pair device');
      } finally {
        if (active) setLoadingDevices(false);
      }
    }

    initPairing();
    return () => {
      active = false;
    };
  }, [profile?.id, urlPairToken, isNativeAndroid]);

  // Start Android Foreground Service + sync native config + register FCM/Expo push token
  useEffect(() => {
    if (!isNativeAndroid || !profile || !pairedDevice) return;
    let active = true;

    async function syncAndBootNative() {
      const { data } = await supabase.auth.getSession();
      const session = data?.session;
      if (session?.access_token) {
        await syncNativeBackgroundConfig({
          supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL || '',
          supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '',
          accessToken: session.access_token,
          refreshToken: session.refresh_token || '',
          expiresAtSec: session.expires_at,
          agentId: profile!.id,
          deviceId: pairedDevice!.id,
          deviceName: pairedDevice!.device_name,
          autoDialEnabled: autoDial,
          selectedSimSlot: simSlot,
        });
      }

      if (autoDial) {
        const ok = await startDialerForegroundService().catch(() => false);
        if (active) setFgServiceRunning(ok);
      }

      const fcmToken = await refreshNativeFcmToken();
      if (fcmToken && active) {
        setPushSubscribed(true);
        await updateDeviceDb(pairedDevice!.id, {
          fcm_token: fcmToken,
          last_seen_at: new Date().toISOString(),
        });
      }

      const res = await enableCompanionAlerts();
      if (res.expoPushToken && active) {
        setPushSubscribed(true);
        await updateDeviceDb(pairedDevice!.id, {
          expo_push_token: res.expoPushToken,
          last_seen_at: new Date().toISOString(),
        });
      }

      if (active) refreshAndroidState();
    }

    syncAndBootNative();
    return () => {
      active = false;
    };
  }, [isNativeAndroid, profile?.id, pairedDevice?.id, autoDial, simSlot, refreshAndroidState]);

  // 2. Heartbeat every 15s while companion is open
  const { lastHeartbeatAt } = useCompanionHeartbeat(
    pairedDevice?.id || null,
    Boolean(profile && pairedDevice)
  );

  // 3. Re-acquire wake lock / refresh permissions on foreground return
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
    isActiveDevice: Boolean(pairedDevice?.is_active),
    isActive: Boolean(profile && pairedDevice),
    authKey: user?.id || profile?.id || null,
    autoDialEnabled: isNativeAndroid ? autoDial : false,
    simSlot,
    onTestRequestHandled: () => {
      showToast('success', 'Connection Test Received', 'Desktop test ping acknowledged cleanly.');
    },
    onDialLogged: refreshDialLogs,
  });

  // 5. Handle push deep links (?call=, ?decline=) & SW messages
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
    setWakeLockOn(res.wakeLockActive);

    if (res.expoPushToken && pairedDevice) {
      await updateDeviceDb(pairedDevice.id, {
        expo_push_token: res.expoPushToken,
        last_seen_at: new Date().toISOString(),
      });
      setPushSubscribed(true);
      showToast('success', 'Native Push Active 🔔', 'High-priority FCM alerts enabled for background calls.');
      return;
    }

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

  const handleGrantRuntimePermissions = async () => {
    const res = await requestAndroidRuntimePermissions();
    await refreshAndroidState();
    await handleEnableAlerts();
    if (res.callPhone && res.readPhoneState) {
      showToast('success', 'Phone Permissions Granted', 'Zero-tap auto-dial & call state detection ready.');
    } else {
      showToast('error', 'Permission Missing', 'Grant CALL_PHONE and READ_PHONE_STATE for zero-tap dialing.');
    }
  };

  const handleToggleAutoDial = async (val: boolean) => {
    setAutoDial(val);
    setAutoDialEnabled(val);
    if (isNativeAndroid) {
      if (val) {
        const ok = await startDialerForegroundService().catch(() => false);
        setFgServiceRunning(ok);
      } else {
        await stopDialerForegroundService().catch(() => false);
        setFgServiceRunning(false);
      }
      if (profile && pairedDevice) {
        const { data } = await supabase.auth.getSession();
        if (data?.session?.access_token) {
          await syncNativeBackgroundConfig({
            supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL || '',
            supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '',
            accessToken: data.session.access_token,
            refreshToken: data.session.refresh_token || '',
            expiresAtSec: data.session.expires_at,
            agentId: profile.id,
            deviceId: pairedDevice.id,
            autoDialEnabled: val,
            selectedSimSlot: simSlot,
          });
        }
      }
      refreshAndroidState();
    }
    showToast('info', val ? 'Auto-dial Active' : 'Auto-dial Paused', val ? 'Foreground service active: calls will dial automatically from SIM.' : 'Foreground listener paused: incoming calls show 1-tap screen when open.');
  };

  const handleSelectSim = async (slotIndex: number | null) => {
    setSimSlot(slotIndex);
    setSelectedSimSlot(slotIndex);
    const matched = simSlots.find((s) => s.slotIndex === slotIndex);
    const label = slotIndex === null ? 'Android Default SIM' : matched?.label || `SIM ${slotIndex + 1}`;
    if (pairedDevice) {
      updateDeviceDb(pairedDevice.id, {
        selected_sim_slot: slotIndex,
        selected_sim_label: label,
      }).catch(() => {});
    }
    showToast('success', 'SIM Preference Saved', slotIndex === null ? 'Using Android Default SIM' : `Using ${label}`);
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
      setPushSubscribed(Boolean(chosen.push_subscription || chosen.expo_push_token?.startsWith('Expo')));
      const list = await fetchAgentDevicesDb(profile.id);
      setDevices(list);
      showToast('success', `Active Phone: ${chosen.device_name}`, 'Incoming desktop calls will route to this phone.');
    } catch (err: any) {
      showToast('error', 'Activation Failed', err.message);
    }
  };

  const handleRegisterThisPhone = async () => {
    if (!profile || !customDeviceName.trim()) return;
    setIsRegistering(true);
    try {
      const existingSub = Platform.OS === 'web' ? await getExistingWebPushSubscription() : null;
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

  const allNativePermsOk = Boolean(
    perms?.callPhone &&
      perms?.readPhoneState &&
      perms?.postNotifications &&
      perms?.batteryOptimizationIgnored &&
      perms?.overlayAllowed
  );

  return (
    <View style={{ flex: 1, backgroundColor: '#090d16' }}>
      <ScrollView
        contentContainerStyle={{
          padding: isCompact ? 14 : 20,
          paddingTop: Math.max(insets.top, Platform.OS === 'ios' ? 48 : 16) + 6,
          paddingBottom: Math.max(insets.bottom, 24) + 16,
          gap: 16,
        }}
      >
        {/* Top Bar */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1, minWidth: 0 }}>
            <View style={{ width: 42, height: 42, borderRadius: 10, backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center', padding: 3, flexShrink: 0 }}>
              <Image
                source={require('@/assets/resonira-logo.png')}
                style={{ width: 36, height: 36 }}
                resizeMode="contain"
              />
            </View>
            <View style={{ flexShrink: 1, minWidth: 0 }}>
              <Text style={{ fontSize: isCompact ? 17 : 19, fontWeight: '800', color: '#f8fafc' }} numberOfLines={1}>
                {isNativeAndroid ? 'Resonira Dialer' : 'Mobile Dialer Companion'}
              </Text>
              <Text style={{ fontSize: 12, color: '#94a3b8' }} numberOfLines={1}>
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

        {/* Android Mobile Web Banner prompting native APK launch or install */}
        {isAndroidWebBrowser && (
          <Card style={{ gap: 10, borderColor: '#38bdf8', backgroundColor: '#0c192c' }}>
            <Text style={{ fontSize: 14, fontWeight: '800', color: '#38bdf8' }}>
              {urlPairToken ? 'Open Pairing Link in Resonira Android App' : 'Install Resonira Android App for Automatic Calling'}
            </Text>
            <Text style={{ fontSize: 12, color: '#cbd5e1', lineHeight: 18 }}>
              Browser links require manual taps and show "Open with Phone / Zoom". Use the native Resonira APK for automatic SIM dialing.
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {urlPairToken && (
                <Button
                  title="Open Installed App"
                  size="sm"
                  variant="success"
                  onPress={() => {
                    Linking.openURL(`resonira://companion?pair=${encodeURIComponent(urlPairToken)}`).catch(() => {});
                  }}
                />
              )}
              <Button
                title="⬇️ Download Android APK (/download)"
                size="sm"
                variant="primary"
                icon={<Download size={14} color="#fff" />}
                onPress={() => router.push('/download')}
              />
            </View>
          </Card>
        )}

        {/* Native Android One-Time Permissions Onboarding */}
        {isNativeAndroid && (
          <Card style={{ gap: 12, borderColor: allNativePermsOk ? '#10b981' : '#f59e0b' }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <ShieldCheck size={18} color={allNativePermsOk ? '#10b981' : '#f59e0b'} />
                <Text style={{ fontSize: 15, fontWeight: '800', color: '#f8fafc' }}>
                  Android Auto-Dial Onboarding
                </Text>
              </View>
              <Badge label={allNativePermsOk ? 'All Ready' : 'Setup Needed'} variant={allNativePermsOk ? 'success' : 'warning'} size="sm" />
            </View>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              <Badge label={perms?.callPhone ? '✅ CALL_PHONE' : '❌ CALL_PHONE'} variant={perms?.callPhone ? 'success' : 'danger'} size="sm" />
              <Badge label={perms?.readPhoneState ? '✅ READ_PHONE_STATE' : '❌ READ_PHONE_STATE'} variant={perms?.readPhoneState ? 'success' : 'danger'} size="sm" />
              <Badge label={perms?.postNotifications ? '✅ NOTIFICATIONS' : '❌ NOTIFICATIONS'} variant={perms?.postNotifications ? 'success' : 'warning'} size="sm" />
              <Badge label={perms?.batteryOptimizationIgnored ? '✅ Battery Unrestricted' : '⚠️ Battery Optimized'} variant={perms?.batteryOptimizationIgnored ? 'success' : 'warning'} size="sm" />
              <Badge label={perms?.overlayAllowed ? '✅ Display Over Apps' : '⚠️ Overlay Off'} variant={perms?.overlayAllowed ? 'success' : 'warning'} size="sm" />
              {fgServiceRunning && <Badge label="🟢 Foreground Service Active" variant="success" size="sm" />}
            </View>

            <View style={{ gap: 8 }}>
              <Button
                title="1. Grant Phone & Notification Permissions"
                size="sm"
                variant="primary"
                onPress={handleGrantRuntimePermissions}
              />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Button
                  title="2. Unrestricted Battery"
                  size="sm"
                  variant="secondary"
                  style={{ flex: 1 }}
                  onPress={async () => {
                    await requestBatteryOptimizationExemption();
                    setTimeout(refreshAndroidState, 1000);
                  }}
                />
                <Button
                  title="3. Display Over Apps"
                  size="sm"
                  variant="secondary"
                  style={{ flex: 1 }}
                  onPress={async () => {
                    await requestOverlayPermissionSetting();
                    setTimeout(refreshAndroidState, 1000);
                  }}
                />
              </View>
              <Button
                title="4. OEM Autostart Settings (Realme / OnePlus / Xiaomi)"
                size="sm"
                variant="outline"
                onPress={openOemAutostartSettings}
              />
            </View>
          </Card>
        )}

        {/* Phase 6 & 8: Background Calling Diagnostics + OEM Manufacturer Guide */}
        {isNativeAndroid && (
          <Card style={{ gap: 12, borderColor: diag?.foregroundServiceRunning && diag?.callPhone && diag?.supabaseConnected ? '#10b981' : '#38bdf8' }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Activity size={18} color="#38bdf8" />
                <Text style={{ fontSize: 15, fontWeight: '800', color: '#f8fafc' }}>
                  Background Calling Diagnostics
                </Text>
              </View>
              <Button
                title="Refresh"
                size="sm"
                variant="ghost"
                onPress={refreshAndroidState}
              />
            </View>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              <Badge label={diag?.fcmTokenRegistered ? '✅ FCM Token Registered' : diag?.fcmConfigured ? '⚠️ FCM Token Pending' : '⚠️ FCM Not Configured (No google-services.json)'} variant={diag?.fcmTokenRegistered ? 'success' : 'warning'} size="sm" />
              <Badge label={diag?.postNotifications ? '✅ Push Permission' : '❌ Push Permission'} variant={diag?.postNotifications ? 'success' : 'danger'} size="sm" />
              <Badge label={diag?.backgroundHandlerRegistered ? '✅ Background Handler Registered' : '⚠️ Bg Handler Unverified'} variant={diag?.backgroundHandlerRegistered ? 'success' : 'warning'} size="sm" />
              <Badge label={diag?.foregroundServiceRunning ? '✅ Foreground Service Running' : '❌ Foreground Service Stopped'} variant={diag?.foregroundServiceRunning ? 'success' : 'danger'} size="sm" />
              <Badge label={diag?.batteryOptimizationIgnored ? '✅ Battery Unrestricted' : '❌ Battery Optimized'} variant={diag?.batteryOptimizationIgnored ? 'success' : 'danger'} size="sm" />
              <Badge label={diag?.callPhone ? '✅ CALL_PHONE Permission' : '❌ CALL_PHONE Missing'} variant={diag?.callPhone ? 'success' : 'danger'} size="sm" />
              <Badge label={diag?.deviceRegistered ? '✅ Device Registered' : '❌ Device Not Registered'} variant={diag?.deviceRegistered ? 'success' : 'danger'} size="sm" />
              <Badge label={diag?.supabaseConnected ? '✅ Supabase Connected' : '⚠️ Supabase Disconnected'} variant={diag?.supabaseConnected ? 'success' : 'danger'} size="sm" />
            </View>

            <View style={{ backgroundColor: '#090d16', borderRadius: 10, padding: 10, borderWidth: 1, borderColor: '#1e293b', gap: 4 }}>
              <Text style={{ fontSize: 11, color: '#94a3b8' }}>
                FCM Token: {diag?.fcmTokenPreview || 'Not registered (Foreground Service handles minimized calls)'}
              </Text>
              <Text style={{ fontSize: 11, color: '#94a3b8' }}>
                Last Heartbeat: {diag?.lastHeartbeatAt || 'Pending'}
              </Text>
              <Text style={{ fontSize: 11, color: '#94a3b8' }}>
                Last Received Request: {diag?.lastReceivedCall || 'None yet'}
              </Text>
              <Text style={{ fontSize: 11, color: '#34d399' }}>
                Last Successful Dial: {diag?.lastSuccessfulDial || 'None yet'}
              </Text>
              {Boolean(diag?.lastBgError) && (
                <Text style={{ fontSize: 11, color: '#f87171' }}>
                  Last Background Error: {diag?.lastBgError}
                </Text>
              )}
              {Boolean(bgTestResult) && (
                <Text style={{ fontSize: 11, color: '#38bdf8', marginTop: 2 }}>
                  Test Check: {bgTestResult}
                </Text>
              )}
            </View>

            <Button
              title={testingBg ? 'Testing Background Service...' : '🧪 Test Background Connection'}
              size="sm"
              variant="primary"
              loading={testingBg}
              onPress={async () => {
                setTestingBg(true);
                const r = await triggerNativeBackgroundTest();
                setBgTestResult(`${r.ok ? '✅' : '❌'} ${r.message}${r.httpCode ? ` (HTTP ${r.httpCode})` : ''}`);
                await refreshAndroidState();
                setTestingBg(false);
              }}
            />

            {/* OEM Manufacturer-Specific Guide */}
            {(() => {
              const oem = getManufacturerGuide(diag?.manufacturer);
              return (
                <View style={{ borderTopWidth: 1, borderTopColor: '#1e293b', paddingTop: 10, gap: 6 }}>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: '#f59e0b' }}>
                    Detected Manufacturer: {oem.brand}
                  </Text>
                  {oem.steps.map((s, idx) => (
                    <Text key={idx} style={{ fontSize: 11, color: '#cbd5e1', lineHeight: 16 }}>
                      {idx + 1}. {s}
                    </Text>
                  ))}
                  <Text style={{ fontSize: 10, color: '#64748b', lineHeight: 15 }}>
                    Note: If you Force-Stop Resonira in Android Settings, Android blocks all background services and FCM until you manually open Resonira again.
                  </Text>
                </View>
              );
            })()}
          </Card>
        )}

        {/* Realtime, Alerts, Auto-Dial / Fast Mode & Dual-SIM Card */}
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

          {!isNativeAndroid && (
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
          )}

          {/* Status Badges */}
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
            {Platform.OS === 'web' && (
              <Badge
                label={wakeLockOn ? '☀️ Wake Lock On' : '🌙 Wake Lock Off'}
                variant={wakeLockOn ? 'success' : 'neutral'}
                size="sm"
              />
            )}
            <Badge
              label={`💓 Last heartbeat: ${lastHeartbeatAt ? new Date(lastHeartbeatAt).toLocaleTimeString() : 'Pending'}`}
              variant="info"
              size="sm"
            />
            {lastEventAt && (
              <Badge label={`Last Signal: ${new Date(lastEventAt).toLocaleTimeString()}`} variant="info" size="sm" />
            )}
          </View>

          {/* Auto-dial toggle on Native Android OR Fast mode toggle on Web */}
          {isNativeAndroid ? (
            <View style={{ gap: 10 }}>
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  backgroundColor: '#090d16',
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: autoDial ? '#10b981' : '#f59e0b',
                  padding: 12,
                  gap: 12,
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: '#f8fafc' }}>
                    {autoDial ? 'Auto-dial Active (Zero-Tap SIM)' : 'Auto-dial Paused (1-Tap Overlay)'}
                  </Text>
                  <Text style={{ fontSize: 11, color: '#94a3b8', marginTop: 2, lineHeight: 16 }}>
                    {autoDial
                      ? 'Toggle OFF to pause automatic calling and show a manual confirmation button instead.'
                      : 'Paused: incoming requests will ring and wait for your tap on the CALL button.'}
                  </Text>
                </View>
                <Switch
                  value={autoDial}
                  onValueChange={handleToggleAutoDial}
                  trackColor={{ false: '#334155', true: '#0d9488' }}
                  thumbColor="#f8fafc"
                />
              </View>

              {/* Dual-SIM Selector */}
              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#94a3b8' }}>
                  Outbound Dual-SIM Selection
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  <Pressable
                    onPress={() => handleSelectSim(null)}
                    style={{
                      paddingVertical: 6,
                      paddingHorizontal: 12,
                      borderRadius: 8,
                      backgroundColor: simSlot === null ? '#0d9488' : '#1e293b',
                      borderWidth: 1,
                      borderColor: simSlot === null ? '#2dd4bf' : '#334155',
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '600', color: simSlot === null ? '#fff' : '#94a3b8' }}>
                      System Default
                    </Text>
                  </Pressable>
                  {simSlots.map((slot) => (
                    <Pressable
                      key={slot.slotIndex}
                      onPress={() => handleSelectSim(slot.slotIndex)}
                      style={{
                        paddingVertical: 6,
                        paddingHorizontal: 12,
                        borderRadius: 8,
                        backgroundColor: simSlot === slot.slotIndex ? '#0d9488' : '#1e293b',
                        borderWidth: 1,
                        borderColor: simSlot === slot.slotIndex ? '#2dd4bf' : '#334155',
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '600', color: simSlot === slot.slotIndex ? '#fff' : '#94a3b8' }}>
                        {slot.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            </View>
          ) : (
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
                  Web browser / iOS fallback: triggers tel: synchronously on tap.
                </Text>
              </View>
              <Switch
                value={fastMode}
                onValueChange={handleToggleFastMode}
                trackColor={{ false: '#334155', true: '#0d9488' }}
                thumbColor="#f8fafc"
              />
            </View>
          )}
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

        {/* Local Dial Attempts Audit Log */}
        {dialLogs.length > 0 && (
          <Card style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <History size={16} color="#38bdf8" />
              <Text style={{ fontSize: 14, fontWeight: '800', color: '#f8fafc' }}>
                Recent Dial Attempts (On-Device Log)
              </Text>
            </View>
            {dialLogs.slice(0, 8).map((entry) => (
              <View
                key={`${entry.id}_${entry.timestamp}`}
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  paddingVertical: 6,
                  borderBottomWidth: 1,
                  borderBottomColor: '#1e293b',
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: '#e2e8f0' }}>
                    {entry.customerName} · {entry.phoneNumber}
                  </Text>
                  {entry.reason && (
                    <Text style={{ fontSize: 11, color: '#fbbf24' }}>{entry.reason}</Text>
                  )}
                </View>
                <View style={{ alignItems: 'flex-end', gap: 2 }}>
                  <Badge
                    label={entry.outcome}
                    variant={
                      entry.outcome === 'auto_dialed' || entry.outcome === 'manual_dialed'
                        ? 'success'
                        : 'warning'
                    }
                    size="sm"
                  />
                  <Text style={{ fontSize: 10, color: '#64748b' }}>
                    {new Date(entry.timestamp).toLocaleTimeString()}
                  </Text>
                </View>
              </View>
            ))}
          </Card>
        )}

        {/* Platform Behavior Guide */}
        <Card style={{ gap: 8, borderColor: 'rgba(56, 189, 248, 0.25)' }}>
          <Text style={{ fontSize: 13, fontWeight: '700', color: '#38bdf8' }}>
            Platform Dialing Behavior
          </Text>
          <Text style={{ fontSize: 12, color: '#94a3b8', lineHeight: 18 }}>
            • Native Android APK (Auto-dial ON): Places SIM calls immediately with zero taps via ACTION_CALL and tracks RINGING / OFFHOOK / IDLE call duration automatically.
          </Text>
          <Text style={{ fontSize: 12, color: '#94a3b8', lineHeight: 18 }}>
            • Android Chrome (PWA): Web Push works when locked/backgrounded; 1 tap dials via system dialer.
          </Text>
          <Text style={{ fontSize: 12, color: '#94a3b8', lineHeight: 18 }}>
            • iOS Safari (16.4+): Add to Home Screen for Web Push; dialing always requires 1 tap.
          </Text>
        </Card>
      </ScrollView>

      {/* Incoming Call Overlay (when Auto-dial paused, blocked, or on Web/iOS) */}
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
