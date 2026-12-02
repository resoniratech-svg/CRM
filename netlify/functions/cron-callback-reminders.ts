// ==============================================================================
// Netlify Scheduled Function: cron-callback-reminders
// Executes automatically every minute on published Netlify deploys (`* * * * *`)
// to send due 10-minute callback reminders & retry any deferred email_events.
// ==============================================================================

import type { Config } from '@netlify/functions';
import { handleCallbackReminderRequest } from '../../lib/server/emailDispatcher';

export default async function handler(req: Request): Promise<Response> {
  return handleCallbackReminderRequest(req, { allowScheduledInvocation: true });
}

export const config: Config = {
  schedule: '* * * * *',
};
