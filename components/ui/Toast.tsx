// ==============================================================================
// Resonira CRM: Toast Notification Provider & Component
// ==============================================================================

import React, { createContext, useContext, useState, useCallback } from 'react';
import { View, Text, Animated, StyleSheet, Pressable } from 'react-native';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react-native';

export type ToastType = 'success' | 'error' | 'info';

export interface ToastOptions {
  type?: ToastType;
  title: string;
  message?: string;
}

interface ToastMessage {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
}

export interface ToastContextType {
  showToast: (
    typeOrOptions: ToastType | ToastOptions,
    title?: string,
    message?: string
  ) => void;
}

const ToastContext = createContext<ToastContextType>({
  showToast: () => {},
});

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const showToast = useCallback(
    (
      typeOrOptions: ToastType | ToastOptions,
      titleArg?: string,
      messageArg?: string
    ) => {
      const id = Math.random().toString(36).substring(2, 9);
      let type: ToastType = 'info';
      let title = '';
      let message: string | undefined = undefined;

      if (typeof typeOrOptions === 'object') {
        type = typeOrOptions.type || 'info';
        title = typeOrOptions.title;
        message = typeOrOptions.message;
      } else {
        type = typeOrOptions;
        title = titleArg || '';
        message = messageArg;
      }

      setToasts((prev) => [...prev, { id, type, title, message }]);

      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4000);
    },
    []
  );

  const removeToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <View
        pointerEvents="box-none"
        style={{
          position: 'absolute',
          top: 20,
          right: 20,
          left: 20,
          alignItems: 'center',
          zIndex: 9999,
          gap: 8,
        }}
      >
        {toasts.map((toast) => {
          const isSuccess = toast.type === 'success';
          const isError = toast.type === 'error';

          return (
            <View
              key={toast.id}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: '#1e293b',
                borderColor: isSuccess ? '#10b981' : isError ? '#ef4444' : '#0ea5e9',
                borderLeftWidth: 4,
                borderWidth: 1,
                borderRadius: 8,
                paddingVertical: 12,
                paddingHorizontal: 16,
                maxWidth: 450,
                width: '100%',
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 4 },
                shadowOpacity: 0.3,
                shadowRadius: 10,
              }}
            >
              <View style={{ marginRight: 12 }}>
                {isSuccess ? (
                  <CheckCircle2 size={20} color="#10b981" />
                ) : isError ? (
                  <AlertCircle size={20} color="#ef4444" />
                ) : (
                  <Info size={20} color="#0ea5e9" />
                )}
              </View>

              <View style={{ flex: 1, marginRight: 8 }}>
                <Text
                  style={{
                    color: '#f8fafc',
                    fontWeight: '600',
                    fontSize: 14,
                  }}
                >
                  {toast.title}
                </Text>
                {toast.message ? (
                  <Text
                    style={{
                      color: '#94a3b8',
                      fontSize: 12,
                      marginTop: 2,
                    }}
                  >
                    {toast.message}
                  </Text>
                ) : null}
              </View>

              <Pressable onPress={() => removeToast(toast.id)}>
                <X size={16} color="#64748b" />
              </Pressable>
            </View>
          );
        })}
      </View>
    </ToastContext.Provider>
  );
};

export const useToast = () => useContext(ToastContext);
