// ==============================================================================
// Resonira CRM: Native Android Dialer APK Download Page (/download)
// QR code, direct APK download button, and sideload + permissions guide.
// ==============================================================================

import React from 'react';
import { View, Text, ScrollView, Image, Linking, Platform, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Smartphone, Download, ShieldCheck, ArrowLeft, QrCode, BatteryCharging, Layers } from 'lucide-react-native';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';

const APK_VERSION = '1.0.0';
const APK_DOWNLOAD_URL =
  process.env.EXPO_PUBLIC_ANDROID_APK_URL || '/downloads/resonira.apk';

export default function DownloadApkScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isCompact = width < 640;

  const siteOrigin =
    Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://crm-9t61.netlify.app';

  const downloadPageUrl = `${siteOrigin}/download`;
  const apkFullUrl = APK_DOWNLOAD_URL.startsWith('http')
    ? APK_DOWNLOAD_URL
    : `${siteOrigin}${APK_DOWNLOAD_URL}`;

  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(downloadPageUrl)}`;

  const handleDownloadApk = () => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.location.href = apkFullUrl;
    } else {
      Linking.openURL(apkFullUrl).catch(() => {});
    }
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: '#090d16' }}
      contentContainerStyle={{
        padding: isCompact ? 14 : 24,
        paddingTop: Math.max(insets.top, 16) + 8,
        paddingBottom: Math.max(insets.bottom, 24) + 16,
        gap: 16,
        maxWidth: 760,
        alignSelf: 'center',
        width: '100%',
      }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1, minWidth: 0 }}>
          <View style={{ width: 46, height: 46, borderRadius: 12, backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center', padding: 3, flexShrink: 0 }}>
            <Image
              source={require('@/assets/resonira-logo.png')}
              style={{ width: 40, height: 40 }}
              resizeMode="contain"
            />
          </View>
          <View style={{ flexShrink: 1, minWidth: 0 }}>
            <Text style={{ fontSize: isCompact ? 18 : 22, fontWeight: '800', color: '#f8fafc' }}>
              Download Resonira Android App
            </Text>
            <Text style={{ fontSize: 12, color: '#94a3b8' }}>
              Latest Version: v{APK_VERSION} • Zero-tap SIM calling from Desktop CRM
            </Text>
          </View>
        </View>

        <Button
          title="Back to CRM"
          size="sm"
          variant="outline"
          icon={<ArrowLeft size={14} color="#2dd4bf" />}
          onPress={() => router.replace('/')}
        />
      </View>

      {/* Main Download & QR Card */}
      <Card style={{ gap: 18, borderColor: '#10b981' }}>
        <View style={{ flexDirection: isCompact ? 'column' : 'row', gap: 20, alignItems: isCompact ? 'stretch' : 'center' }}>
          <View style={{ backgroundColor: '#ffffff', padding: 12, borderRadius: 14, alignSelf: isCompact ? 'center' : 'flex-start' }}>
            <Image source={{ uri: qrUrl }} style={{ width: 168, height: 168 }} />
          </View>

          <View style={{ flex: isCompact ? undefined : 1, minWidth: 0, width: isCompact ? '100%' : undefined, gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <QrCode size={16} color="#2dd4bf" />
              <Badge label={`Version ${APK_VERSION} (Android 10+ APK)`} variant="success" size="sm" />
            </View>
            <Text style={{ fontSize: 15, fontWeight: '700', color: '#f8fafc' }}>
              Scan this QR code or tap Download APK directly
            </Text>
            <Text style={{ fontSize: 12, color: '#94a3b8', lineHeight: 18 }}>
              Unlike the mobile browser (which shows "Open with Phone / Zoom" and needs manual taps), the native APK uses Android `ACTION_CALL` to dial immediately with zero phone taps.
            </Text>

            <Button
              title={`⬇️ Download APK (v${APK_VERSION})`}
              size="lg"
              variant="success"
              icon={<Download size={18} color="#fff" />}
              onPress={handleDownloadApk}
            />

            <Text style={{ fontSize: 11, color: '#64748b', fontFamily: 'monospace' }} selectable>
              {apkFullUrl}
            </Text>
          </View>
        </View>
      </Card>

      {/* Install Steps */}
      <Card style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <ShieldCheck size={18} color="#38bdf8" />
          <Text style={{ fontSize: 16, fontWeight: '800', color: '#f8fafc' }}>
            Installation Instructions (Sideloading)
          </Text>
        </View>
        <Text style={{ fontSize: 13, color: '#cbd5e1', lineHeight: 20 }}>
          1. Open the downloaded `.apk` file from Chrome Downloads or your Files app.
        </Text>
        <Text style={{ fontSize: 13, color: '#cbd5e1', lineHeight: 20 }}>
          2. If Android prompts <Text style={{ fontWeight: '700', color: '#f8fafc' }}>"For your security, your phone is not allowed to install unknown apps from this source"</Text>, tap <Text style={{ fontWeight: '700', color: '#2dd4bf' }}>Settings</Text> and toggle <Text style={{ fontWeight: '700', color: '#2dd4bf' }}>"Allow from this source"</Text> ON.
        </Text>
        <Text style={{ fontSize: 13, color: '#cbd5e1', lineHeight: 20 }}>
          3. Tap <Text style={{ fontWeight: '700', color: '#f8fafc' }}>Install</Text>, open <Text style={{ fontWeight: '700', color: '#2dd4bf' }}>Resonira Dialer</Text>, and sign in with the same CRM account as your desktop.
        </Text>
      </Card>

      {/* Required Permissions */}
      <Card style={{ gap: 12, borderColor: 'rgba(245, 158, 11, 0.35)' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Layers size={18} color="#f59e0b" />
          <Text style={{ fontSize: 16, fontWeight: '800', color: '#f8fafc' }}>
            Required One-Time Permissions
          </Text>
        </View>
        <Text style={{ fontSize: 13, color: '#94a3b8', lineHeight: 20 }}>
          • <Text style={{ color: '#f8fafc', fontWeight: '700' }}>Phone (`CALL_PHONE` + `READ_PHONE_STATE`):</Text> Places outbound calls automatically via your SIM without manual confirmation and detects when the call connects/ends to auto-start & stop the desktop timer.
        </Text>
        <Text style={{ fontSize: 13, color: '#94a3b8', lineHeight: 20 }}>
          • <Text style={{ color: '#f8fafc', fontWeight: '700' }}>Notifications (`POST_NOTIFICATIONS`):</Text> Keeps the persistent dialer listener notification active and delivers high-priority background call alerts.
        </Text>
        <Text style={{ fontSize: 13, color: '#94a3b8', lineHeight: 20 }}>
          • <Text style={{ color: '#f8fafc', fontWeight: '700' }}>Battery Optimization = Unrestricted & Display Over Other Apps:</Text> Required on Android 10+ (especially Realme / OnePlus / Xiaomi) so incoming call requests wake the dialer even while your phone is locked or in the background.
        </Text>
      </Card>

      <Card style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 14, fontWeight: '700', color: '#f8fafc' }}>
            Using iPhone or want to test via browser right now?
          </Text>
          <Text style={{ fontSize: 12, color: '#94a3b8' }}>
            Open the Web Companion fallback with 1-tap dialing.
          </Text>
        </View>
        <Button title="Open /companion Fallback" size="sm" variant="secondary" onPress={() => router.push('/companion')} />
      </Card>
    </ScrollView>
  );
}
