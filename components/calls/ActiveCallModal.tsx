// ==============================================================================
// Resonira CRM: Active Call Status & Control Modal (Desktop Caller Station)
// Real states:
//   pending   -> Waiting for <device>... (or Phone ringing)
//   dialing   -> Dialing... (timer stays 00:00)
//   connected -> Connected 00:00 (timer starts on connected)
//   ended     -> Auto-opens DispositionModal with duration_seconds
// ==============================================================================

import React, { useEffect, useState, useRef } from 'react';
import { View, Text, Pressable, Animated } from 'react-native';
import {
  PhoneCall,
  Clock,
  AlertTriangle,
  RefreshCw,
  CheckCircle2,
  XCircle,
} from 'lucide-react-native';
import { Customer, CallRequest, CallRequestStatus, CallTrackingMetadata } from '@/lib/supabase/types';
import { Button } from '@/components/ui/Button';
import { triggerDirectTel } from '@/lib/calling/telephony';

interface ActiveCallModalProps {
  visible: boolean;
  customer: Customer;
  callRequestId: string | null;
  callRequest?: CallRequest | null;
  currentStatus: CallRequestStatus;
  activeDeviceName?: string;
  isDeviceOnline?: boolean;
  onRetry?: () => void;
  onEndCall?: (tracking: CallTrackingMetadata) => void;
  onDispose: (tracking: CallTrackingMetadata) => void;
  onCancel: () => void;
}

export const ActiveCallModal: React.FC<ActiveCallModalProps> = ({
  visible,
  customer,
  callRequestId,
  callRequest,
  currentStatus,
  activeDeviceName = 'Paired Mobile',
  isDeviceOnline = false,
  onRetry,
  onEndCall,
  onDispose,
  onCancel,
}) => {
  const [elapsed, setElapsed] = useState(0);
  const [manualConnectedAtIso, setManualConnectedAtIso] = useState<string | null>(null);
  const manualConnected = Boolean(manualConnectedAtIso);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoEndedFiredRef = useRef<string | null>(null);
  const pulseAnim = useRef(new Animated.Value(1)).current;

  const rawPhone = customer.contact_no || customer.primary_phone || '';

  const isDialing = currentStatus === 'dialing' && !manualConnected;
  const isConnected = manualConnected || currentStatus === 'connected';
  const isRinging =
    !isConnected && !isDialing && currentStatus === 'pending' && Boolean(callRequest?.ringing_at);
  const isExpired = currentStatus === 'expired' || currentStatus === 'missed' || currentStatus === 'failed';
  const isDeclined = currentStatus === 'cancelled';
  const failureWarning = callRequest?.failure_reason || callRequest?.error_message || null;

  // Pulse animation
  useEffect(() => {
    if (visible && !isExpired && !isDeclined && currentStatus !== 'ended') {
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.12, duration: 600, useNativeDriver: true }),
          Animated.timing(pulseAnim, { toValue: 1, duration: 600, useNativeDriver: true }),
        ])
      ).start();
    }
  }, [visible, isExpired, isDeclined, currentStatus, pulseAnim]);

  // Start stopwatch ONLY on 'connected' (or manual fallback connect)
  useEffect(() => {
    if (visible && isConnected) {
      if (callRequest?.connected_at) {
        const diff = Math.max(
          0,
          Math.floor((Date.now() - new Date(callRequest.connected_at).getTime()) / 1000)
        );
        setElapsed(diff);
      }
      if (!intervalRef.current) {
        intervalRef.current = setInterval(() => {
          setElapsed((e) => e + 1);
        }, 1000);
      }
    } else {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    }
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [visible, isConnected, callRequest?.connected_at]);

  const buildTrackingMetadata = (endedIsoOverride?: string, manualDurOverride?: number): CallTrackingMetadata => {
    const nowIso = endedIsoOverride || new Date().toISOString();
    const initiatedAt = callRequest?.dial_started_at || callRequest?.triggered_at || nowIso;
    const endedAt = callRequest?.ended_at || nowIso;
    const connectedAt = callRequest?.connected_at || manualConnectedAtIso || null;
    const connectedDurationSeconds =
      typeof callRequest?.duration_seconds === 'number'
        ? callRequest.duration_seconds
        : typeof manualDurOverride === 'number'
          ? manualDurOverride
          : elapsed;

    let totalDurationSeconds: number | null =
      typeof callRequest?.total_duration_seconds === 'number'
        ? callRequest.total_duration_seconds
        : null;
    if (totalDurationSeconds === null && initiatedAt && endedAt) {
      const diff = Math.round((new Date(endedAt).getTime() - new Date(initiatedAt).getTime()) / 1000);
      if (!Number.isNaN(diff) && diff >= 0) totalDurationSeconds = diff;
    }

    const trackingSource: CallTrackingMetadata['trackingSource'] =
      callRequest?.duration_source === 'android_call_log'
        ? 'android_call_log'
        : callRequest?.duration_source === 'telephony_offhook' || callRequest?.connected_at
          ? 'telephony_offhook'
          : 'desktop_fallback';

    return {
      callRequestId,
      initiatedAt,
      connectedAt,
      endedAt,
      connectedDurationSeconds,
      totalDurationSeconds,
      trackingSource,
    };
  };

  // Auto-open DispositionModal when phone reports 'ended'
  useEffect(() => {
    if (!visible || !callRequestId || currentStatus !== 'ended') return;
    if (autoEndedFiredRef.current === callRequestId) return;
    autoEndedFiredRef.current = callRequestId;

    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    onDispose(buildTrackingMetadata());
  }, [visible, callRequestId, currentStatus, callRequest?.duration_seconds, callRequest?.total_duration_seconds, callRequest?.ended_at, elapsed, onDispose]);

  // Reset on close / new request
  useEffect(() => {
    if (!visible) {
      setElapsed(0);
      setManualConnectedAtIso(null);
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    }
  }, [visible]);

  useEffect(() => {
    setElapsed(0);
    setManualConnectedAtIso(null);
    autoEndedFiredRef.current = null;
  }, [callRequestId]);

  if (!visible) return null;

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60).toString().padStart(2, '0');
    const s = (secs % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const handleDirectMacDial = () => {
    triggerDirectTel(rawPhone);
    setManualConnectedAtIso((prev) => prev || new Date().toISOString());
  };

  const handleManualEndCall = () => {
    if (intervalRef.current) clearInterval(intervalRef.current);
    const endedIso = new Date().toISOString();
    const meta = buildTrackingMetadata(endedIso, elapsed);
    onEndCall?.(meta);
    onDispose(meta);
  };

  const borderColor = isConnected
    ? '#10b981'
    : isExpired || isDeclined
      ? '#ef4444'
      : isDialing || isRinging
        ? '#f59e0b'
        : '#38bdf8';

  const statusHeadline = isConnected
    ? `Connected ${formatTime(elapsed)}`
    : isDialing
      ? `Dialing... (${activeDeviceName})`
      : isExpired
        ? 'Phone did not respond (60s timeout)'
        : isDeclined
          ? `Cancelled on ${activeDeviceName}`
          : isRinging
            ? `Phone ringing on ${activeDeviceName}...`
            : `Waiting for ${activeDeviceName}...`;

  const statusColor = isConnected
    ? '#10b981'
    : isExpired || isDeclined
      ? '#f87171'
      : isDialing || isRinging
        ? '#fbbf24'
        : '#38bdf8';

  return (
    <View
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(0,0,0,0.85)',
        justifyContent: 'center',
        alignItems: 'center',
        zIndex: 9999,
        padding: 24,
      }}
    >
      <View
        style={{
          backgroundColor: '#0f172a',
          borderRadius: 20,
          borderWidth: 1,
          borderColor,
          width: '100%',
          maxWidth: 480,
          padding: 28,
          gap: 18,
          alignItems: 'center',
          shadowColor: borderColor,
          shadowOffset: { width: 0, height: 20 },
          shadowOpacity: 0.35,
          shadowRadius: 30,
        }}
      >
        {/* Call Avatar */}
        <Animated.View style={{ transform: [{ scale: pulseAnim }] }}>
          <View
            style={{
              width: 72,
              height: 72,
              borderRadius: 36,
              backgroundColor: isConnected
                ? 'rgba(16, 185, 129, 0.15)'
                : isExpired || isDeclined
                  ? 'rgba(239, 68, 68, 0.15)'
                  : 'rgba(56, 189, 248, 0.15)',
              borderWidth: 2,
              borderColor,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {isExpired ? (
              <AlertTriangle size={32} color="#f87171" />
            ) : isDeclined ? (
              <XCircle size={32} color="#f87171" />
            ) : (
              <PhoneCall size={32} color={statusColor} />
            )}
          </View>
        </Animated.View>

        {/* Customer Info */}
        <View style={{ alignItems: 'center', gap: 4 }}>
          <Text style={{ fontSize: 22, fontWeight: '800', color: '#f8fafc', textAlign: 'center' }}>
            {customer.name}
          </Text>
          <Text style={{ fontSize: 18, color: '#38bdf8', fontFamily: 'monospace', fontWeight: '700' }}>
            {rawPhone}
          </Text>
          {Boolean(customer.type_of_business || customer.business_name) && (
            <Text style={{ fontSize: 13, color: '#94a3b8' }}>
              {customer.type_of_business || customer.business_name}
            </Text>
          )}
        </View>

        {/* Permission / Failure Warning Banner */}
        {Boolean(failureWarning) && (
          <View
            style={{
              width: '100%',
              backgroundColor: 'rgba(245, 158, 11, 0.12)',
              borderColor: 'rgba(245, 158, 11, 0.4)',
              borderWidth: 1,
              borderRadius: 10,
              padding: 10,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <AlertTriangle size={16} color="#fbbf24" />
            <Text style={{ fontSize: 12, color: '#fbbf24', fontWeight: '700', flex: 1 }}>
              {failureWarning}
            </Text>
          </View>
        )}

        {/* Live Status & Timer Box */}
        <View
          style={{
            alignItems: 'center',
            gap: 8,
            backgroundColor: '#090d16',
            paddingVertical: 14,
            paddingHorizontal: 20,
            borderRadius: 14,
            width: '100%',
            borderWidth: 1,
            borderColor: '#1e293b',
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View
              style={{
                width: 9,
                height: 9,
                borderRadius: 4.5,
                backgroundColor: statusColor,
              }}
            />
            <Text
              style={{
                fontSize: 13,
                fontWeight: '700',
                color: statusColor,
                textTransform: 'uppercase',
                letterSpacing: 0.5,
                textAlign: 'center',
              }}
            >
              {statusHeadline}
            </Text>
          </View>

          <Text style={{ fontSize: 11, color: '#94a3b8', textAlign: 'center' }}>
            {isConnected
              ? '🟢 Call active — timer running (Android OFFHOOK begins on SIM session; auto-logs on hang-up)'
              : isDialing
                ? '📞 Placing SIM call on phone — waiting for SIM state...'
                : isRinging
                  ? '🔔 Phone alerted — awaiting call start...'
                  : isExpired || isDeclined
                    ? 'No dial completed on mobile companion'
                    : isDeviceOnline
                      ? '📡 Sending to online Android dialer...'
                      : '⚠️ Active phone is offline — check Resonira Dialer app on phone'}
          </Text>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
            <Clock size={18} color={isConnected ? '#10b981' : '#64748b'} />
            <Text
              style={{
                fontSize: 32,
                fontWeight: '800',
                color: isConnected ? '#f8fafc' : '#64748b',
                fontFamily: 'monospace',
              }}
            >
              {isConnected ? formatTime(elapsed) : '00:00'}
            </Text>
          </View>
        </View>

        {/* Actions */}
        <View style={{ width: '100%', gap: 10 }}>
          {(isExpired || isDeclined) && onRetry && (
            <Button
              title="🔄 Retry Phone Call"
              size="md"
              variant="primary"
              icon={<RefreshCw size={15} color="#fff" />}
              onPress={onRetry}
            />
          )}

          {!isConnected && !isExpired && !isDeclined && (
            <Button
              title="▶ Mark Connected (Fallback Timer)"
              size="md"
              variant="primary"
              icon={<CheckCircle2 size={15} color="#fff" />}
              onPress={() => setManualConnectedAtIso(new Date().toISOString())}
            />
          )}

          <Button
            title="📞 Dial from this Mac (FaceTime / Chrome Sync)"
            size="md"
            variant="secondary"
            onPress={handleDirectMacDial}
          />

          <Button
            title="🔴 End Call & Log Disposition"
            size="lg"
            variant="success"
            onPress={handleManualEndCall}
          />
        </View>

        <Pressable onPress={onCancel} style={{ paddingVertical: 4, paddingHorizontal: 20 }}>
          <Text style={{ fontSize: 13, color: '#64748b', fontWeight: '500', textDecorationLine: 'underline' }}>
            Dismiss Without Logging
          </Text>
        </Pressable>
      </View>
    </View>
  );
};
