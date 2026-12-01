// ==============================================================================
// Resonira CRM: Active Call Status & Control Modal (Desktop Caller Station)
// States: Waiting for <device>... -> Phone ringing -> Connected 00:00 -> End/Retry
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
import { Customer, CallRequest, CallRequestStatus } from '@/lib/supabase/types';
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
  onEndCall?: (durationSeconds: number) => void;
  onDispose: (durationSeconds: number) => void;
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
  const [manualConnected, setManualConnected] = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pulseAnim = useRef(new Animated.Value(1)).current;

  const rawPhone = customer.contact_no || customer.primary_phone || '';

  const isConnected =
    manualConnected || currentStatus === 'dialing' || currentStatus === 'connected';
  const isRinging =
    !isConnected && currentStatus === 'pending' && Boolean(callRequest?.ringing_at);
  const isExpired = currentStatus === 'expired' || currentStatus === 'missed';
  const isDeclined = currentStatus === 'cancelled' || currentStatus === 'failed';

  // Pulse animation while active
  useEffect(() => {
    if (visible && !isExpired && !isDeclined) {
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.12, duration: 600, useNativeDriver: true }),
          Animated.timing(pulseAnim, { toValue: 1, duration: 600, useNativeDriver: true }),
        ])
      ).start();
    }
  }, [visible, isExpired, isDeclined, pulseAnim]);

  // Start stopwatch automatically when phone accepts/dials or Mac dial is triggered
  useEffect(() => {
    if (visible && isConnected) {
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
  }, [visible, isConnected]);

  // Reset state when modal closes or switches callRequestId
  useEffect(() => {
    if (!visible) {
      setElapsed(0);
      setManualConnected(false);
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    }
  }, [visible]);

  useEffect(() => {
    setElapsed(0);
    setManualConnected(false);
  }, [callRequestId]);

  if (!visible) return null;

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60).toString().padStart(2, '0');
    const s = (secs % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const handleDirectMacDial = () => {
    triggerDirectTel(rawPhone);
    setManualConnected(true);
  };

  const handleEndCall = () => {
    if (intervalRef.current) clearInterval(intervalRef.current);
    const finalDuration = elapsed || 1;
    onEndCall?.(finalDuration);
    onDispose(finalDuration);
  };

  const borderColor = isConnected
    ? '#10b981'
    : isExpired || isDeclined
      ? '#ef4444'
      : isRinging
        ? '#f59e0b'
        : '#38bdf8';

  const statusHeadline = isConnected
    ? `Connected ${formatTime(elapsed)} · ${activeDeviceName}`
    : isExpired
      ? 'Phone did not respond (60s timeout)'
      : isDeclined
        ? `Declined on ${activeDeviceName}`
        : isRinging
          ? `Phone ringing on ${activeDeviceName}...`
          : `Waiting for ${activeDeviceName}...`;

  const statusColor = isConnected
    ? '#10b981'
    : isExpired || isDeclined
      ? '#f87171'
      : isRinging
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

          {/* Progress Steps Indicator */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 }}>
            <Text style={{ fontSize: 11, color: '#94a3b8' }}>
              {isConnected
                ? '🟢 SIM Dialing Active'
                : isRinging
                  ? '🔔 Tap "CALL VIA SIM" on phone'
                  : isExpired || isDeclined
                    ? 'No response from mobile companion'
                    : isDeviceOnline
                      ? '📡 Sending to online companion...'
                      : '⚠️ Companion appears offline — check phone screen'}
            </Text>
          </View>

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
              {formatTime(elapsed)}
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
              title="▶ Mark Connected / Start Timer"
              size="md"
              variant="primary"
              icon={<CheckCircle2 size={15} color="#fff" />}
              onPress={() => setManualConnected(true)}
            />
          )}

          {/* Direct Mac Fallback */}
          <Button
            title="📞 Dial from this Mac (FaceTime / Chrome Sync)"
            size="md"
            variant="secondary"
            onPress={handleDirectMacDial}
          />

          {/* End Call & Log Disposition */}
          <Button
            title="🔴 End Call & Log Disposition"
            size="lg"
            variant="success"
            onPress={handleEndCall}
          />
        </View>

        {/* Cancel */}
        <Pressable onPress={onCancel} style={{ paddingVertical: 4, paddingHorizontal: 20 }}>
          <Text style={{ fontSize: 13, color: '#64748b', fontWeight: '500', textDecorationLine: 'underline' }}>
            Dismiss Without Logging
          </Text>
        </Pressable>
      </View>
    </View>
  );
};
