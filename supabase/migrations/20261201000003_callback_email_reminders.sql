-- ==============================================================================
-- Resonira CRM: Automatic Callback Email Reminders & Delivery Logs
-- Fixed Email Routing:
--   FROM: tulasitakur05@gmail.com
--   TO:   resoniratech@gmail.com
--   CC:   tulasitakur05@gmail.com
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.callback_reminders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
    call_id UUID REFERENCES public.calls(id) ON DELETE SET NULL,
    agent_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    callback_at TIMESTAMPTZ NOT NULL,
    reminder_at TIMESTAMPTZ NOT NULL,
    notes TEXT,
    previous_disposition TEXT,
    status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'completed', 'cancelled')),
    email_status TEXT NOT NULL DEFAULT 'pending' CHECK (email_status IN ('pending', 'processing', 'retry', 'sent', 'failed', 'cancelled')),
    sender_email TEXT NOT NULL DEFAULT 'tulasitakur05@gmail.com' CHECK (sender_email = 'tulasitakur05@gmail.com'),
    primary_recipient TEXT NOT NULL DEFAULT 'resoniratech@gmail.com' CHECK (primary_recipient = 'resoniratech@gmail.com'),
    cc_recipient TEXT NOT NULL DEFAULT 'tulasitakur05@gmail.com' CHECK (cc_recipient = 'tulasitakur05@gmail.com'),
    attempt_count INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 3,
    last_error TEXT,
    sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_callback_reminders_due
    ON public.callback_reminders (reminder_at ASC)
    WHERE status = 'scheduled' AND email_status IN ('pending', 'retry');

CREATE INDEX IF NOT EXISTS idx_callback_reminders_customer
    ON public.callback_reminders (customer_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.callback_email_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reminder_id UUID NOT NULL REFERENCES public.callback_reminders(id) ON DELETE CASCADE,
    customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
    sender_email TEXT NOT NULL DEFAULT 'tulasitakur05@gmail.com',
    primary_recipient TEXT NOT NULL DEFAULT 'resoniratech@gmail.com',
    cc_recipient TEXT NOT NULL DEFAULT 'tulasitakur05@gmail.com',
    customer_name TEXT NOT NULL,
    callback_at TIMESTAMPTZ NOT NULL,
    scheduled_email_at TIMESTAMPTZ NOT NULL,
    sent_at TIMESTAMPTZ,
    delivery_status TEXT NOT NULL CHECK (delivery_status IN ('sent', 'retry', 'failed', 'skipped')),
    gmail_message_id TEXT,
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_callback_email_logs_reminder
    ON public.callback_email_logs (reminder_id, created_at DESC);

-- Auto-cancel pending email reminders if reminder is cancelled/completed
CREATE OR REPLACE FUNCTION public.sync_callback_reminder_cancel()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.status IN ('cancelled', 'completed') AND NEW.email_status IN ('pending', 'retry') THEN
        NEW.email_status := 'cancelled';
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_callback_reminders_status_sync ON public.callback_reminders;
CREATE TRIGGER trg_callback_reminders_status_sync
    BEFORE UPDATE ON public.callback_reminders
    FOR EACH ROW EXECUTE FUNCTION public.sync_callback_reminder_cancel();

-- When a new call is logged for a customer, mark prior scheduled reminders completed
CREATE OR REPLACE FUNCTION public.complete_prior_reminders_on_call()
RETURNS TRIGGER AS $$
BEGIN
    UPDATE public.callback_reminders
    SET
        status = 'completed',
        email_status = CASE WHEN email_status IN ('pending', 'retry') THEN 'cancelled' ELSE email_status END,
        updated_at = now()
    WHERE customer_id = NEW.customer_id
      AND status = 'scheduled'
      AND (call_id IS NULL OR call_id != NEW.id)
      AND created_at < COALESCE(NEW.created_at, now());
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_complete_prior_reminders_on_call ON public.calls;
CREATE TRIGGER trg_complete_prior_reminders_on_call
    AFTER INSERT ON public.calls
    FOR EACH ROW EXECUTE FUNCTION public.complete_prior_reminders_on_call();

-- Atomic due-reminder claiming (FOR UPDATE SKIP LOCKED prevents duplicate sends)
CREATE OR REPLACE FUNCTION public.claim_due_callback_reminders(p_limit INTEGER DEFAULT 10)
RETURNS SETOF public.callback_reminders AS $$
BEGIN
    RETURN QUERY
    WITH due AS (
        SELECT id
        FROM public.callback_reminders
        WHERE status = 'scheduled'
          AND email_status IN ('pending', 'retry')
          AND reminder_at <= now()
          AND attempt_count < max_attempts
        ORDER BY reminder_at ASC
        FOR UPDATE SKIP LOCKED
        LIMIT COALESCE(p_limit, 10)
    )
    UPDATE public.callback_reminders cr
    SET
        email_status = 'processing',
        attempt_count = cr.attempt_count + 1,
        updated_at = now()
    FROM due
    WHERE cr.id = due.id
    RETURNING cr.*;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Row-Level Security
ALTER TABLE public.callback_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.callback_email_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "callback_reminders_select" ON public.callback_reminders;
DROP POLICY IF EXISTS "callback_reminders_insert" ON public.callback_reminders;
DROP POLICY IF EXISTS "callback_reminders_update" ON public.callback_reminders;

CREATE POLICY "callback_reminders_select"
    ON public.callback_reminders FOR SELECT
    TO authenticated
    USING (
        agent_id = auth.uid()
        OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin')
    );

CREATE POLICY "callback_reminders_insert"
    ON public.callback_reminders FOR INSERT
    TO authenticated
    WITH CHECK (
        agent_id = auth.uid()
        AND sender_email = 'tulasitakur05@gmail.com'
        AND primary_recipient = 'resoniratech@gmail.com'
        AND cc_recipient = 'tulasitakur05@gmail.com'
    );

CREATE POLICY "callback_reminders_update"
    ON public.callback_reminders FOR UPDATE
    TO authenticated
    USING (
        agent_id = auth.uid()
        OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin')
    )
    WITH CHECK (
        agent_id = auth.uid()
        OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin')
    );

DROP POLICY IF EXISTS "callback_email_logs_select" ON public.callback_email_logs;
CREATE POLICY "callback_email_logs_select"
    ON public.callback_email_logs FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.callback_reminders cr
            WHERE cr.id = callback_email_logs.reminder_id
              AND (
                  cr.agent_id = auth.uid()
                  OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin')
              )
        )
    );

-- Optional Supabase pg_cron + pg_net setup template (uncomment & replace YOUR_WEBHOOK_SECRET after enabling pg_cron + pg_net in Supabase Dashboard -> Database -> Extensions):
-- CREATE EXTENSION IF NOT EXISTS pg_cron;
-- CREATE EXTENSION IF NOT EXISTS pg_net;
-- SELECT cron.schedule(
--   'resonira-callback-email-reminders',
--   '* * * * *',
--   $$
--   SELECT net.http_post(
--     url := 'https://crm-9t61.netlify.app/.netlify/functions/send-callback-reminders',
--     headers := '{"Content-Type": "application/json", "x-webhook-secret": "YOUR_PUSH_WEBHOOK_SECRET"}'::jsonb,
--     body := '{"source": "supabase_pg_cron"}'::jsonb
--   );
--   $$
-- );
