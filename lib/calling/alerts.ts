// ==============================================================================
// Resonira CRM: Unified Alerts (Native Android Expo/FCM Push + Web Push VAPID)
// Strictly gates native modules behind Platform.OS !== 'web' for web SSR safety.
// ==============================================================================

import { Platform } from 'react-native';
import { ringtone } from './ringtone';
import { debugCallingLog, debugCallingWarn } from './telephony';

export interface CompanionAlertsState {
  audioUnlocked: boolean;
  notificationPermission: NotificationPermission | 'unsupported';
  wakeLockActive: boolean;
  pushSubscription: Record<string, any> | null;
  expoPushToken: string | null;
  pushError?: string;
}

let activeWakeLock: any = null;
let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;
let nativeNotifConfigured = false;

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  if (!swRegistrationPromise) {
    swRegistrationPromise = navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then(async (reg) => {
        debugCallingLog('sw', 'Service worker registered:', reg.scope);
        try {
          await navigator.serviceWorker.ready;
        } catch {}
        return reg;
      })
      .catch((err) => {
        debugCallingWarn('sw', 'Service worker registration failed:', err);
        swRegistrationPromise = null;
        return null;
      });
  }
  return swRegistrationPromise;
}

export async function getExistingWebPushSubscription(): Promise<Record<string, any> | null> {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !('PushManager' in window)) {
    return null;
  }
  try {
    const reg = await registerServiceWorker();
    if (!reg) return null;
    const sub = await reg.pushManager.getSubscription();
    return sub ? (sub.toJSON() as Record<string, any>) : null;
  } catch {
    return null;
  }
}

export async function subscribeWebPush(): Promise<{
  subscription: Record<string, any> | null;
  error?: string;
}> {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    return { subscription: null, error: 'Not a web browser' };
  }
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    return { subscription: null, error: 'PushManager not supported (on iOS, Add to Home Screen first)' };
  }

  const vapidPublicKey = process.env.EXPO_PUBLIC_VAPID_PUBLIC_KEY || '';
  if (!vapidPublicKey) {
    return { subscription: null, error: 'EXPO_PUBLIC_VAPID_PUBLIC_KEY is not configured' };
  }

  try {
    const reg = await registerServiceWorker();
    if (!reg) {
      return { subscription: null, error: 'Service worker unavailable (requires HTTPS)' };
    }

    const existing = await reg.pushManager.getSubscription();
    if (existing) {
      return { subscription: existing.toJSON() as Record<string, any> };
    }

    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as BufferSource,
    });
    return { subscription: sub.toJSON() as Record<string, any> };
  } catch (err: any) {
    return { subscription: null, error: err?.message || 'Push subscription failed' };
  }
}

export async function registerNativeExpoPushToken(): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const DeviceModule = require('expo-device');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const Notifications = require('expo-notifications');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const Constants = require('expo-constants').default;

    if (!nativeNotifConfigured) {
      nativeNotifConfigured = true;
      Notifications.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowAlert: true,
          shouldPlaySound: true,
          shouldSetBadge: false,
        }),
      });
    }

    if (!DeviceModule.isDevice) {
      debugCallingWarn('push', 'Physical device required for push token');
      return null;
    }

    const { status: existing } = await Notifications.getPermissionsAsync();
    let finalStatus = existing;
    if (existing !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== 'granted') return null;

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('call-requests', {
        name: 'Outbound Call Requests',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 400, 200, 400],
        sound: 'default',
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        bypassDnd: true,
      });

      await Notifications.setNotificationCategoryAsync('CALL_REQUEST', [
        {
          identifier: 'CALL_NOW',
          buttonTitle: '📞 Call now',
          options: { opensAppToForeground: true },
        },
        {
          identifier: 'DECLINE',
          buttonTitle: 'Decline',
          options: { isDestructive: true },
        },
      ]);
    }

    const projectId =
      Constants?.expoConfig?.extra?.eas?.projectId ||
      Constants?.easConfig?.projectId ||
      undefined;

    const tokenRes = projectId
      ? await Notifications.getExpoPushTokenAsync({ projectId })
      : await Notifications.getExpoPushTokenAsync();

    debugCallingLog('push', 'Registered native Expo push token:', tokenRes.data);
    return tokenRes.data;
  } catch (err) {
    debugCallingWarn('push', 'Native Expo push token registration notice:', err);
    return null;
  }
}

export async function showNativeFallbackCallNotification(params: {
  callRequestId: string;
  customerName: string;
  phoneNumber: string;
}) {
  if (Platform.OS === 'web') {
    showBrowserCallNotification(params.customerName, params.phoneNumber);
    return;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const Notifications = require('expo-notifications');
    await Notifications.scheduleNotificationAsync({
      content: {
        title: `📞 Call ${params.customerName}`,
        body: `${params.phoneNumber} — Tap to dial via SIM`,
        sound: 'default',
        priority: Notifications.AndroidNotificationPriority.MAX,
        categoryIdentifier: 'CALL_REQUEST',
        data: {
          type: 'CALL_REQUEST',
          callRequestId: params.callRequestId,
          phone: params.phoneNumber,
        },
      },
      trigger: null,
    });
  } catch (err) {
    debugCallingWarn('push', 'Could not post fallback local notification:', err);
  }
}

export async function requestWakeLock(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) {
    return false;
  }
  try {
    activeWakeLock = await (navigator as any).wakeLock.request('screen');
    activeWakeLock.addEventListener?.('release', () => {
      activeWakeLock = null;
    });
    return true;
  } catch {
    return false;
  }
}

export function isWakeLockActive(): boolean {
  return Boolean(activeWakeLock && !activeWakeLock.released);
}

export async function enableCompanionAlerts(): Promise<CompanionAlertsState> {
  if (Platform.OS !== 'web') {
    const expoPushToken = await registerNativeExpoPushToken();
    return {
      audioUnlocked: true,
      notificationPermission: expoPushToken ? 'granted' : 'default',
      wakeLockActive: true,
      pushSubscription: null,
      expoPushToken,
    };
  }

  const audioUnlocked = await ringtone.unlock();
  let notificationPermission: NotificationPermission | 'unsupported' = 'unsupported';
  if (typeof window !== 'undefined' && 'Notification' in window) {
    try {
      notificationPermission = await window.Notification.requestPermission();
    } catch {
      notificationPermission = window.Notification.permission;
    }
  }

  const wakeLockActive = await requestWakeLock();
  let pushSubscription: Record<string, any> | null = null;
  let pushError: string | undefined;

  if (notificationPermission === 'granted') {
    const pushRes = await subscribeWebPush();
    pushSubscription = pushRes.subscription;
    pushError = pushRes.error;
  } else if (notificationPermission === 'denied') {
    pushError = 'Browser notification permission denied';
  }

  return {
    audioUnlocked,
    notificationPermission,
    wakeLockActive,
    pushSubscription,
    expoPushToken: null,
    pushError,
  };
}

export function showBrowserCallNotification(customerName: string, phoneNumber: string, business?: string) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (window.Notification.permission !== 'granted') return;
  try {
    const title = `Call ${customerName}`;
    const body = `${business ? `${business} · ` : ''}${phoneNumber} — Tap to dial`;
    const n = new window.Notification(title, {
      body,
      icon: '/icon-192.png',
      tag: 'resonira-call-request',
      requireInteraction: true,
    });
    n.onclick = () => {
      try {
        window.focus();
        n.close();
      } catch {}
    };
  } catch {}
}

export function listenServiceWorkerMessages(
  onMessage: (data: { type: string; callRequestId?: string; phone?: string }) => void
): () => void {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return () => {};
  }
  const handler = (event: MessageEvent) => {
    if (event?.data && typeof event.data.type === 'string') {
      onMessage(event.data);
    }
  };
  navigator.serviceWorker.addEventListener('message', handler);
  return () => navigator.serviceWorker.removeEventListener('message', handler);
}
