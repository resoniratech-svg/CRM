// ==============================================================================
// Resonira CRM: Single Dedicated Login Screen
// Client: Resonira Technologies (info@resonira.com | 9154289324)
// Account: tulasitakur05@gmail.com
// ==============================================================================

import React, { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Image,
} from 'react-native';
import { Lock, Mail, ArrowRight, ShieldCheck } from 'lucide-react-native';
import { useAuth } from '@/features/auth/AuthContext';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';

export default function LoginScreen({ onLoginSuccess }: { onLoginSuccess?: () => void }) {
  const { signIn } = useAuth();
  const { showToast } = useToast();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async () => {
    if (!email) {
      setError('Please enter your email address');
      return;
    }
    if (!password) {
      setError('Please enter your password');
      return;
    }
    setError(null);
    setLoading(true);
    const result = await signIn(email, password);
    setLoading(false);

    if (result.error) {
      setError(result.error);
      showToast({
        title: 'Login Failed',
        message: result.error,
        type: 'error',
      });
    } else {
      showToast({
        title: 'Welcome Back',
        message: 'Signed in successfully to Resonira CRM',
        type: 'success',
      });
      if (onLoginSuccess) onLoginSuccess();
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{ flex: 1, backgroundColor: '#090d16' }}
    >
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: 'center',
          alignItems: 'center',
          padding: 24,
        }}
      >
        <View
          style={{
            width: '100%',
            maxWidth: 420,
            backgroundColor: '#0f172a',
            borderRadius: 16,
            borderWidth: 1,
            borderColor: '#1e293b',
            padding: 32,
            shadowColor: '#000',
            shadowOffset: { width: 0, height: 10 },
            shadowOpacity: 0.4,
            shadowRadius: 20,
          }}
        >
          {/* Official Resonira CRM Logo & Header */}
          <View style={{ alignItems: 'center', marginBottom: 28 }}>
            <View
              style={{
                width: 104,
                height: 104,
                borderRadius: 22,
                backgroundColor: '#ffffff',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: 16,
                padding: 8,
                shadowColor: '#4f46e5',
                shadowOffset: { width: 0, height: 6 },
                shadowOpacity: 0.3,
                shadowRadius: 14,
              }}
            >
              <Image
                source={require('@/assets/resonira-logo.png')}
                style={{ width: 88, height: 88 }}
                resizeMode="contain"
              />
            </View>
            <Text
              style={{
                fontSize: 26,
                fontWeight: '900',
                color: '#f8fafc',
                letterSpacing: -0.5,
              }}
            >
              Resonira CRM
            </Text>
            <Text
              style={{
                fontSize: 13,
                fontWeight: '600',
                color: '#2dd4bf',
                marginTop: 4,
                textTransform: 'uppercase',
                letterSpacing: 1,
              }}
            >
              Resonira Technologies
            </Text>
            <Text
              style={{
                fontSize: 12,
                color: '#94a3b8',
                marginTop: 6,
                textAlign: 'center',
              }}
            >
              info@resonira.com · 9154289324
            </Text>
          </View>

          {/* Form */}
          <View style={{ gap: 18 }}>
            <Input
              label="Email Address"
              placeholder="agent@resonira.com"
              value={email}
              onChangeText={(t) => {
                setEmail(t);
                setError(null);
              }}
              autoCapitalize="none"
              keyboardType="email-address"
              leftIcon={<Mail size={16} color="#64748b" />}
            />

            <Input
              label="Password"
              placeholder="Enter your password"
              value={password}
              onChangeText={(t) => {
                setPassword(t);
                setError(null);
              }}
              secureTextEntry
              leftIcon={<Lock size={16} color="#64748b" />}
            />

            {error ? (
              <View
                style={{
                  backgroundColor: 'rgba(239, 68, 68, 0.1)',
                  borderColor: 'rgba(239, 68, 68, 0.2)',
                  borderWidth: 1,
                  borderRadius: 8,
                  padding: 10,
                }}
              >
                <Text style={{ color: '#ef4444', fontSize: 13, textAlign: 'center' }}>
                  {error}
                </Text>
              </View>
            ) : null}

            <Button
              title="Sign In to Resonira Workstation"
              onPress={handleLogin}
              loading={loading}
              icon={<ArrowRight size={16} color="#ffffff" />}
              style={{ marginTop: 6 }}
            />
          </View>

          {/* Secure Admin Indicator */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              marginTop: 24,
              paddingTop: 18,
              borderTopWidth: 1,
              borderTopColor: '#1e293b',
            }}
          >
            <ShieldCheck size={15} color="#10b981" />
            <Text style={{ fontSize: 12, color: '#64748b' }}>
              Authorized Portal · Admin Privileges Enabled
            </Text>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
