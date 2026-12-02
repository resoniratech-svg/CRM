-- ==============================================================================
-- Migration: Skip immediate call_summary email when Call Back Later is scheduled
-- Only the 10-minute pre-callback reminder email should fire (e.g. callback 11:00 AM -> send 10:50 AM).
-- Immediate call_summary emails continue for all non-callback calls.
-- ==============================================================================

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
    ELSE
        -- Only send immediate call_summary email when NO callback is scheduled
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
            'callback_at', NULL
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
            NULL,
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
    END IF;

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
