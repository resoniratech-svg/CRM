// ==============================================================================
// Netlify HTTP Function: send-callback-reminders
// Invoked directly over HTTP:
//   - Immediately after DispositionModal saves (authenticated with user JWT)
//   - Or every minute by Supabase pg_cron + pg_net (with x-webhook-secret)
// Note: Scheduled Netlify cron lives separately in cron-callback-reminders.ts
// because Netlify blocks HTTP invocation on functions with `config.schedule`.
// ==============================================================================

import {
  FIXED_SENDER_EMAIL,
  FIXED_PRIMARY_TO,
  FIXED_CC_EMAIL,
  buildCallSummaryMime,
  buildCallbackReminderMime,
  handleCallbackReminderRequest,
} from '../../lib/server/emailDispatcher';

export {
  FIXED_SENDER_EMAIL,
  FIXED_PRIMARY_TO,
  FIXED_CC_EMAIL,
  buildCallSummaryMime,
  buildCallbackReminderMime,
};

export default async function handler(req: Request): Promise<Response> {
  return handleCallbackReminderRequest(req, { allowScheduledInvocation: false });
}
