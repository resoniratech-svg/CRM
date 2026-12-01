// ==============================================================================
// Resonira CRM: Web Push (VAPID), Service Worker, Wake Lock & Audio Alerts
// 100% Web/PWA safe — zero native-only module imports.
// ==============================================================================

import { Platform } from 'react-native';
import { ringtone } from './ringtone';
import { debugCallingLog, debugCallingWarn } from './telephony';

export interface CompanionAlertsState {
  audioUnlocked: boolean;
  notificationPermission: NotificationPermission | 'unsupported';
  wakeLockActive: boolean;
  pushSubscription: Record<string, any> | null;
  pushError?: string;
}

let activeWakeLock: any = null;
let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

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
        debugCallingWarn('sw', 'Service worker registration failed (HTTPS required outside localhost):', err);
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
    return { subscription: null, error: 'PushManager not supported in this browser (on iOS, Add to Home Screen first)' };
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
      debugCallingLog('webPush', 'Reusing existing PushManager subscription');
      return { subscription: existing.toJSON() as Record<string, any> };
    }

    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as BufferSource,
    });
    const json = sub.toJSON() as Record<string, any>;
    debugCallingLog('webPush', 'Subscribed PushManager endpoint:', json.endpoint);
    return { subscription: json };
  } catch (err: any) {
    const msg = err?.message || 'Push subscription failed';
    debugCallingWarn('webPush', 'PushManager.subscribe error:', msg);
    return { subscription: null, error: msg };
  }
}

export async function requestWakeLock(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) {
    return false;
  }
  try {
    activeWakeLock = await (navigator as any).wakeLock.request('screen');
    activeWakeLock.addEventListener?.('release', () => {
      debugCallingLog('wakeLock', 'Screen Wake Lock released');
      activeWakeLock = null;
    });
    debugCallingLog('wakeLock', 'Screen Wake Lock active');
    return true;
  } catch (err) {
    debugCallingWarn('wakeLock', 'Wake Lock failed (requires HTTPS on non-localhost):', err);
    return false;
  }
}

export function isWakeLockActive(): boolean {
  return Boolean(activeWakeLock && !activeWakeLock.released);
}

export async function enableCompanionAlerts(): Promise<CompanionAlertsState> {
  const audioUnlocked = await ringtone.unlock();

  let notificationPermission: NotificationPermission | 'unsupported' = 'unsupported';
  if (typeof window !== 'undefined' && 'Notification' in window) {
    try {
      notificationPermission = await window.Notification.requestPermission();
    } catch (err) {
      debugCallingWarn('notifications', 'Notification permission error:', err);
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
  } catch (err) {
    debugCallingWarn('notifications', 'Could not display web notification:', err);
  }
}

export function listenServiceWorkerMessages(
  onMessage: (data: { type: string; callRequestId?: string; phone?: string }) => void
): () => void {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return () => {};
  }
  const handler = (event: MessageEvent) => {
    if (event?.data && typeof event.data.type === 'string') {
      debugCallingLog('sw.message', event.data);
      onMessage(event.data);
    }
  };
  navigator.serviceWorker.addEventListener('message', handler);
  return () => navigator.serviceWorker.removeEventListener('message', handler);
}
