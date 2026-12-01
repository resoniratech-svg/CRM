// ==============================================================================
// Resonira CRM: Loading Skeleton Components
// ==============================================================================

import React, { useEffect, useRef } from 'react';
import { View, Animated, ViewStyle } from 'react-native';

interface SkeletonProps {
  width?: number | string;
  height?: number | string;
  borderRadius?: number;
  style?: ViewStyle;
}

export const Skeleton: React.FC<SkeletonProps> = ({
  width = '100%',
  height = 20,
  borderRadius = 6,
  style,
}) => {
  const opacity = useRef(new Animated.Value(0.3)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 0.8,
          duration: 800,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 0.3,
          duration: 800,
          useNativeDriver: true,
        }),
      ])
    );
    animation.start();
    return () => animation.stop();
  }, [opacity]);

  return (
    <Animated.View
      style={[
        {
          width: width as any,
          height: height as any,
          borderRadius,
          backgroundColor: '#334155',
          opacity,
        },
        style,
      ]}
    />
  );
};

export const CustomerListSkeleton = () => (
  <View style={{ gap: 12, padding: 16 }}>
    {[1, 2, 3, 4, 5].map((i) => (
      <View
        key={i}
        style={{
          backgroundColor: '#1e293b',
          borderRadius: 12,
          padding: 16,
          gap: 10,
          borderWidth: 1,
          borderColor: '#334155',
        }}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Skeleton width="45%" height={18} />
          <Skeleton width={80} height={22} borderRadius={999} />
        </View>
        <Skeleton width="70%" height={14} />
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
          <Skeleton width={60} height={18} borderRadius={999} />
          <Skeleton width={75} height={18} borderRadius={999} />
        </View>
      </View>
    ))}
  </View>
);
