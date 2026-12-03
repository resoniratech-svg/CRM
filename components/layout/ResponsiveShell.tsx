// ==============================================================================
// Resonira CRM: Responsive Shell (Desktop Sidebar vs Mobile Bottom Tabs)
// Client: Resonira Technologies (info@resonira.com | 9154289324)
// ==============================================================================

import React, { useState } from 'react';
import {
  View,
  Text,
  Pressable,
  useWindowDimensions,
  ScrollView,
  Platform,
  Image,
} from 'react-native';
import {
  LayoutDashboard,
  Users,
  CalendarClock,
  Sparkles,
  Smartphone,
  Settings,
  LogOut,
  PhoneCall,
  Search,
  Plus,
  ShieldAlert,
  UserCheck,
  Building2,
  FileSpreadsheet,
} from 'lucide-react-native';
import { useAuth } from '@/features/auth/AuthContext';
import { Badge } from '@/components/ui/Badge';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export type ActiveNavTab =
  | 'dashboard'
  | 'customers'
  | 'follow-ups'
  | 'plans'
  | 'dialer'
  | 'settings';

interface ResponsiveShellProps {
  activeTab: ActiveNavTab;
  onSelectTab: (tab: ActiveNavTab) => void;
  onOpenNewCustomer?: () => void;
  onOpenImport?: () => void;
  onFocusSearch?: () => void;
  activeDialerDeviceName?: string;
  isDialerOnline?: boolean;
  hasActiveDialer?: boolean;
  children: React.ReactNode;
}

export const ResponsiveShell: React.FC<ResponsiveShellProps> = ({
  activeTab,
  onSelectTab,
  onOpenNewCustomer,
  onOpenImport,
  onFocusSearch,
  activeDialerDeviceName = 'No Phone Paired',
  isDialerOnline = false,
  hasActiveDialer = false,
  children,
}) => {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isDesktop = width >= 1024;
  const { profile, role, isAdmin, signOut } = useAuth();

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'customers', label: 'Customers', icon: Users },
    { id: 'follow-ups', label: "Follow-ups Due", icon: CalendarClock },
    { id: 'plans', label: 'Business Plans', icon: Sparkles },
    { id: 'dialer', label: 'Dialer Device', icon: Smartphone },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  if (isDesktop) {
    return (
      <View style={{ flex: 1, flexDirection: 'row', backgroundColor: '#090d16' }}>
        {/* DESKTOP SIDEBAR */}
        <View
          style={{
            width: 260,
            backgroundColor: '#0f172a',
            borderRightWidth: 1,
            borderRightColor: '#1e293b',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            paddingVertical: 20,
            paddingHorizontal: 16,
          }}
        >
          {/* Brand Header */}
          <View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, marginBottom: 24 }}>
              <View
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 10,
                  backgroundColor: '#ffffff',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: 3,
                }}
              >
                <Image
                  source={require('@/assets/resonira-logo.png')}
                  style={{ width: 36, height: 36 }}
                  resizeMode="contain"
                />
              </View>
              <View>
                <Text style={{ fontSize: 18, fontWeight: '900', color: '#f8fafc', letterSpacing: -0.5 }}>
                  Resonira
                </Text>
                <Text style={{ fontSize: 10, fontWeight: '700', color: '#2dd4bf', textTransform: 'uppercase', letterSpacing: 1 }}>
                  CRM Suite
                </Text>
              </View>
            </View>

            {/* Active Dialer Status Banner */}
            <Pressable
              onPress={() => onSelectTab('dialer')}
              style={{
                backgroundColor: isDialerOnline
                  ? 'rgba(16, 185, 129, 0.12)'
                  : hasActiveDialer
                    ? 'rgba(239, 68, 68, 0.1)'
                    : 'rgba(245, 158, 11, 0.1)',
                borderColor: isDialerOnline
                  ? 'rgba(16, 185, 129, 0.35)'
                  : hasActiveDialer
                    ? 'rgba(239, 68, 68, 0.35)'
                    : 'rgba(245, 158, 11, 0.35)',
                borderWidth: 1,
                borderRadius: 8,
                padding: 10,
                marginBottom: 20,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                <View
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 4,
                    backgroundColor: isDialerOnline ? '#10b981' : hasActiveDialer ? '#ef4444' : '#f59e0b',
                  }}
                />
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: '700',
                    color: isDialerOnline ? '#34d399' : hasActiveDialer ? '#f87171' : '#fbbf24',
                    textTransform: 'uppercase',
                  }}
                >
                  {isDialerOnline ? 'Phone Online' : hasActiveDialer ? 'Phone Offline' : 'No Active Phone'}
                </Text>
              </View>
              <Text style={{ fontSize: 12, color: '#e2e8f0', fontWeight: '500' }} numberOfLines={1}>
                {activeDialerDeviceName}
              </Text>
            </Pressable>

            {/* Navigation Links */}
            <View style={{ gap: 4 }}>
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => onSelectTab(item.id as ActiveNavTab)}
                    style={({ pressed }) => [
                      {
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 12,
                        paddingVertical: 10,
                        paddingHorizontal: 12,
                        borderRadius: 8,
                        backgroundColor: isActive
                          ? 'rgba(13, 148, 136, 0.2)'
                          : pressed
                          ? '#1e293b'
                          : 'transparent',
                        borderLeftWidth: isActive ? 3 : 0,
                        borderLeftColor: '#0d9488',
                      },
                    ]}
                  >
                    <Icon size={18} color={isActive ? '#2dd4bf' : '#94a3b8'} />
                    <Text
                      style={{
                        fontSize: 14,
                        fontWeight: isActive ? '600' : '500',
                        color: isActive ? '#f8fafc' : '#94a3b8',
                      }}
                    >
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* User Profile Section */}
          <View style={{ borderTopWidth: 1, borderTopColor: '#1e293b', paddingTop: 16, gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 }}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: '#f8fafc' }} numberOfLines={1}>
                  {profile?.full_name || 'Tulasi Thakur'}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
                  <Badge label="Admin" variant="purple" size="sm" />
                  <Text style={{ fontSize: 11, color: '#64748b' }} numberOfLines={1}>
                    {profile?.email || 'tulasitakur05@gmail.com'}
                  </Text>
                </View>
              </View>
              <Pressable
                onPress={signOut}
                style={{ padding: 8, borderRadius: 6, backgroundColor: '#1e293b' }}
                accessibilityLabel="Sign out"
              >
                <LogOut size={16} color="#94a3b8" />
              </Pressable>
            </View>
          </View>
        </View>

        {/* DESKTOP MAIN CONTENT */}
        <View style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
          {/* Top Bar */}
          <View
            style={{
              height: 64,
              backgroundColor: '#0f172a',
              borderBottomWidth: 1,
              borderBottomColor: '#1e293b',
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: 24,
            }}
          >
            {/* Search Trigger with Keyboard Shortcut Hint */}
            <Pressable
              onPress={onFocusSearch}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                backgroundColor: '#1e293b',
                paddingVertical: 8,
                paddingHorizontal: 14,
                borderRadius: 8,
                width: 320,
                borderWidth: 1,
                borderColor: '#334155',
              }}
            >
              <Search size={16} color="#64748b" />
              <Text style={{ fontSize: 13, color: '#64748b', flex: 1 }}>
                Quick search customer or business...
              </Text>
              <View
                style={{
                  backgroundColor: '#334155',
                  paddingHorizontal: 6,
                  paddingVertical: 2,
                  borderRadius: 4,
                }}
              >
                <Text style={{ fontSize: 11, color: '#94a3b8', fontWeight: '700' }}>/</Text>
              </View>
            </Pressable>

            {/* Actions */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              {onOpenImport && (
                <Pressable
                  onPress={onOpenImport}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    backgroundColor: '#1e293b',
                    borderWidth: 1,
                    borderColor: '#334155',
                    paddingVertical: 8,
                    paddingHorizontal: 12,
                    borderRadius: 8,
                  }}
                >
                  <FileSpreadsheet size={15} color="#2dd4bf" />
                  <Text style={{ fontSize: 13, fontWeight: '600', color: '#2dd4bf' }}>
                    Import Excel
                  </Text>
                </Pressable>
              )}
              {onOpenNewCustomer && (
                <Pressable
                  onPress={onOpenNewCustomer}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    backgroundColor: '#0d9488',
                    paddingVertical: 8,
                    paddingHorizontal: 14,
                    borderRadius: 8,
                  }}
                >
                  <Plus size={16} color="#ffffff" />
                  <Text style={{ fontSize: 13, fontWeight: '600', color: '#ffffff' }}>
                    New Customer
                  </Text>
                  <View
                    style={{
                      backgroundColor: 'rgba(0,0,0,0.2)',
                      paddingHorizontal: 5,
                      paddingVertical: 1,
                      borderRadius: 4,
                      marginLeft: 4,
                    }}
                  >
                    <Text style={{ fontSize: 10, color: '#ffffff', fontWeight: '700' }}>N</Text>
                  </View>
                </Pressable>
              )}
            </View>
          </View>

          {/* Children Viewport */}
          <View style={{ flex: 1, backgroundColor: '#090d16' }}>{children}</View>
        </View>
      </View>
    );
  }

  // MOBILE SHELL (< 1024px)
  const topInset = Math.max(insets.top, Platform.OS === 'ios' ? 44 : 12);
  const bottomInset = Math.max(insets.bottom, Platform.OS === 'ios' ? 16 : 6);

  return (
    <View style={{ flex: 1, backgroundColor: '#090d16' }}>
      {/* Mobile Top Bar */}
      <View
        style={{
          paddingTop: topInset + 4,
          paddingBottom: 10,
          paddingHorizontal: 14,
          backgroundColor: '#0f172a',
          borderBottomWidth: 1,
          borderBottomColor: '#1e293b',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1, minWidth: 0 }}>
          <View
            style={{
              width: 32,
              height: 32,
              borderRadius: 8,
              backgroundColor: '#ffffff',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 2,
              flexShrink: 0,
            }}
          >
            <Image
              source={require('@/assets/resonira-logo.png')}
              style={{ width: 28, height: 28 }}
              resizeMode="contain"
            />
          </View>
          <Text style={{ fontSize: 16, fontWeight: '900', color: '#f8fafc' }} numberOfLines={1}>
            Resonira
          </Text>
          <Badge label={role} variant={isAdmin ? 'purple' : 'info'} size="sm" />
        </View>

        {/* Mobile Quick Actions + Dialer Status Pill */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 0 }}>
          {onOpenImport && (
            <Pressable
              onPress={onOpenImport}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                backgroundColor: '#1e293b',
                paddingVertical: 5,
                paddingHorizontal: 8,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: '#334155',
              }}
              accessibilityLabel="Import Excel"
            >
              <FileSpreadsheet size={13} color="#2dd4bf" />
              <Text style={{ fontSize: 11, fontWeight: '700', color: '#2dd4bf' }}>Import</Text>
            </Pressable>
          )}
          {onOpenNewCustomer && (
            <Pressable
              onPress={onOpenNewCustomer}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: '#0d9488',
                paddingVertical: 5,
                paddingHorizontal: 8,
                borderRadius: 8,
              }}
              accessibilityLabel="New Customer"
            >
              <Plus size={14} color="#ffffff" />
            </Pressable>
          )}
          <Pressable
            onPress={() => onSelectTab('dialer')}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 5,
              backgroundColor: '#1e293b',
              paddingVertical: 5,
              paddingHorizontal: 8,
              borderRadius: 999,
              borderWidth: 1,
              borderColor: '#334155',
              flexShrink: 0,
            }}
          >
            <View
              style={{
                width: 6,
                height: 6,
                borderRadius: 3,
                backgroundColor: isDialerOnline ? '#10b981' : hasActiveDialer ? '#ef4444' : '#f59e0b',
              }}
            />
            <Text
              style={{
                fontSize: 10,
                fontWeight: '700',
                color: isDialerOnline ? '#34d399' : hasActiveDialer ? '#f87171' : '#fbbf24',
              }}
            >
              {isDialerOnline ? 'Online' : hasActiveDialer ? 'Offline' : 'Pair'}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Main Content Area */}
      <View style={{ flex: 1, minHeight: 0 }}>{children}</View>

      {/* Mobile Bottom Tab Bar (all 6 CRM modules matching Desktop Sidebar) */}
      <View
        style={{
          minHeight: 56 + bottomInset,
          backgroundColor: '#0f172a',
          borderTopWidth: 1,
          borderTopColor: '#1e293b',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-around',
          paddingTop: 6,
          paddingBottom: bottomInset,
          paddingHorizontal: 2,
        }}
      >
        {[
          { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
          { id: 'customers', label: 'Leads', icon: Users },
          { id: 'follow-ups', label: 'Follow', icon: CalendarClock },
          { id: 'plans', label: 'Plans', icon: Sparkles },
          { id: 'dialer', label: 'Dialer', icon: Smartphone },
          { id: 'settings', label: 'Settings', icon: Settings },
        ].map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <Pressable
              key={item.id}
              onPress={() => onSelectTab(item.id as ActiveNavTab)}
              style={{
                alignItems: 'center',
                justifyContent: 'center',
                flex: 1,
                paddingVertical: 5,
              }}
            >
              <Icon size={18} color={isActive ? '#2dd4bf' : '#64748b'} />
              <Text
                style={{
                  fontSize: 10,
                  fontWeight: isActive ? '700' : '500',
                  color: isActive ? '#2dd4bf' : '#64748b',
                  marginTop: 2,
                }}
                numberOfLines={1}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
};
