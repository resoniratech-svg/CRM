// ==============================================================================
// Resonira CRM: Mobile Incoming Call Overlay (PWA / Mobile Web)
// Supports Fast mode (full-screen 1-tap CALL button with synchronous tel: link)
// ==============================================================================

import React, { useEffect, useRef } from 'react';
import { View, Text, Pressable, Animated, Platform } from 'react-native';
import { PhoneCall, PhoneOff, MapPin, Building2, Zap } from 'lucide-react-native';

interface IncomingCallOverlayProps {
  visible: boolean;
  customerName: string;
  businessName?: string;
  phoneNumber: string;
  customerCity?: string;
  fastMode?: boolean;
  onAccept: () => void;
  onDecline: () => void;
  isDialing?: boolean;
}

export const IncomingCallOverlay: React.FC<IncomingCallOverlayProps> = ({
  visible,
  customerName,
  businessName,
  phoneNumber,
  customerCity,
  fastMode = true,
  onAccept,
  onDecline,
  isDialing = false,
}) => {
  const slideAnim = useRef(new Animated.Value(-360)).current;
  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (visible) {
      Animated.spring(slideAnim, {
        toValue: 0,
        useNativeDriver: true,
        tension: 65,
        friction: 9,
      }).start();

      Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.12, duration: 400, useNativeDriver: true }),
          Animated.timing(pulseAnim, { toValue: 1, duration: 400, useNativeDriver: true }),
        ])
      ).start();
    } else {
      Animated.timing(slideAnim, { toValue: -360, duration: 200, useNativeDriver: true }).start();
    }
  }, [visible, pulseAnim, slideAnim]);

  if (!visible) return null;

  if (fastMode) {
    return (
      <View
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: '#022c22',
          padding: 24,
          paddingTop: Platform.OS === 'ios' ? 60 : 32,
          paddingBottom: 32,
          zIndex: 99999,
          justifyContent: 'space-between',
        }}
      >
        {/* Top Tag */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Zap size={16} color="#34d399" />
            <Text style={{ fontSize: 13, fontWeight: '800', color: '#34d399', textTransform: 'uppercase', letterSpacing: 1 }}>
              Incoming Desktop Call · Fast Mode
            </Text>
          </View>
          <Text style={{ fontSize: 12, color: '#6ee7b7', fontWeight: '600' }}>1-Tap SIM Dial</Text>
        </View>

        {/* Center Customer Card */}
        <View style={{ alignItems: 'center', gap: 14 }}>
          <Animated.View
            style={{
              width: 96,
              height: 96,
              borderRadius: 48,
              backgroundColor: 'rgba(16, 185, 129, 0.25)',
              borderWidth: 3,
              borderColor: '#10b981',
              alignItems: 'center',
              justifyContent: 'center',
              transform: [{ scale: pulseAnim }],
            }}
          >
            <PhoneCall size={42} color="#34d399" />
          </Animated.View>

          <Text style={{ fontSize: 28, fontWeight: '900', color: '#f8fafc', textAlign: 'center' }}>
            {customerName}
          </Text>

          {Boolean(businessName) && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Building2 size={15} color="#a7f3d0" />
              <Text style={{ fontSize: 16, fontWeight: '600', color: '#a7f3d0', textAlign: 'center' }}>
                {businessName}
              </Text>
            </View>
          )}

          <Text style={{ fontSize: 24, color: '#34d399', fontFamily: 'monospace', fontWeight: '800', marginTop: 4 }}>
            {phoneNumber}
          </Text>

          {Boolean(customerCity) && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <MapPin size={14} color="#94a3b8" />
              <Text style={{ fontSize: 14, color: '#94a3b8' }}>{customerCity}</Text>
            </View>
          )}
        </View>

        {/* Full-Width Large 1-Tap CALL + Decline */}
        <View style={{ gap: 14 }}>
          <Pressable
            onPress={onAccept}
            disabled={isDialing}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 12,
              paddingVertical: 24,
              borderRadius: 18,
              backgroundColor: pressed || isDialing ? '#047857' : '#10b981',
              borderWidth: 2,
              borderColor: '#6ee7b7',
              shadowColor: '#10b981',
              shadowOffset: { width: 0, height: 6 },
              shadowOpacity: 0.5,
              shadowRadius: 16,
            })}
          >
            <PhoneCall size={28} color="#ffffff" />
            <Text style={{ fontSize: 22, fontWeight: '900', color: '#ffffff', letterSpacing: 1 }}>
              {isDialing ? 'DIALING...' : 'CALL'}
            </Text>
          </Pressable>

          <Pressable
            onPress={onDecline}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              paddingVertical: 14,
              borderRadius: 14,
              backgroundColor: pressed ? '#450a0a' : 'rgba(127, 29, 29, 0.85)',
              borderWidth: 1,
              borderColor: '#ef4444',
            })}
          >
            <PhoneOff size={18} color="#fca5a5" />
            <Text style={{ fontSize: 15, fontWeight: '700', color: '#fca5a5' }}>Decline</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <Animated.View
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        backgroundColor: '#022c22',
        borderBottomWidth: 2,
        borderBottomColor: '#10b981',
        padding: 20,
        paddingTop: Platform.OS === 'ios' ? 50 : 22,
        zIndex: 99999,
        shadowColor: '#10b981',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.5,
        shadowRadius: 20,
        transform: [{ translateY: slideAnim }],
      }}
    >
      {/* Header Label */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Zap size={14} color="#34d399" />
          <Text style={{ fontSize: 12, fontWeight: '800', color: '#34d399', textTransform: 'uppercase', letterSpacing: 1 }}>
            Incoming Desktop Call Request
          </Text>
        </View>
        <Text style={{ fontSize: 11, color: '#6ee7b7', fontWeight: '600' }}>SIM Dialer</Text>
      </View>

      {/* Customer Info */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 18 }}>
        <Animated.View
          style={{
            width: 58,
            height: 58,
            borderRadius: 29,
            backgroundColor: 'rgba(16, 185, 129, 0.25)',
            borderWidth: 2,
            borderColor: '#10b981',
            alignItems: 'center',
            justifyContent: 'center',
            transform: [{ scale: pulseAnim }],
          }}
        >
          <PhoneCall size={26} color="#10b981" />
        </Animated.View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 21, fontWeight: '800', color: '#f8fafc' }} numberOfLines={1}>
            {customerName}
          </Text>
          {Boolean(businessName) && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 }}>
              <Building2 size={13} color="#a7f3d0" />
              <Text style={{ fontSize: 13, fontWeight: '600', color: '#a7f3d0' }} numberOfLines={1}>
                {businessName}
              </Text>
            </View>
          )}
          <Text style={{ fontSize: 17, color: '#34d399', fontFamily: 'monospace', fontWeight: '800', marginTop: 3 }}>
            {phoneNumber}
          </Text>
          {Boolean(customerCity) && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 }}>
              <MapPin size={12} color="#94a3b8" />
              <Text style={{ fontSize: 12, color: '#94a3b8' }}>{customerCity}</Text>
            </View>
          )}
        </View>
      </View>

      {/* Action Buttons */}
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Pressable
          onPress={onDecline}
          style={({ pressed }) => ({
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            paddingVertical: 14,
            borderRadius: 12,
            backgroundColor: pressed ? '#450a0a' : '#7f1d1d',
            borderWidth: 1,
            borderColor: '#ef4444',
          })}
        >
          <PhoneOff size={18} color="#fca5a5" />
          <Text style={{ fontSize: 14, fontWeight: '700', color: '#fca5a5' }}>Decline</Text>
        </Pressable>

        <Pressable
          onPress={onAccept}
          disabled={isDialing}
          style={({ pressed }) => ({
            flex: 2.2,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            paddingVertical: 14,
            borderRadius: 12,
            backgroundColor: pressed || isDialing ? '#047857' : '#059669',
            borderWidth: 1,
            borderColor: '#34d399',
          })}
        >
          <PhoneCall size={20} color="#ffffff" />
          <Text style={{ fontSize: 15, fontWeight: '800', color: '#ffffff' }}>
            {isDialing ? 'Opening Dialer...' : 'CALL'}
          </Text>
        </Pressable>
      </View>
    </Animated.View>
  );
};
