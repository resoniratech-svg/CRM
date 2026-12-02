// ==============================================================================
// Cross-platform spreadsheet byte loader (Web + Native Android/iOS)
// Supports .xlsx, .xls, and .csv via DocumentPicker + FileSystem on native.
// ==============================================================================

import { Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import { base64ToUint8Array } from './importEngine';

export interface LoadedSpreadsheetFile {
  name: string;
  bytes: Uint8Array;
}

export async function readWebFileBytes(file: File): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === 'function') {
    const buf = await file.arrayBuffer();
    return new Uint8Array(buf);
  }
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(new Uint8Array(reader.result));
      } else {
        reject(new Error('Could not read selected file bytes.'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('File read error'));
    reader.readAsArrayBuffer(file);
  });
}

export async function pickNativeSpreadsheetFile(): Promise<LoadedSpreadsheetFile | null> {
  if (Platform.OS === 'web') return null;

  const result = await DocumentPicker.getDocumentAsync({
    type: [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel',
      'text/csv',
      'text/comma-separated-values',
      'application/csv',
      '*/*',
    ],
    copyToCacheDirectory: true,
    multiple: false,
  });

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }

  const asset = result.assets[0];
  const fileName = asset.name || 'leads_import.xlsx';

  // Primary native read: Expo FileSystem base64 -> Uint8Array
  try {
    const base64 = await FileSystem.readAsStringAsync(asset.uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    return {
      name: fileName,
      bytes: base64ToUint8Array(base64),
    };
  } catch {
    // Fallback via fetch().arrayBuffer() if URI is http/blob/content
    const resp = await fetch(asset.uri);
    const buf = await resp.arrayBuffer();
    return {
      name: fileName,
      bytes: new Uint8Array(buf),
    };
  }
}
