// ==============================================================================
// Resonira CRM: Cross-Platform Dialer Settings, Android DirectCall Wrapper,
// Dual-SIM Selector, E.164 Phone Validator, 5s Rate Limiter & Local Dial Log
// ==============================================================================

import {
  DeviceEventEmitter,
  NativeModules,
  PermissionsAndroid,
  Platform,
} from 'react-native';
import { getPersistedItem, setPersistedItem } from '@/lib/storage';
import { debugCallingLog, debugCallingWarn } from './telephony';

const FAST_MODE_KEY = 'resonira_fast_mode_enabled';
const AUTO_DIAL_KEY = 'resonira_auto_dial_enabled';
const SIM_SLOT_KEY = 'resonira_selected_sim_slot';
const DIAL_LOG_KEY = 'resonira_dial_attempts_log';

let memoryFastMode = true;
let memoryAutoDial = true;
let memorySimSlot: number | null = null;
let lastDialTimestampMs = 0;

export interface AndroidPermissionsStatus {
  callPhone: boolean;
  readPhoneState: boolean;
  readCallLog?: boolean;
  postNotifications: boolean;
  batteryOptimizationIgnored: boolean;
  overlayAllowed: boolean;
}

export interface SimSlotInfo {
  slotIndex: number;
  label: string;
  carrier: string;
}

export interface DialAttemptLog {
  id: string;
  phoneNumber: string;
  customerName: string;
  outcome: 'auto_dialed' | 'manual_dialed' | 'blocked' | 'rejected' | 'rate_limited' | 'declined';
  reason?: string;
  simSlot?: number | null;
  timestamp: string;
}

export interface DirectCallStateEvent {
  state: 'IDLE' | 'RINGING' | 'OFFHOOK';
  timestampMs: number;
}

// ─── Web Fast Mode Toggle ─────────────────────────────────────────────────────

export function getFastModeEnabled(): boolean {
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(FAST_MODE_KEY);
      if (saved !== null) return saved === 'true';
    } catch {}
  }
  return memoryFastMode;
}

export function setFastModeEnabled(enabled: boolean) {
  memoryFastMode = enabled;
  setPersistedItem(FAST_MODE_KEY, String(enabled));
}

// ─── Native Auto-Dial Toggle (Default ON) ─────────────────────────────────────

export async function loadAutoDialEnabled(): Promise<boolean> {
  const val = await getPersistedItem(AUTO_DIAL_KEY);
  if (val !== null) {
    memoryAutoDial = val === 'true';
  }
  return memoryAutoDial;
}

export function getAutoDialEnabled(): boolean {
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(AUTO_DIAL_KEY);
      if (saved !== null) return saved === 'true';
    } catch {}
  }
  return memoryAutoDial;
}

export function setAutoDialEnabled(enabled: boolean) {
  memoryAutoDial = enabled;
  setPersistedItem(AUTO_DIAL_KEY, String(enabled));
}

// ─── Dual-SIM Slot Persistence ────────────────────────────────────────────────

export async function loadSelectedSimSlot(): Promise<number | null> {
  const val = await getPersistedItem(SIM_SLOT_KEY);
  if (val !== null && val !== 'default') {
    const n = parseInt(val, 10);
    if (!Number.isNaN(n)) {
      memorySimSlot = n;
      return n;
    }
  }
  return memorySimSlot;
}

export function getSelectedSimSlot(): number | null {
  return memorySimSlot;
}

export function setSelectedSimSlot(slot: number | null) {
  memorySimSlot = slot;
  setPersistedItem(SIM_SLOT_KEY, slot === null ? 'default' : String(slot));
}

// ─── Phone Number Validation & 5-Second Rate Limiter ──────────────────────────

export function normalizePhoneNumber(phone: string): string {
  const raw = (phone || '').trim();
  if (!raw) return '';
  const hasPlus = raw.startsWith('+');
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (hasPlus) return `+${digits}`;
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return `+91${digits}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+${digits}`;
  }
  return digits;
}

export function isValidCallablePhone(phone: string): boolean {
  const clean = (phone || '').replace(/[\s\-()]/g, '');
  if (!clean) return false;
  // Valid E.164 (+[1-9] + 7..14 digits) OR 10-digit Indian mobile ([6-9]XXXXXXXXX)
  if (/^\+[1-9]\d{7,14}$/.test(clean)) return true;
  if (/^[6-9]\d{9}$/.test(clean)) return true;
  if (/^91[6-9]\d{9}$/.test(clean)) return true;
  return false;
}

export function canDialWithinRateLimit(minIntervalMs = 5000): boolean {
  return Date.now() - lastDialTimestampMs >= minIntervalMs;
}

export function markDialAttemptTimestamp() {
  lastDialTimestampMs = Date.now();
}

// ─── Local Dial Attempts Log ──────────────────────────────────────────────────

export async function getDialLogs(): Promise<DialAttemptLog[]> {
  try {
    const raw = await getPersistedItem(DIAL_LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function appendDialLog(entry: DialAttemptLog): Promise<DialAttemptLog[]> {
  const existing = await getDialLogs();
  const next = [entry, ...existing].slice(0, 30);
  await setPersistedItem(DIAL_LOG_KEY, JSON.stringify(next));
  return next;
}

// ─── Native Android DirectCall Module Wrappers ────────────────────────────────

export function hasNativeDirectCall(): boolean {
  return (
    Platform.OS === 'android' &&
    typeof NativeModules?.DirectCall?.dialImmediate === 'function'
  );
}

export async function checkAndroidPermissions(): Promise<AndroidPermissionsStatus> {
  if (!hasNativeDirectCall()) {
    return {
      callPhone: false,
      readPhoneState: false,
      postNotifications: false,
      batteryOptimizationIgnored: false,
      overlayAllowed: false,
    };
  }
  try {
    return await NativeModules.DirectCall.checkPermissions();
  } catch {
    return {
      callPhone: false,
      readPhoneState: false,
      postNotifications: false,
      batteryOptimizationIgnored: false,
      overlayAllowed: false,
    };
  }
}

export async function requestAndroidRuntimePermissions(): Promise<{
  callPhone: boolean;
  readPhoneState: boolean;
  readCallLog: boolean;
  postNotifications: boolean;
}> {
  if (Platform.OS !== 'android') {
    return { callPhone: false, readPhoneState: false, readCallLog: false, postNotifications: false };
  }

  const perms: any[] = [
    PermissionsAndroid.PERMISSIONS.CALL_PHONE,
    PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE,
  ];
  if (PermissionsAndroid.PERMISSIONS.READ_CALL_LOG) {
    perms.push(PermissionsAndroid.PERMISSIONS.READ_CALL_LOG);
  }
  if (Number(Platform.Version) >= 33 && PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS) {
    perms.push(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
  }

  try {
    const results = await PermissionsAndroid.requestMultiple(perms);
    return {
      callPhone: results[PermissionsAndroid.PERMISSIONS.CALL_PHONE] === PermissionsAndroid.RESULTS.GRANTED,
      readPhoneState: results[PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE] === PermissionsAndroid.RESULTS.GRANTED,
      readCallLog:
        !PermissionsAndroid.PERMISSIONS.READ_CALL_LOG ||
        results[PermissionsAndroid.PERMISSIONS.READ_CALL_LOG] === PermissionsAndroid.RESULTS.GRANTED,
      postNotifications:
        Number(Platform.Version) < 33 ||
        results[PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS] === PermissionsAndroid.RESULTS.GRANTED,
    };
  } catch (err) {
    debugCallingWarn('nativeDialer.requestPermissions', 'Failed:', err);
    return { callPhone: false, readPhoneState: false, readCallLog: false, postNotifications: false };
  }
}

export async function requestBatteryOptimizationExemption(): Promise<boolean> {
  if (!hasNativeDirectCall()) return false;
  try {
    return await NativeModules.DirectCall.requestIgnoreBatteryOptimizations();
  } catch {
    return false;
  }
}

export async function requestOverlayPermissionSetting(): Promise<boolean> {
  if (!hasNativeDirectCall()) return false;
  try {
    return await NativeModules.DirectCall.requestOverlayPermission();
  } catch {
    return false;
  }
}

export async function openOemAutostartSettings(): Promise<boolean> {
  if (!hasNativeDirectCall()) return false;
  try {
    return await NativeModules.DirectCall.openAutostartSettings();
  } catch {
    return false;
  }
}

export async function getAvailableSimSlots(): Promise<SimSlotInfo[]> {
  if (!hasNativeDirectCall()) {
    return [{ slotIndex: 0, label: 'SIM 1 (Default)', carrier: 'Default' }];
  }
  try {
    const slots = await NativeModules.DirectCall.getSimSlots();
    return Array.isArray(slots) && slots.length > 0
      ? slots
      : [{ slotIndex: 0, label: 'SIM 1 (Default)', carrier: 'Default' }];
  } catch {
    return [{ slotIndex: 0, label: 'SIM 1 (Default)', carrier: 'Default' }];
  }
}

export async function startDialerForegroundService(): Promise<boolean> {
  if (!hasNativeDirectCall()) return false;
  try {
    return await NativeModules.DirectCall.startForegroundService();
  } catch {
    return false;
  }
}

export async function stopDialerForegroundService(): Promise<boolean> {
  if (!hasNativeDirectCall()) return false;
  try {
    return await NativeModules.DirectCall.stopForegroundService();
  } catch {
    return false;
  }
}

export async function startNativeCallStateListener(): Promise<boolean> {
  if (!hasNativeDirectCall()) return false;
  try {
    return await NativeModules.DirectCall.startCallStateListener();
  } catch {
    return false;
  }
}

export async function stopNativeCallStateListener(): Promise<boolean> {
  if (!hasNativeDirectCall()) return false;
  try {
    return await NativeModules.DirectCall.stopCallStateListener();
  } catch {
    return false;
  }
}

export async function getRecentOutgoingCallDuration(
  phoneNumber: string,
  startedAtMs: number
): Promise<{ found: boolean; durationSeconds: number; callDateMs?: number }> {
  if (
    Platform.OS !== 'android' ||
    typeof NativeModules?.DirectCall?.getRecentOutgoingCallDuration !== 'function'
  ) {
    return { found: false, durationSeconds: -1 };
  }
  try {
    const res = await NativeModules.DirectCall.getRecentOutgoingCallDuration(phoneNumber, startedAtMs);
    if (res && res.found) {
      return {
        found: true,
        durationSeconds: Math.max(0, Number(res.durationSeconds) || 0),
        callDateMs: Number(res.callDateMs) || undefined,
      };
    }
    return { found: false, durationSeconds: -1 };
  } catch {
    return { found: false, durationSeconds: -1 };
  }
}

export function subscribeDirectCallState(
  onState: (event: DirectCallStateEvent) => void
): () => void {
  if (Platform.OS !== 'android') return () => {};
  const sub = DeviceEventEmitter.addListener('DirectCallState', (payload: DirectCallStateEvent) => {
    if (payload && payload.state) {
      debugCallingLog('DirectCallState', payload);
      onState(payload);
    }
  });
  return () => sub.remove();
}

export interface AutoDialResult {
  ok: boolean;
  reason?: string;
  needsPermission?: boolean;
}

export interface BackgroundDiagnostics {
  fcmConfigured: boolean;
  fcmTokenRegistered: boolean;
  fcmTokenPreview: string;
  postNotifications: boolean;
  backgroundHandlerRegistered: boolean;
  foregroundServiceRunning: boolean;
  batteryOptimizationIgnored: boolean;
  overlayAllowed: boolean;
  callPhone: boolean;
  readPhoneState: boolean;
  deviceRegistered: boolean;
  supabaseConnected: boolean;
  manufacturer: string;
  model: string;
  sdkInt: number;
  lastReceivedCall: string;
  lastSuccessfulDial: string;
  lastBgError: string;
  lastHeartbeatAt: string;
  lastSupabaseOkAt: string;
}

export interface ManufacturerSetupGuide {
  brand: string;
  steps: string[];
  hasAutostartIntent: boolean;
}

export function getManufacturerGuide(rawBrand?: string): ManufacturerSetupGuide {
  const b = (rawBrand || '').trim().toLowerCase();
  if (b.includes('realme')) {
    return {
      brand: 'Realme (Realme UI / ColorOS)',
      hasAutostartIntent: true,
      steps: [
        'Settings -> Apps -> App management -> Resonira -> Battery usage -> Allow foreground activity, Allow background activity, and Allow auto launch.',
        'Recents screen -> tap the ⋮ menu on Resonira -> tap Lock so swiping Clear All does not kill it.',
        'Mobile network -> Data usage -> ensure Unrestricted data / Background data is ON.',
      ],
    };
  }
  if (b.includes('oppo')) {
    return {
      brand: 'Oppo (ColorOS)',
      hasAutostartIntent: true,
      steps: [
        'Settings -> Apps -> App management -> Resonira -> Battery usage -> enable Allow background activity + Allow auto-launch.',
        'Settings -> Battery -> Power saving mode OFF or exclude Resonira.',
        'Lock Resonira in Recents to prevent OS cleanup.',
      ],
    };
  }
  if (b.includes('oneplus')) {
    return {
      brand: 'OnePlus (OxygenOS)',
      hasAutostartIntent: true,
      steps: [
        'Settings -> Battery -> Battery usage / App battery management -> Resonira -> Allow background activity + Allow auto-launch.',
        'Settings -> Apps -> App management -> Resonira -> Display over other apps ON.',
        'Recent Apps -> tap ⋮ -> Lock Resonira.',
      ],
    };
  }
  if (b.includes('xiaomi') || b.includes('redmi') || b.includes('poco')) {
    return {
      brand: 'Xiaomi / Redmi / POCO (MIUI / HyperOS)',
      hasAutostartIntent: true,
      steps: [
        'Security app -> Permissions -> Background autostart -> enable Resonira.',
        'App info -> Battery saver -> select "No restrictions".',
        'App info -> Other permissions -> enable "Display pop-up windows while running in background" and "Show on Lock screen".',
      ],
    };
  }
  if (b.includes('vivo') || b.includes('iqoo')) {
    return {
      brand: 'Vivo / iQOO (Funtouch OS)',
      hasAutostartIntent: true,
      steps: [
        'iManager / Settings -> Apps -> Background power consumption -> allow High background power usage for Resonira.',
        'Permissions -> Autostart -> enable Resonira and Display over other apps.',
      ],
    };
  }
  if (b.includes('samsung')) {
    return {
      brand: 'Samsung (One UI)',
      hasAutostartIntent: true,
      steps: [
        'Settings -> Apps -> Resonira -> Battery -> select "Unrestricted".',
        'Settings -> Device care -> Battery -> Background usage limits -> add Resonira to "Never sleeping apps".',
        'Settings -> Apps -> Resonira -> Mobile data -> Allow background data usage + Allow data usage while Data saver is on.',
      ],
    };
  }
  if (b.includes('motorola') || b.includes('moto')) {
    return {
      brand: 'Motorola (MyUX / Stock Android)',
      hasAutostartIntent: false,
      steps: [
        'Settings -> Apps -> Resonira -> App battery usage -> select "Unrestricted".',
        'Settings -> Apps -> Resonira -> Mobile data & Wi-Fi -> Background data + Unrestricted data usage ON.',
      ],
    };
  }
  return {
    brand: rawBrand || 'Android Device',
    hasAutostartIntent: false,
    steps: [
      'App Info -> App battery usage -> select "Unrestricted".',
      'App Info -> Appear on top / Display over other apps -> Allow.',
      'App Info -> Mobile data & Wi-Fi -> enable Background data + Unrestricted data.',
    ],
  };
}

export async function syncNativeBackgroundConfig(config: {
  supabaseUrl: string;
  supabaseAnonKey: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAtSec?: number;
  agentId: string;
  deviceId: string;
  deviceName?: string;
  autoDialEnabled: boolean;
  selectedSimSlot: number | null;
}): Promise<boolean> {
  if (Platform.OS !== 'android' || typeof NativeModules?.DirectCall?.syncBackgroundConfig !== 'function') {
    return false;
  }
  try {
    return await NativeModules.DirectCall.syncBackgroundConfig(config);
  } catch {
    return false;
  }
}

export async function refreshNativeFcmToken(): Promise<string | null> {
  if (Platform.OS !== 'android' || typeof NativeModules?.DirectCall?.refreshFcmToken !== 'function') {
    return null;
  }
  try {
    return await NativeModules.DirectCall.refreshFcmToken();
  } catch {
    return null;
  }
}

export async function getNativeBackgroundDiagnostics(): Promise<BackgroundDiagnostics | null> {
  if (Platform.OS !== 'android' || typeof NativeModules?.DirectCall?.getBackgroundDiagnostics !== 'function') {
    return null;
  }
  try {
    return await NativeModules.DirectCall.getBackgroundDiagnostics();
  } catch {
    return null;
  }
}

export async function triggerNativeBackgroundTest(): Promise<{ ok: boolean; httpCode?: number; message: string }> {
  if (Platform.OS !== 'android' || typeof NativeModules?.DirectCall?.triggerTestBackgroundCheck !== 'function') {
    return { ok: false, message: 'Native DirectCall module unavailable' };
  }
  try {
    return await NativeModules.DirectCall.triggerTestBackgroundCheck();
  } catch (err: any) {
    return { ok: false, message: err?.message || 'Test failed' };
  }
}

export async function attemptNativeAutoDial(
  phoneNumber: string,
  simSlot?: number | null
): Promise<AutoDialResult> {
  if (!hasNativeDirectCall()) {
    return { ok: false, reason: 'DirectCall native module not available' };
  }

  const normalized = normalizePhoneNumber(phoneNumber);
  if (!isValidCallablePhone(normalized)) {
    return { ok: false, reason: `Invalid phone number: ${phoneNumber}` };
  }

  try {
    await NativeModules.DirectCall.dialImmediate(
      normalized,
      typeof simSlot === 'number' && simSlot >= 0 ? simSlot : -1
    );
    markDialAttemptTimestamp();
    debugCallingLog('DirectCall.dialImmediate', `Auto-dialed ${normalized} (simSlot=${simSlot ?? 'default'})`);
    return { ok: true };
  } catch (err: any) {
    const code = err?.code || '';
    const msg = err?.message || 'Could not start ACTION_CALL';
    debugCallingWarn('DirectCall.dialImmediate', code, msg);
    if (code === 'PERMISSION_DENIED') {
      return { ok: false, needsPermission: true, reason: 'Phone needs Call permission' };
    }
    return { ok: false, reason: msg };
  }
}
