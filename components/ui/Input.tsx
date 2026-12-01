// ==============================================================================
// Resonira CRM: Text & Search Input
// ==============================================================================

import React from 'react';
import { View, TextInput, Text, StyleSheet, ViewStyle, TextInputProps } from 'react-native';

interface InputProps extends TextInputProps {
  label?: string;
  error?: string;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  containerStyle?: ViewStyle;
}

export const Input: React.FC<InputProps> = ({
  label,
  error,
  leftIcon,
  rightIcon,
  containerStyle,
  style,
  ...rest
}) => {
  return (
    <View style={[{ gap: 6 }, containerStyle]}>
      {label ? (
        <Text style={{ fontSize: 13, fontWeight: '500', color: '#94a3b8' }}>
          {label}
        </Text>
      ) : null}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: '#1e293b',
          borderWidth: 1,
          borderColor: error ? '#ef4444' : '#334155',
          borderRadius: 8,
          paddingHorizontal: 12,
        }}
      >
        {leftIcon ? <View style={{ marginRight: 8 }}>{leftIcon}</View> : null}
        <TextInput
          placeholderTextColor="#64748b"
          style={[
            {
              flex: 1,
              color: '#f8fafc',
              paddingVertical: 10,
              fontSize: 14,
            },
            style,
          ]}
          {...rest}
        />
        {rightIcon ? <View style={{ marginLeft: 8 }}>{rightIcon}</View> : null}
      </View>
      {error ? (
        <Text style={{ fontSize: 12, color: '#ef4444' }}>{error}</Text>
      ) : null}
    </View>
  );
};
