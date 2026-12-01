// ==============================================================================
// Resonira CRM: Cross-Platform Key-Value Storage (Web localStorage / Native AsyncStorage)
// ==============================================================================

import { Platform } from 'react-native';

const memoryStore = new Map<string, string>();

function getAsyncStorage(): any | null {
  if (Platform.OS === 'web') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('@react-native-async-storage/async-storage').default;
  } catch {
    return null;
  }
}

export async function getPersistedItem(key: string): Promise<string | null> {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return memoryStore.get(key) ?? null;
    }
  }
  const asyncStorage = getAsyncStorage();
  if (asyncStorage) {
    try {
      return await asyncStorage.getItem(key);
    } catch {}
  }
  return memoryStore.get(key) ?? null;
}

export async function setPersistedItem(key: string, value: string | null): Promise<void> {
  if (value === null) {
    memoryStore.delete(key);
  } else {
    memoryStore.set(key, value);
  }

  if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    try {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, value);
    } catch {}
    return;
  }

  const asyncStorage = getAsyncStorage();
  if (asyncStorage) {
    try {
      if (value === null) await asyncStorage.removeItem(key);
      else await asyncStorage.setItem(key, value);
    } catch {}
  }
}
