-- ==============================================================================
-- Resonira CRM: Multi-Select Dispositions, Automatic Call Tracking,
-- Customer List Memberships, Atomic Save RPC & Email Events Queue
-- Fixed Email Routing:
--   FROM: resoniratech@gmail.com
--   TO:   tulasitakur05@gmail.com
--   CC:   resoniratech@gmail.com
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Upgrade call_requests & calls for real automatic call-state timing
-- ------------------------------------------------------------------------------
ALTER TABLE public.call_requests
    ADD COLUMN IF NOT EXISTS total_duration_seconds INTEGER,
    ADD COLUMN IF NOT EXISTS duration_source TEXT;

ALTER TABLE public.calls
    ADD COLUMN IF NOT EXISTS dispositions TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
    ADD COLUMN IF NOT EXISTS call_request_id UUID REFERENCES public.call_requests(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS initiated_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS connected_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS ended_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS connected_duration_seconds INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS total_duration_seconds INTEGER,
    ADD COLUMN IF NOT EXISTS tracking_source TEXT DEFAULT 'telephony_offhook';

UPDATE public.calls
SET
    dispositions = ARRAY[disposition],
    connected_duration_seconds = COALESCE(connected_duration_seconds, duration_seconds, 0),
    ended_at = COALESCE(ended_at, created_at)
WHERE cardinality(dispositions) = 0;

CREATE INDEX IF NOT EXISTS idx_calls_dispositions ON public.calls USING GIN (dispositions);
CREATE INDEX IF NOT EXISTS idx_calls_call_request_id ON public.calls(call_request_id);

ALTER TABLE public.customers
    ADD COLUMN IF NOT EXISTS last_dispositions TEXT[] NOT NULL DEFAULT '{}'::TEXT[];

-- ------------------------------------------------------------------------------
-- 2. Normalized Many-to-Many Customer Dispositions (List Memberships)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_dispositions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
    call_id UUID NOT NULL REFERENCES public.calls(id) ON DELETE CASCADE,
    disposition TEXT NOT NULL CHECK (disposition IN (
        'Connected',
        'Interested',
        'Converted',
        'Call Back Later',
        'Not Reachable',
        'Busy',
        'No Answer',
        'Not Interested',
        'Wrong Number'
    )),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (customer_id, call_id, disposition)
);

CREATE INDEX IF NOT EXISTS idx_customer_dispositions_customer
    ON public.customer_dispositions (customer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_customer_dispositions_disposition
    ON public.customer_dispositions (disposition, customer_id);

-- Backfill existing single-disposition calls into normalized memberships
INSERT INTO public.customer_dispositions (customer_id, call_id, disposition, created_at)
SELECT
    c.customer_id,
    c.id,
    d.disp,
    c.created_at
FROM public.calls c
CROSS JOIN LATERAL unnest(
    CASE
        WHEN cardinality(c.dispositions) > 0 THEN c.dispositions
        ELSE ARRAY[c.disposition]
    END
) AS d(disp)
ON CONFLICT (customer_id, call_id, disposition) DO NOTHING;

ALTER TABLE public.customer_dispositions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "customer_dispositions_select" ON public.customer_dispositions;
DROP POLICY IF EXISTS "customer_dispositions_insert" ON public.customer_dispositions;
DROP POLICY IF EXISTS "customer_dispositions_delete" ON public.customer_dispositions;

CREATE POLICY "customer_dispositions_select"
    ON public.customer_dispositions FOR SELECT
    TO authenticated
    USING (
        public.is_admin()
        OR EXISTS (
            SELECT 1 FROM public.customers cust
            WHERE cust.id = customer_dispositions.customer_id
              AND (cust.assigned_agent_id = auth.uid() OR cust.assigned_agent_id IS NULL)
        )
    );

CREATE POLICY "customer_dispositions_insert"
    ON public.customer_dispositions FOR INSERT
    TO authenticated
    WITH CHECK (
        public.is_admin()
        OR EXISTS (
            SELECT 1 FROM public.customers cust
            WHERE cust.id = customer_dispositions.customer_id
              AND (cust.assigned_agent_id = auth.uid() OR cust.assigned_agent_id IS NULL)
        )
    );

CREATE POLICY "customer_dispositions_delete"
    ON public.customer_dispositions FOR DELETE
    TO authenticated
    USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- 3. Unified Email Events Queue (Immediate Summary + 10-Min Callback Reminder)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.email_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_type TEXT NOT NULL CHECK (event_type IN ('call_summary', 'callback_reminder')),
    call_id UUID REFERENCES public.calls(id) ON DELETE CASCADE,
    reminder_id UUID REFERENCES public.callback_reminders(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
    agent_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    scheduled_for TIMESTAMPTZ NOT NULL DEFAULT now(),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'retry', 'sent', 'failed', 'cancelled')),
    sender_email TEXT NOT NULL DEFAULT 'resoniratech@gmail.com' CHECK (sender_email = 'resoniratech@gmail.com'),
    primary_recipient TEXT NOT NULL DEFAULT 'tulasitakur05@gmail.com' CHECK (primary_recipient = 'tulasitakur05@gmail.com'),
    cc_recipient TEXT NOT NULL DEFAULT 'resoniratech@gmail.com' CHECK (cc_recipient = 'resoniratech@gmail.com'),
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    attempt_count INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 3,
    last_error TEXT,
    gmail_message_id TEXT,
    sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Ensure pre-existing callback_reminders constraints & RLS use updated FROM/TO/CC
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'public.callback_reminders'::regclass
          AND contype = 'c'
          AND (
              pg_get_constraintdef(oid) ILIKE '%sender_email%'
              OR pg_get_constraintdef(oid) ILIKE '%primary_recipient%'
              OR pg_get_constraintdef(oid) ILIKE '%cc_recipient%'
          )
    LOOP
        EXECUTE format('ALTER TABLE public.callback_reminders DROP CONSTRAINT IF EXISTS %I', r.conname);
    END LOOP;

    ALTER TABLE public.callback_reminders
        ALTER COLUMN sender_email SET DEFAULT 'resoniratech@gmail.com',
        ALTER COLUMN primary_recipient SET DEFAULT 'tulasitakur05@gmail.com',
        ALTER COLUMN cc_recipient SET DEFAULT 'resoniratech@gmail.com';

    UPDATE public.callback_reminders
    SET
        sender_email = 'resoniratech@gmail.com',
        primary_recipient = 'tulasitakur05@gmail.com',
        cc_recipient = 'resoniratech@gmail.com'
    WHERE sender_email != 'resoniratech@gmail.com'
       OR primary_recipient != 'tulasitakur05@gmail.com'
       OR cc_recipient != 'resoniratech@gmail.com';

    ALTER TABLE public.callback_reminders
        ADD CONSTRAINT callback_reminders_sender_check CHECK (sender_email = 'resoniratech@gmail.com'),
        ADD CONSTRAINT callback_reminders_to_check CHECK (primary_recipient = 'tulasitakur05@gmail.com'),
        ADD CONSTRAINT callback_reminders_cc_check CHECK (cc_recipient = 'resoniratech@gmail.com');

    FOR r IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'public.email_events'::regclass
          AND contype = 'c'
          AND (
              pg_get_constraintdef(oid) ILIKE '%sender_email%'
              OR pg_get_constraintdef(oid) ILIKE '%primary_recipient%'
              OR pg_get_constraintdef(oid) ILIKE '%cc_recipient%'
          )
    LOOP
        EXECUTE format('ALTER TABLE public.email_events DROP CONSTRAINT IF EXISTS %I', r.conname);
    END LOOP;

    ALTER TABLE public.email_events
        ALTER COLUMN sender_email SET DEFAULT 'resoniratech@gmail.com',
        ALTER COLUMN primary_recipient SET DEFAULT 'tulasitakur05@gmail.com',
        ALTER COLUMN cc_recipient SET DEFAULT 'resoniratech@gmail.com';

    UPDATE public.email_events
    SET
        sender_email = 'resoniratech@gmail.com',
        primary_recipient = 'tulasitakur05@gmail.com',
        cc_recipient = 'resoniratech@gmail.com'
    WHERE sender_email != 'resoniratech@gmail.com'
       OR primary_recipient != 'tulasitakur05@gmail.com'
       OR cc_recipient != 'resoniratech@gmail.com';

    ALTER TABLE public.email_events
        ADD CONSTRAINT email_events_sender_check CHECK (sender_email = 'resoniratech@gmail.com'),
        ADD CONSTRAINT email_events_to_check CHECK (primary_recipient = 'tulasitakur05@gmail.com'),
        ADD CONSTRAINT email_events_cc_check CHECK (cc_recipient = 'resoniratech@gmail.com');
END $$;

DROP POLICY IF EXISTS "callback_reminders_insert" ON public.callback_reminders;
CREATE POLICY "callback_reminders_insert"
    ON public.callback_reminders FOR INSERT
    TO authenticated
    WITH CHECK (
        agent_id = auth.uid()
        AND sender_email = 'resoniratech@gmail.com'
        AND primary_recipient = 'tulasitakur05@gmail.com'
        AND cc_recipient = 'resoniratech@gmail.com'
    );

CREATE INDEX IF NOT EXISTS idx_email_events_due
    ON public.email_events (scheduled_for ASC)
    WHERE status IN ('pending', 'retry');

CREATE INDEX IF NOT EXISTS idx_email_events_customer
    ON public.email_events (customer_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_email_events_unique_call_summary
    ON public.email_events (call_id, event_type)
    WHERE event_type = 'call_summary' AND call_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_email_events_unique_callback_reminder
    ON public.email_events (reminder_id, event_type)
    WHERE event_type = 'callback_reminder' AND reminder_id IS NOT NULL;

ALTER TABLE public.email_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "email_events_select" ON public.email_events;
CREATE POLICY "email_events_select"
    ON public.email_events FOR SELECT
    TO authenticated
    USING (
        public.is_admin()
        OR agent_id = auth.uid()
    );

-- Backfill any still-pending legacy callback_reminders into email_events idempotently
INSERT INTO public.email_events (
    event_type,
    call_id,
    reminder_id,
    customer_id,
    agent_id,
    scheduled_for,
    status,
    sender_email,
    primary_recipient,
    cc_recipient,
    payload
)
SELECT
    'callback_reminder',
    cr.call_id,
    cr.id,
    cr.customer_id,
    cr.agent_id,
    cr.reminder_at,
    CASE WHEN cr.email_status IN ('pending', 'retry', 'sent', 'failed', 'cancelled') THEN cr.email_status ELSE 'pending' END,
    cr.sender_email,
    cr.primary_recipient,
    cr.cc_recipient,
    jsonb_build_object(
        'callback_at', cr.callback_at,
        'reminder_at', cr.reminder_at,
        'notes', COALESCE(cr.notes, ''),
        'previous_disposition', COALESCE(cr.previous_disposition, 'Call Back Later')
    )
FROM public.callback_reminders cr
WHERE cr.status = 'scheduled'
  AND cr.email_status IN ('pending', 'retry')
ON CONFLICT (reminder_id, event_type)
WHERE event_type = 'callback_reminder' AND reminder_id IS NOT NULL
DO NOTHING;

-- ------------------------------------------------------------------------------
-- 4. Keep callback_reminders cancellations & email_events in sync
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_callback_reminder_cancel()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.status IN ('cancelled', 'completed') AND NEW.email_status IN ('pending', 'retry') THEN
        NEW.email_status := 'cancelled';
    END IF;
    NEW.updated_at := now();

    IF NEW.status IN ('cancelled', 'completed') OR NEW.email_status = 'cancelled' THEN
        UPDATE public.email_events
        SET
            status = 'cancelled',
            updated_at = now()
        WHERE reminder_id = NEW.id
          AND event_type = 'callback_reminder'
          AND status IN ('pending', 'retry');
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_callback_reminders_status_sync ON public.callback_reminders;
CREATE TRIGGER trg_callback_reminders_status_sync
    BEFORE UPDATE ON public.callback_reminders
    FOR EACH ROW EXECUTE FUNCTION public.sync_callback_reminder_cancel();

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

-- ------------------------------------------------------------------------------
-- 5. Update on_call_logged() trigger so multi-dispositions & lifecycle coexist
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.compute_lifecycle_status_from_dispositions(
    p_current_status TEXT,
    p_dispositions TEXT[],
    p_has_callback BOOLEAN
) RETURNS TEXT AS $$
BEGIN
    IF 'Converted' = ANY(p_dispositions) THEN
        RETURN 'Converted';
    ELSIF 'Not Interested' = ANY(p_dispositions)
      AND NOT ('Interested' = ANY(p_dispositions))
      AND NOT ('Call Back Later' = ANY(p_dispositions))
      AND NOT p_has_callback THEN
        RETURN 'Lost';
    ELSIF 'Interested' = ANY(p_dispositions) THEN
        RETURN 'Interested';
    ELSIF 'Call Back Later' = ANY(p_dispositions) OR p_has_callback THEN
        RETURN 'Follow-up';
    ELSIF 'Connected' = ANY(p_dispositions) AND COALESCE(p_current_status, 'New') = 'New' THEN
        RETURN 'Contacted';
    ELSE
        RETURN COALESCE(p_current_status, 'New');
    END IF;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

CREATE OR REPLACE FUNCTION public.on_call_logged()
RETURNS TRIGGER AS $$
DECLARE
    v_agent_name TEXT;
    v_disps TEXT[];
    v_disp_summary TEXT;
    v_curr_status TEXT;
    v_next_status TEXT;
    v_d TEXT;
BEGIN
    v_disps := CASE
        WHEN cardinality(NEW.dispositions) > 0 THEN NEW.dispositions
        ELSE ARRAY[NEW.disposition]
    END;
    v_disp_summary := array_to_string(v_disps, ' + ');

    SELECT full_name INTO v_agent_name FROM public.profiles WHERE id = NEW.agent_id;

    INSERT INTO public.updates (customer_id, author_id, update_type, content, metadata)
    VALUES (
        NEW.customer_id,
        NEW.agent_id,
        'call',
        format('Call logged (%s · %ss connected). Notes: %s',
            v_disp_summary,
            COALESCE(NEW.connected_duration_seconds, NEW.duration_seconds, 0),
            COALESCE(NEW.notes, 'None')),
        jsonb_build_object(
            'call_id', NEW.id,
            'disposition', NEW.disposition,
            'dispositions', to_jsonb(v_disps),
            'duration_seconds', COALESCE(NEW.connected_duration_seconds, NEW.duration_seconds, 0),
            'total_duration_seconds', NEW.total_duration_seconds,
            'initiated_at', NEW.initiated_at,
            'connected_at', NEW.connected_at,
            'ended_at', NEW.ended_at,
            'tracking_source', NEW.tracking_source,
            'follow_up_at', NEW.follow_up_at,
            'agent_name', v_agent_name
        )
    );

    FOREACH v_d IN ARRAY v_disps LOOP
        INSERT INTO public.customer_dispositions (customer_id, call_id, disposition, created_at)
        VALUES (NEW.customer_id, NEW.id, v_d, COALESCE(NEW.created_at, now()))
        ON CONFLICT (customer_id, call_id, disposition) DO NOTHING;
    END LOOP;

    SELECT status INTO v_curr_status FROM public.customers WHERE id = NEW.customer_id;
    v_next_status := public.compute_lifecycle_status_from_dispositions(
        v_curr_status,
        v_disps,
        NEW.follow_up_at IS NOT NULL
    );

    UPDATE public.customers
    SET
        status = COALESCE(v_next_status, status),
        next_follow_up_at = COALESCE(NEW.follow_up_at, next_follow_up_at),
        last_disposition = v_disp_summary,
        last_dispositions = v_disps,
        last_called_at = COALESCE(NEW.ended_at, NEW.created_at, now()),
        updated_at = now()
    WHERE id = NEW.customer_id;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ------------------------------------------------------------------------------
-- 6. Atomic Transaction RPC: Save Call + Dispositions + Customer + Callback + Email Events
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.log_call_disposition_tx(
    p_customer_id UUID,
    p_dispositions TEXT[],
    p_notes TEXT DEFAULT NULL,
    p_callback_at TIMESTAMPTZ DEFAULT NULL,
    p_call_request_id UUID DEFAULT NULL,
    p_initiated_at TIMESTAMPTZ DEFAULT NULL,
    p_connected_at TIMESTAMPTZ DEFAULT NULL,
    p_ended_at TIMESTAMPTZ DEFAULT NULL,
    p_connected_duration_seconds INTEGER DEFAULT 0,
    p_total_duration_seconds INTEGER DEFAULT NULL,
    p_tracking_source TEXT DEFAULT 'telephony_offhook'
)
RETURNS JSONB AS $$
DECLARE
    v_agent_id UUID;
    v_allowed_disps CONSTANT TEXT[] := ARRAY[
        'Connected', 'Interested', 'Converted', 'Call Back Later',
        'Not Reachable', 'Busy', 'No Answer', 'Not Interested', 'Wrong Number'
    ];
    v_clean_disps TEXT[];
    v_primary_disp TEXT;
    v_disp_summary TEXT;
    v_customer RECORD;
    v_agent_name TEXT;
    v_call_id UUID;
    v_reminder_id UUID;
    v_summary_event_id UUID;
    v_reminder_event_id UUID;
    v_connected_secs INTEGER;
    v_ended TIMESTAMPTZ;
    v_initiated TIMESTAMPTZ;
    v_reminder_at TIMESTAMPTZ;
    v_notes TEXT;
    v_summary_payload JSONB;
BEGIN
    v_agent_id := auth.uid();
    IF v_agent_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required to log a call';
    END IF;

    -- Deduplicate while preserving order
    SELECT COALESCE(array_agg(d ORDER BY first_ord), ARRAY[]::TEXT[])
    INTO v_clean_disps
    FROM (
        SELECT d, MIN(ord) AS first_ord
        FROM unnest(COALESCE(p_dispositions, ARRAY[]::TEXT[])) WITH ORDINALITY AS t(d, ord)
        GROUP BY d
    ) sub;

    IF cardinality(v_clean_disps) = 0 THEN
        RAISE EXCEPTION 'Please select at least one call disposition';
    END IF;

    IF NOT (v_clean_disps <@ v_allowed_disps) THEN
        RAISE EXCEPTION 'Invalid disposition value supplied';
    END IF;

    IF 'Call Back Later' = ANY(v_clean_disps) THEN
        IF p_callback_at IS NULL THEN
            RAISE EXCEPTION 'Callback Date and Callback Time are required when Call Back Later is selected';
        END IF;
        IF p_callback_at <= now() THEN
            RAISE EXCEPTION 'Callback Date and Callback Time must be in the future';
        END IF;
    ELSIF p_callback_at IS NOT NULL AND p_callback_at <= now() THEN
        RAISE EXCEPTION 'Scheduled callback date and time must be in the future';
    END IF;

    SELECT id, name, contact_no, primary_phone, type_of_business, business_name, status, assigned_agent_id
    INTO v_customer
    FROM public.customers
    WHERE id = p_customer_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Customer not found';
    END IF;

    IF NOT (
        public.is_admin()
        OR v_customer.assigned_agent_id = v_agent_id
        OR v_customer.assigned_agent_id IS NULL
    ) THEN
        RAISE EXCEPTION 'Not authorized to log call for this customer';
    END IF;

    SELECT full_name INTO v_agent_name FROM public.profiles WHERE id = v_agent_id;

    v_primary_disp := v_clean_disps[1];
    v_disp_summary := array_to_string(v_clean_disps, ' + ');
    v_connected_secs := GREATEST(COALESCE(p_connected_duration_seconds, 0), 0);
    v_ended := COALESCE(p_ended_at, now());
    v_initiated := COALESCE(p_initiated_at, v_ended);
    v_notes := NULLIF(btrim(COALESCE(p_notes, '')), '');

    INSERT INTO public.calls (
        customer_id,
        agent_id,
        disposition,
        dispositions,
        notes,
        duration_seconds,
        connected_duration_seconds,
        total_duration_seconds,
        initiated_at,
        connected_at,
        ended_at,
        tracking_source,
        call_request_id,
        follow_up_at
    )
    VALUES (
        p_customer_id,
        v_agent_id,
        v_primary_disp,
        v_clean_disps,
        v_notes,
        v_connected_secs,
        v_connected_secs,
        p_total_duration_seconds,
        v_initiated,
        p_connected_at,
        v_ended,
        COALESCE(NULLIF(p_tracking_source, ''), 'telephony_offhook'),
        p_call_request_id,
        p_callback_at
    )
    RETURNING id INTO v_call_id;

    -- Schedule callback reminder (exactly 10 minutes before callback_at) when callback_at is set
    IF p_callback_at IS NOT NULL THEN
        v_reminder_at := p_callback_at - interval '10 minutes';

        INSERT INTO public.callback_reminders (
            customer_id,
            call_id,
            agent_id,
            callback_at,
            reminder_at,
            notes,
            previous_disposition,
            status,
            email_status,
            sender_email,
            primary_recipient,
            cc_recipient
        )
        VALUES (
            p_customer_id,
            v_call_id,
            v_agent_id,
            p_callback_at,
            v_reminder_at,
            v_notes,
            v_disp_summary,
            'scheduled',
            'pending',
            'resoniratech@gmail.com',
            'tulasitakur05@gmail.com',
            'resoniratech@gmail.com'
        )
        RETURNING id INTO v_reminder_id;

        INSERT INTO public.email_events (
            event_type,
            call_id,
            reminder_id,
            customer_id,
            agent_id,
            scheduled_for,
            status,
            sender_email,
            primary_recipient,
            cc_recipient,
            payload
        )
        VALUES (
            'callback_reminder',
            v_call_id,
            v_reminder_id,
            p_customer_id,
            v_agent_id,
            v_reminder_at,
            'pending',
            'resoniratech@gmail.com',
            'tulasitakur05@gmail.com',
            'resoniratech@gmail.com',
            jsonb_build_object(
                'customer_name', COALESCE(v_customer.name, 'Customer'),
                'phone_number', COALESCE(NULLIF(v_customer.contact_no, ''), v_customer.primary_phone, ''),
                'business_name', COALESCE(v_customer.type_of_business, v_customer.business_name, ''),
                'assigned_agent', COALESCE(v_agent_name, 'Team Agent'),
                'callback_at', p_callback_at,
                'reminder_at', v_reminder_at,
                'previous_disposition', v_disp_summary,
                'notes', COALESCE(v_notes, '')
            )
        )
        RETURNING id INTO v_reminder_event_id;
    END IF;

    -- Create separate Immediate Call Summary Email Event
    v_summary_payload := jsonb_build_object(
        'customer_name', COALESCE(v_customer.name, 'Customer'),
        'phone_number', COALESCE(NULLIF(v_customer.contact_no, ''), v_customer.primary_phone, ''),
        'business_name', COALESCE(v_customer.type_of_business, v_customer.business_name, ''),
        'assigned_agent', COALESCE(v_agent_name, 'Team Agent'),
        'dispositions', to_jsonb(v_clean_disps),
        'initiated_at', v_initiated,
        'connected_at', p_connected_at,
        'ended_at', v_ended,
        'connected_duration_seconds', v_connected_secs,
        'total_duration_seconds', p_total_duration_seconds,
        'tracking_source', COALESCE(NULLIF(p_tracking_source, ''), 'telephony_offhook'),
        'notes', COALESCE(v_notes, ''),
        'callback_at', p_callback_at
    );

    INSERT INTO public.email_events (
        event_type,
        call_id,
        reminder_id,
        customer_id,
        agent_id,
        scheduled_for,
        status,
        sender_email,
        primary_recipient,
        cc_recipient,
        payload
    )
    VALUES (
        'call_summary',
        v_call_id,
        v_reminder_id,
        p_customer_id,
        v_agent_id,
        now(),
        'pending',
        'resoniratech@gmail.com',
        'tulasitakur05@gmail.com',
        'resoniratech@gmail.com',
        v_summary_payload
    )
    RETURNING id INTO v_summary_event_id;

    RETURN jsonb_build_object(
        'ok', true,
        'call_id', v_call_id,
        'dispositions', to_jsonb(v_clean_disps),
        'callback_reminder_id', v_reminder_id,
        'reminder_at', v_reminder_at,
        'summary_email_event_id', v_summary_event_id,
        'reminder_email_event_id', v_reminder_event_id
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- ------------------------------------------------------------------------------
-- 7. Atomic Callback Reschedule / Cancel RPC (Phase 6 & Tests 11-12)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.manage_callback_reminder_tx(
    p_reminder_id UUID,
    p_action TEXT,
    p_new_callback_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
    v_uid UUID;
    v_old RECORD;
    v_cust RECORD;
    v_agent_name TEXT;
    v_new_reminder_id UUID;
    v_new_event_id UUID;
    v_new_reminder_at TIMESTAMPTZ;
BEGIN
    v_uid := auth.uid();
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    SELECT * INTO v_old
    FROM public.callback_reminders
    WHERE id = p_reminder_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Callback reminder not found';
    END IF;

    IF NOT (public.is_admin() OR v_old.agent_id = v_uid) THEN
        RAISE EXCEPTION 'Not authorized to modify this callback reminder';
    END IF;

    IF p_action = 'cancel' OR p_action = 'complete' THEN
        UPDATE public.callback_reminders
        SET
            status = CASE WHEN p_action = 'cancel' THEN 'cancelled' ELSE 'completed' END,
            email_status = CASE WHEN email_status IN ('pending', 'retry') THEN 'cancelled' ELSE email_status END,
            updated_at = now()
        WHERE id = p_reminder_id;

        IF p_action = 'cancel' THEN
            UPDATE public.customers
            SET next_follow_up_at = NULL, updated_at = now()
            WHERE id = v_old.customer_id
              AND next_follow_up_at = v_old.callback_at;
        END IF;

        RETURN jsonb_build_object('ok', true, 'action', p_action, 'reminder_id', p_reminder_id);
    ELSIF p_action = 'reschedule' THEN
        IF p_new_callback_at IS NULL OR p_new_callback_at <= now() THEN
            RAISE EXCEPTION 'New callback date and time must be in the future';
        END IF;

        -- Cancel original reminder & its pending email_events
        UPDATE public.callback_reminders
        SET
            status = 'cancelled',
            email_status = CASE WHEN email_status IN ('pending', 'retry') THEN 'cancelled' ELSE email_status END,
            updated_at = now()
        WHERE id = p_reminder_id;

        v_new_reminder_at := p_new_callback_at - interval '10 minutes';

        SELECT name, contact_no, primary_phone, type_of_business, business_name
        INTO v_cust
        FROM public.customers
        WHERE id = v_old.customer_id;

        SELECT full_name INTO v_agent_name FROM public.profiles WHERE id = v_old.agent_id;

        INSERT INTO public.callback_reminders (
            customer_id,
            call_id,
            agent_id,
            callback_at,
            reminder_at,
            notes,
            previous_disposition,
            status,
            email_status,
            sender_email,
            primary_recipient,
            cc_recipient
        )
        VALUES (
            v_old.customer_id,
            v_old.call_id,
            v_old.agent_id,
            p_new_callback_at,
            v_new_reminder_at,
            v_old.notes,
            v_old.previous_disposition,
            'scheduled',
            'pending',
            'resoniratech@gmail.com',
            'tulasitakur05@gmail.com',
            'resoniratech@gmail.com'
        )
        RETURNING id INTO v_new_reminder_id;

        INSERT INTO public.email_events (
            event_type,
            call_id,
            reminder_id,
            customer_id,
            agent_id,
            scheduled_for,
            status,
            sender_email,
            primary_recipient,
            cc_recipient,
            payload
        )
        VALUES (
            'callback_reminder',
            v_old.call_id,
            v_new_reminder_id,
            v_old.customer_id,
            v_old.agent_id,
            v_new_reminder_at,
            'pending',
            'resoniratech@gmail.com',
            'tulasitakur05@gmail.com',
            'resoniratech@gmail.com',
            jsonb_build_object(
                'customer_name', COALESCE(v_cust.name, 'Customer'),
                'phone_number', COALESCE(NULLIF(v_cust.contact_no, ''), v_cust.primary_phone, ''),
                'business_name', COALESCE(v_cust.type_of_business, v_cust.business_name, ''),
                'assigned_agent', COALESCE(v_agent_name, 'Team Agent'),
                'callback_at', p_new_callback_at,
                'reminder_at', v_new_reminder_at,
                'previous_disposition', COALESCE(v_old.previous_disposition, 'Call Back Later'),
                'notes', COALESCE(v_old.notes, '')
            )
        )
        RETURNING id INTO v_new_event_id;

        UPDATE public.customers
        SET next_follow_up_at = p_new_callback_at, updated_at = now()
        WHERE id = v_old.customer_id;

        RETURN jsonb_build_object(
            'ok', true,
            'action', 'reschedule',
            'cancelled_reminder_id', p_reminder_id,
            'new_reminder_id', v_new_reminder_id,
            'new_email_event_id', v_new_event_id,
            'new_callback_at', p_new_callback_at,
            'new_reminder_at', v_new_reminder_at
        );
    ELSE
        RAISE EXCEPTION 'Unsupported action: %', p_action;
    END IF;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- ------------------------------------------------------------------------------
-- 8. Atomic Due Email Event Claiming (FOR UPDATE SKIP LOCKED)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.claim_due_email_events(
    p_limit INTEGER DEFAULT 10,
    p_event_id UUID DEFAULT NULL
)
RETURNS SETOF public.email_events AS $$
BEGIN
    RETURN QUERY
    WITH due AS (
        SELECT ee.id
        FROM public.email_events ee
        LEFT JOIN public.callback_reminders cr ON cr.id = ee.reminder_id
        WHERE ee.status IN ('pending', 'retry')
          AND ee.scheduled_for <= now() + interval '5 seconds'
          AND ee.attempt_count < ee.max_attempts
          AND (p_event_id IS NULL OR ee.id = p_event_id)
          AND (
              ee.event_type = 'call_summary'
              OR (cr.id IS NOT NULL AND cr.status = 'scheduled')
          )
        ORDER BY ee.scheduled_for ASC
        FOR UPDATE OF ee SKIP LOCKED
        LIMIT COALESCE(p_limit, 10)
    )
    UPDATE public.email_events target
    SET
        status = 'processing',
        attempt_count = target.attempt_count + 1,
        updated_at = now()
    FROM due
    WHERE target.id = due.id
    RETURNING target.*;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;
