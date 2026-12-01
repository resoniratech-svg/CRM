// ==============================================================================
// Resonira CRM: Native Android Background Push Task (expo-task-manager)
// Wakes on high-priority data-only FCM/Expo push when the app is backgrounded/killed
// and places the call via DirectCall.dialImmediate (or posts full-screen notification).
// ==============================================================================

import { Platform } from 'react-native';
import { supabase } from '@/lib/supabase/client';
import { getPersistedItem } from '@/lib/storage';
import {
  attemptNativeAutoDial,
  canDialWithinRateLimit,
  hasNativeDirectCall,
  isValidCallablePhone,
  loadAutoDialEnabled,
  loadSelectedSimSlot,
  appendDialLog,
} from './nativeDialer';
import { showNativeFallbackCallNotification } from './alerts';
import { debugCallingLog, debugCallingWarn } from './telephony';

export const RESONIRA_CALL_PUSH_TASK = 'RESONIRA_CALL_PUSH_TASK';

let taskDefined = false;

export function initNativeBackgroundPushTask() {
  if (Platform.OS !== 'android' || taskDefined) return;

  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const TaskManager = require('expo-task-manager');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const Notifications = require('expo-notifications');

    if (!TaskManager.isTaskDefined(RESONIRA_CALL_PUSH_TASK)) {
      TaskManager.defineTask(RESONIRA_CALL_PUSH_TASK, async ({ data, error }: any) => {
        if (error) {
          debugCallingWarn('bgPushTask', 'Task error:', error);
          return;
        }
        try {
          const notifData = data?.notification?.data || data?.data || data || {};
          const callRequestId = notifData?.callRequestId || notifData?.call_request_id;
          if (!callRequestId) return;

          debugCallingLog('bgPushTask', `Woke on data push callRequestId=${callRequestId}`);

          const { data: sessionData } = await supabase.auth.getSession();
          const loggedInUserId = sessionData?.session?.user?.id;
          if (!loggedInUserId) return;

          const { data: row } = await supabase
            .from('call_requests')
            .select('*')
            .eq('id', callRequestId)
            .maybeSingle();

          if (!row || row.status !== 'pending' || row.agent_id !== loggedInUserId) return;

          const storedDeviceId = await getPersistedItem('resonira_paired_device_id');
          if (row.device_id && storedDeviceId && row.device_id !== storedDeviceId) return;

          const expMs = row.expires_at
            ? new Date(row.expires_at).getTime()
            : new Date(row.triggered_at).getTime() + 60000;
          if (Date.now() > expMs) {
            await supabase.from('call_requests').update({ status: 'expired' }).eq('id', row.id);
            return;
          }

          if (!isValidCallablePhone(row.phone_number)) {
            await supabase
              .from('call_requests')
              .update({ status: 'cancelled', failure_reason: 'Invalid phone number' })
              .eq('id', row.id);
            return;
          }

          const autoDial = await loadAutoDialEnabled();
          const simSlot = await loadSelectedSimSlot();

          if (autoDial && hasNativeDirectCall() && canDialWithinRateLimit()) {
            const res = await attemptNativeAutoDial(row.phone_number, simSlot);
            if (res.ok) {
              const nowIso = new Date().toISOString();
              await supabase
                .from('call_requests')
                .update({
                  status: 'dialing',
                  accepted_at: nowIso,
                  dial_started_at: nowIso,
                })
                .eq('id', row.id);

              await appendDialLog({
                id: row.id,
                phoneNumber: row.phone_number,
                customerName: notifData?.customerName || 'Lead',
                outcome: 'auto_dialed',
                simSlot,
                timestamp: nowIso,
              });
              return;
            }

            if (res.needsPermission) {
              await supabase
                .from('call_requests')
                .update({ failure_reason: 'Phone needs Call permission' })
                .eq('id', row.id);
            }
          }

          // Fallback: high-priority notification with Call action
          await showNativeFallbackCallNotification({
            callRequestId: row.id,
            customerName: notifData?.customerName || 'Customer',
            phoneNumber: row.phone_number,
          });
        } catch (err) {
          debugCallingWarn('bgPushTask', 'Unhandled error:', err);
        }
      });
    }

    taskDefined = true;
    Notifications.registerTaskAsync(RESONIRA_CALL_PUSH_TASK).catch((err: any) => {
      debugCallingWarn('bgPushTask', 'registerTaskAsync notice:', err);
    });
  } catch (err) {
    debugCallingWarn('bgPushTask', 'Skipped native background push setup:', err);
  }
}
