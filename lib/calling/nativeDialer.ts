// ==============================================================================
// Resonira CRM: Companion Fast Mode Setting (Web / PWA Safe)
// When Fast mode is ON, the incoming overlay renders a full-screen 1-tap CALL
// button and triggers tel: synchronously before any network await.
// ==============================================================================

const FAST_MODE_KEY = 'resonira_fast_mode_enabled';
let memoryFastMode = true;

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
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    try {
      window.localStorage.setItem(FAST_MODE_KEY, String(enabled));
    } catch {}
  }
}
