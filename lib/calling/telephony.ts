// ==============================================================================
// Resonira CRM: Universal Telephony Dispatcher, Device Presence & Debug Logging
// ==============================================================================

import { Linking, Platform } from 'react-native';
import { Device } from '@/lib/supabase/types';
import { getPersistedItem, setPersistedItem } from '@/lib/storage';

export const DEBUG_CALLING =
  Platform.OS === 'web' &&
  typeof window !== 'undefined' &&
  typeof window.localStorage !== 'undefined'
    ? (() => {
        try {
          return window.localStorage.getItem('DEBUG_CALLING') !== 'false';
        } catch {
          return true;
        }
      })()
    : true;

export function debugCallingLog(tag: string, ...args: any[]) {
  if (!DEBUG_CALLING) return;
  console.log(`[CRM_CALLING][${new Date().toISOString()}][${tag}]`, ...args);
}

export function debugCallingWarn(tag: string, ...args: any[]) {
  if (!DEBUG_CALLING) return;
  console.warn(`[CRM_CALLING][${new Date().toISOString()}][${tag}]`, ...args);
}

export function debugCallingError(tag: string, ...args: any[]) {
  console.error(`[CRM_CALLING][${new Date().toISOString()}][${tag}]`, ...args);
}

const PAIRED_DEVICE_KEY = 'resonira_paired_device_id';
const LAN_HOST_KEY = 'resonira_lan_host_url';
let memoryPairedDeviceId: string | null = null;

export async function loadStoredPairedDeviceId(): Promise<string | null> {
  const val = await getPersistedItem(PAIRED_DEVICE_KEY);
  if (val) memoryPairedDeviceId = val;
  return val;
}

export function getStoredPairedDeviceId(): string | null {
  if (
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    typeof window.localStorage !== 'undefined'
  ) {
    try {
      return window.localStorage.getItem(PAIRED_DEVICE_KEY);
    } catch {
      return memoryPairedDeviceId;
    }
  }
  return memoryPairedDeviceId;
}

export function setStoredPairedDeviceId(deviceId: string | null) {
  memoryPairedDeviceId = deviceId;
  setPersistedItem(PAIRED_DEVICE_KEY, deviceId);
}

const DEFAULT_PUBLIC_SITE_URL =
  process.env.EXPO_PUBLIC_SITE_URL || 'https://crm-9t61.netlify.app';

export function isDisallowedPairHost(url: string): boolean {
  const lower = (url || '').trim().toLowerCase();
  if (!lower) return true;
  if (lower.includes('app.netlify.com')) return true;
  if (lower.includes('localhost') || lower.includes('127.0.0.1')) return true;
  if (/https?:\/\/[^/]*--[^/]*\.netlify\.app/.test(lower)) return true;
  return false;
}

export function getStoredLanHostUrl(): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location) {
    try {
      const { protocol, hostname, origin } = window.location;
      if (
        hostname &&
        !isDisallowedPairHost(origin) &&
        (protocol === 'https:' || protocol === 'http:')
      ) {
        return origin.replace(/\/+$/, '');
      }
      if (typeof window.localStorage !== 'undefined') {
        const saved = window.localStorage.getItem(LAN_HOST_KEY);
        if (saved && !isDisallowedPairHost(saved)) {
          return saved.replace(/\/+$/, '');
        }
      }
    } catch {}
  }
  return DEFAULT_PUBLIC_SITE_URL.replace(/\/+$/, '');
}

export function setStoredLanHostUrl(url: string) {
  const cleaned = url.trim().replace(/\/+$/, '');
  if (isDisallowedPairHost(cleaned)) return;
  if (
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    typeof window.localStorage !== 'undefined'
  ) {
    try {
      window.localStorage.setItem(LAN_HOST_KEY, cleaned);
    } catch {}
  }
}

export function isDeviceOnline(device: Partial<Device> | null | undefined, thresholdMs = 40000): boolean {
  if (!device || !device.is_active || !device.last_seen_at) return false;
  const lastSeen = new Date(device.last_seen_at).getTime();
  if (Number.isNaN(lastSeen)) return false;
  return Date.now() - lastSeen < thresholdMs;
}

export function formatLastSeenAgo(lastSeenAt?: string | null): string {
  if (!lastSeenAt) return 'Never';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(lastSeenAt).getTime()) / 1000));
  if (diffSec < 5) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  return `${Math.floor(diffMin / 60)}h ago`;
}

/**
 * Synchronously triggers native phone dialer via a DOM <a> click on Web
 * or Linking.openURL on native. Must be called synchronously inside a user
 * tap handler before any await on mobile browsers.
 */
export function triggerDirectTel(phoneNumber: string): boolean {
  if (!phoneNumber) return false;
  const clean = phoneNumber.replace(/[^\d+]/g, '');
  if (!clean) return false;

  debugCallingLog('triggerDirectTel', `Dialing tel:${clean}`);

  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    try {
      const link = document.createElement('a');
      link.href = `tel:${clean}`;
      link.setAttribute('rel', 'noopener noreferrer');
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      setTimeout(() => {
        try {
          if (link.parentNode) {
            document.body.removeChild(link);
          }
        } catch {}
      }, 500);
      return true;
    } catch {
      window.location.href = `tel:${clean}`;
      return true;
    }
  } else {
    Linking.openURL(`tel:${clean}`).catch((err) => {
      debugCallingError('triggerDirectTel', 'Linking.openURL failed:', err);
    });
    return true;
  }
}

/**
 * Determines whether the current client should act as a Mobile Companion dialer.
 * Forces companion mode for /companion routes, ?mode=companion, ?pair= links,
 * or any client with a stored paired device ID, even in tablet/desktop mode.
 */
export function isMobileClient(): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return true;

  const pathname = window.location.pathname || '';
  if (pathname === '/companion' || pathname.startsWith('/companion/')) {
    return true;
  }

  const urlParams = new URLSearchParams(window.location.search);
  const isCompanionParam =
    urlParams.get('mode') === 'companion' ||
    urlParams.get('companion') === 'true' ||
    urlParams.has('pair');
  if (isCompanionParam) {
    return true;
  }

  if (getStoredPairedDeviceId()) {
    return true;
  }

  const ua = navigator.userAgent || '';
  const isMobileUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const isTouchScreen =
    typeof navigator.maxTouchPoints === 'number' &&
    navigator.maxTouchPoints > 1 &&
    window.innerWidth <= 1366;
  const isSmallScreen = window.innerWidth < 850;

  return isMobileUA || isTouchScreen || isSmallScreen;
}
