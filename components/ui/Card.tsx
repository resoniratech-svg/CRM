// ==============================================================================
// Resonira CRM: Card Container
// ==============================================================================

import React from 'react';
import { View, ViewStyle, Pressable } from 'react-native';

interface CardProps {
  children: React.ReactNode;
  style?: ViewStyle;
  onPress?: () => void;
  selected?: boolean;
}

export const Card: React.FC<CardProps> = ({
  children,
  style,
  onPress,
  selected = false,
}) => {
  const baseStyle: ViewStyle = {
    backgroundColor: '#1e293b',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: selected ? '#0d9488' : '#334155',
    padding: 16,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 6,
  };

  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [
          baseStyle,
          { cursor: 'pointer' } as any,
          pressed && { opacity: 0.9, backgroundColor: '#243247' },
          style,
        ]}
      >
        {children}
      </Pressable>
    );
  }

  return <View style={[baseStyle, style]}>{children}</View>;
};
