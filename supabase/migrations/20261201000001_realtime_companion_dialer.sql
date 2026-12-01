-- ==============================================================================
-- Resonira CRM: Native Android Auto-Dialer, Web Companion & Interested Status
-- Consolidated idempotent migration
-- ==============================================================================

-- 1. Enable Supabase Realtime on call_requests, devices, and calls
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['call_requests', 'devices', 'calls'] LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime'
              AND schemaname = 'public'
              AND tablename = tbl
        ) THEN
            EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
        END IF;
    END LOOP;
END $$;

-- 2. Set REPLICA IDENTITY FULL on call_requests so filtered UPDATEs deliver full payloads
ALTER TABLE public.call_requests REPLICA IDENTITY FULL;

-- 3. Update call_requests schema for full native call lifecycle + failure tracking
ALTER TABLE public.call_requests
    ALTER COLUMN customer_id DROP NOT NULL;

ALTER TABLE public.call_requests
    ADD COLUMN IF NOT EXISTS device_id UUID REFERENCES public.devices(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ DEFAULT (now() + interval '60 seconds'),
    ADD COLUMN IF NOT EXISTS ringing_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS connected_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS ended_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS duration_seconds INTEGER,
    ADD COLUMN IF NOT EXISTS failure_reason TEXT,
    ADD COLUMN IF NOT EXISTS is_test BOOLEAN NOT NULL DEFAULT false;

DO $$
DECLARE
    c_name TEXT;
BEGIN
    SELECT conname INTO c_name
    FROM pg_constraint
    WHERE conrelid = 'public.call_requests'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%';

    IF c_name IS NOT NULL THEN
        EXECUTE format('ALTER TABLE public.call_requests DROP CONSTRAINT %I', c_name);
    END IF;

    -- Normalize legacy statuses before applying strict constraint
    UPDATE public.call_requests SET status = 'ended' WHERE status = 'completed';
    UPDATE public.call_requests
    SET status = 'expired'
    WHERE status NOT IN ('pending', 'dialing', 'connected', 'ended', 'failed', 'missed', 'expired', 'cancelled');

    ALTER TABLE public.call_requests
        ADD CONSTRAINT call_requests_status_check
        CHECK (status IN (
            'pending',
            'dialing',
            'connected',
            'ended',
            'failed',
            'missed',
            'expired',
            'cancelled'
        ));
END $$;

CREATE INDEX IF NOT EXISTS idx_call_requests_device_id ON public.call_requests(device_id);
CREATE INDEX IF NOT EXISTS idx_call_requests_agent_status ON public.call_requests(agent_id, status, triggered_at DESC);

-- 4. Devices pairing tokens (5-minute expiry), push_subscription, SIM preference & exclusive active-device trigger
ALTER TABLE public.devices
    ADD COLUMN IF NOT EXISTS pairing_token TEXT DEFAULT replace(gen_random_uuid()::text, '-', ''),
    ADD COLUMN IF NOT EXISTS pairing_token_expires_at TIMESTAMPTZ DEFAULT (now() + interval '5 minutes'),
    ADD COLUMN IF NOT EXISTS push_subscription JSONB,
    ADD COLUMN IF NOT EXISTS selected_sim_slot INTEGER,
    ADD COLUMN IF NOT EXISTS selected_sim_label TEXT;

CREATE INDEX IF NOT EXISTS idx_devices_pairing_token ON public.devices(pairing_token);

CREATE OR REPLACE FUNCTION public.deactivate_prior_devices()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.is_active = true THEN
        UPDATE public.devices
        SET is_active = false
        WHERE agent_id = NEW.agent_id AND id != NEW.id AND is_active = true;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_deactivate_prior_devices ON public.devices;
CREATE TRIGGER trg_deactivate_prior_devices
    BEFORE INSERT OR UPDATE OF is_active ON public.devices
    FOR EACH ROW
    WHEN (NEW.is_active = true)
    EXECUTE FUNCTION public.deactivate_prior_devices();

-- 5. Customers: Interested status constraint, follow-up & disposition tracking columns
ALTER TABLE public.customers
    ADD COLUMN IF NOT EXISTS next_follow_up_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS last_disposition TEXT,
    ADD COLUMN IF NOT EXISTS last_called_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_customers_next_follow_up_at ON public.customers(next_follow_up_at);
CREATE INDEX IF NOT EXISTS idx_customers_last_disposition ON public.customers(last_disposition);

DO $$
DECLARE
    c_name TEXT;
BEGIN
    SELECT conname INTO c_name
    FROM pg_constraint
    WHERE conrelid = 'public.customers'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%';

    IF c_name IS NOT NULL THEN
        EXECUTE format('ALTER TABLE public.customers DROP CONSTRAINT %I', c_name);
    END IF;

    UPDATE public.customers
    SET status = 'New'
    WHERE status IS NULL OR status NOT IN ('New', 'Contacted', 'Interested', 'Follow-up', 'Converted', 'Lost');

    ALTER TABLE public.customers
        ADD CONSTRAINT customers_status_check
        CHECK (status IN ('New', 'Contacted', 'Interested', 'Follow-up', 'Converted', 'Lost'));
END $$;

CREATE OR REPLACE FUNCTION public.on_call_logged()
RETURNS TRIGGER AS $$
DECLARE
    v_agent_name TEXT;
    v_next_status TEXT;
BEGIN
    SELECT full_name INTO v_agent_name FROM public.profiles WHERE id = NEW.agent_id;

    INSERT INTO public.updates (customer_id, author_id, update_type, content, metadata)
    VALUES (
        NEW.customer_id,
        NEW.agent_id,
        'call',
        format('Call logged with disposition: %s (%s seconds). Notes: %s',
            NEW.disposition,
            NEW.duration_seconds,
            COALESCE(NEW.notes, 'None')),
        jsonb_build_object(
            'call_id', NEW.id,
            'disposition', NEW.disposition,
            'duration_seconds', NEW.duration_seconds,
            'follow_up_at', NEW.follow_up_at,
            'agent_name', v_agent_name
        )
    );

    IF NEW.disposition = 'Interested' THEN
        v_next_status := 'Interested';
    ELSIF NEW.disposition = 'Converted' THEN
        v_next_status := 'Converted';
    ELSIF NEW.disposition = 'Not Interested' THEN
        v_next_status := 'Lost';
    ELSIF NEW.disposition = 'Call Back Later' OR NEW.follow_up_at IS NOT NULL THEN
        v_next_status := 'Follow-up';
    END IF;

    UPDATE public.customers
    SET
        status = COALESCE(v_next_status, status),
        next_follow_up_at = COALESCE(NEW.follow_up_at, next_follow_up_at),
        last_disposition = NEW.disposition,
        last_called_at = COALESCE(NEW.created_at, now()),
        updated_at = now()
    WHERE id = NEW.customer_id;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

WITH latest_calls AS (
    SELECT DISTINCT ON (customer_id)
        customer_id,
        disposition,
        follow_up_at,
        created_at
    FROM public.calls
    ORDER BY customer_id, created_at DESC
)
UPDATE public.customers c
SET
    status = CASE WHEN lc.disposition = 'Interested' THEN 'Interested' ELSE c.status END,
    last_disposition = COALESCE(c.last_disposition, lc.disposition),
    last_called_at = COALESCE(c.last_called_at, lc.created_at),
    next_follow_up_at = COALESCE(c.next_follow_up_at, lc.follow_up_at),
    updated_at = now()
FROM latest_calls lc
WHERE c.id = lc.customer_id;

-- 6. Repair manually seeded auth.users rows so Supabase GoTrue login returns a real JWT
UPDATE auth.users
SET
    confirmation_token = COALESCE(confirmation_token, ''),
    recovery_token = COALESCE(recovery_token, ''),
    email_change = COALESCE(email_change, ''),
    email_change_token_new = COALESCE(email_change_token_new, ''),
    email_change_token_current = COALESCE(email_change_token_current, ''),
    phone_change = COALESCE(phone_change, ''),
    phone_change_token = COALESCE(phone_change_token, ''),
    reauthentication_token = COALESCE(reauthentication_token, ''),
    is_sso_user = COALESCE(is_sso_user, false),
    is_anonymous = COALESCE(is_anonymous, false)
WHERE email IN ('tulasitakur05@gmail.com', 'admin@resonira.com', 'priya@resonira.com', 'rahul@resonira.com');

INSERT INTO auth.identities (
    id,
    user_id,
    identity_data,
    provider,
    provider_id,
    last_sign_in_at,
    created_at,
    updated_at
)
SELECT
    u.id,
    u.id,
    jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true, 'phone_verified', false),
    'email',
    u.id::text,
    now(),
    now(),
    now()
FROM auth.users u
WHERE u.email IN ('tulasitakur05@gmail.com', 'admin@resonira.com', 'priya@resonira.com', 'rahul@resonira.com')
  AND NOT EXISTS (
      SELECT 1 FROM auth.identities i WHERE i.user_id = u.id AND i.provider = 'email'
  );

-- 7. Strict RLS Policies for call_requests, devices, calls, and customers
ALTER TABLE public.call_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "call_requests_all" ON public.call_requests;
DROP POLICY IF EXISTS "call_requests_select" ON public.call_requests;
DROP POLICY IF EXISTS "call_requests_insert" ON public.call_requests;
DROP POLICY IF EXISTS "call_requests_update" ON public.call_requests;
DROP POLICY IF EXISTS "call_requests_delete" ON public.call_requests;

CREATE POLICY "call_requests_select"
    ON public.call_requests FOR SELECT
    TO authenticated
    USING (agent_id = auth.uid());

CREATE POLICY "call_requests_insert"
    ON public.call_requests FOR INSERT
    TO authenticated
    WITH CHECK (agent_id = auth.uid());

CREATE POLICY "call_requests_update"
    ON public.call_requests FOR UPDATE
    TO authenticated
    USING (agent_id = auth.uid())
    WITH CHECK (agent_id = auth.uid());

CREATE POLICY "call_requests_delete"
    ON public.call_requests FOR DELETE
    TO authenticated
    USING (agent_id = auth.uid());

ALTER TABLE public.devices ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "devices_all" ON public.devices;
DROP POLICY IF EXISTS "devices_select" ON public.devices;
DROP POLICY IF EXISTS "devices_insert" ON public.devices;
DROP POLICY IF EXISTS "devices_update" ON public.devices;
DROP POLICY IF EXISTS "devices_delete" ON public.devices;

CREATE POLICY "devices_select"
    ON public.devices FOR SELECT
    TO authenticated
    USING (agent_id = auth.uid());

CREATE POLICY "devices_insert"
    ON public.devices FOR INSERT
    TO authenticated
    WITH CHECK (agent_id = auth.uid());

CREATE POLICY "devices_update"
    ON public.devices FOR UPDATE
    TO authenticated
    USING (agent_id = auth.uid())
    WITH CHECK (agent_id = auth.uid());

CREATE POLICY "devices_delete"
    ON public.devices FOR DELETE
    TO authenticated
    USING (agent_id = auth.uid());

ALTER TABLE public.calls ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "calls_all" ON public.calls;
DROP POLICY IF EXISTS "calls_select" ON public.calls;
DROP POLICY IF EXISTS "calls_insert" ON public.calls;
DROP POLICY IF EXISTS "calls_update" ON public.calls;
DROP POLICY IF EXISTS "calls_delete" ON public.calls;

CREATE POLICY "calls_select"
    ON public.calls FOR SELECT
    TO authenticated
    USING (agent_id = auth.uid());

CREATE POLICY "calls_insert"
    ON public.calls FOR INSERT
    TO authenticated
    WITH CHECK (agent_id = auth.uid());

CREATE POLICY "calls_update"
    ON public.calls FOR UPDATE
    TO authenticated
    USING (agent_id = auth.uid())
    WITH CHECK (agent_id = auth.uid());

CREATE POLICY "calls_delete"
    ON public.calls FOR DELETE
    TO authenticated
    USING (agent_id = auth.uid());

ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "customers_all" ON public.customers;
DROP POLICY IF EXISTS "customers_select" ON public.customers;
DROP POLICY IF EXISTS "customers_insert" ON public.customers;
DROP POLICY IF EXISTS "customers_update" ON public.customers;
DROP POLICY IF EXISTS "customers_delete" ON public.customers;

CREATE POLICY "customers_select"
    ON public.customers FOR SELECT
    TO authenticated
    USING (public.is_admin() OR assigned_agent_id = auth.uid() OR assigned_agent_id IS NULL);

CREATE POLICY "customers_insert"
    ON public.customers FOR INSERT
    TO authenticated
    WITH CHECK (public.is_admin() OR assigned_agent_id = auth.uid() OR assigned_agent_id IS NULL);

CREATE POLICY "customers_update"
    ON public.customers FOR UPDATE
    TO authenticated
    USING (public.is_admin() OR assigned_agent_id = auth.uid() OR assigned_agent_id IS NULL)
    WITH CHECK (public.is_admin() OR assigned_agent_id = auth.uid() OR assigned_agent_id IS NULL);

CREATE POLICY "customers_delete"
    ON public.customers FOR DELETE
    TO authenticated
    USING (public.is_admin());
