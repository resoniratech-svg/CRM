// ==============================================================================
// Resonira CRM: Reusable Button Component
// ==============================================================================

import React from 'react';
import { Pressable, Text, ActivityIndicator, StyleSheet, ViewStyle, TextStyle } from 'react-native';

interface ButtonProps {
  title?: string;
  label?: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'success' | 'outline' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  disabled?: boolean;
  loading?: boolean;
  icon?: React.ReactNode;
  style?: ViewStyle;
  textStyle?: TextStyle;
}

export const Button: React.FC<ButtonProps> = ({
  title,
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled = false,
  loading = false,
  icon,
  style,
  textStyle,
}) => {
  const displayTitle = title || label || '';
  const getContainerStyle = (pressed: boolean): ViewStyle => {
    let base: ViewStyle = {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 8,
      opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
    };

    if (size === 'sm') {
      base = { ...base, paddingVertical: 6, paddingHorizontal: 12, gap: 6 };
    } else if (size === 'lg') {
      base = { ...base, paddingVertical: 14, paddingHorizontal: 24, gap: 10 };
    } else {
      base = { ...base, paddingVertical: 10, paddingHorizontal: 16, gap: 8 };
    }

    switch (variant) {
      case 'primary':
        return { ...base, backgroundColor: '#0d9488' }; // Teal 600
      case 'secondary':
        return { ...base, backgroundColor: '#334155' }; // Slate 700
      case 'success':
        return { ...base, backgroundColor: '#10b981' }; // Emerald 500
      case 'danger':
        return { ...base, backgroundColor: '#ef4444' }; // Red 500
      case 'outline':
        return {
          ...base,
          backgroundColor: 'transparent',
          borderWidth: 1,
          borderColor: '#475569',
        };
      case 'ghost':
        return { ...base, backgroundColor: 'transparent' };
      default:
        return base;
    }
  };

  const getTextStyle = (): TextStyle => {
    let base: TextStyle = {
      fontWeight: '600',
    };

    if (size === 'sm') {
      base = { ...base, fontSize: 13 };
    } else if (size === 'lg') {
      base = { ...base, fontSize: 16 };
    } else {
      base = { ...base, fontSize: 14 };
    }

    if (variant === 'outline' || variant === 'ghost') {
      return { ...base, color: '#f8fafc' };
    }
    return { ...base, color: '#ffffff' };
  };

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [getContainerStyle(pressed), style]}
    >
      {loading ? (
        <ActivityIndicator size="small" color="#ffffff" />
      ) : (
        <>
          {icon}
          <Text style={[getTextStyle(), textStyle]}>{displayTitle}</Text>
        </>
      )}
    </Pressable>
  );
};
