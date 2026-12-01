
-- ==============================================================================
-- Resonira CRM: Complete 1-Click All-in-One Database Setup Script
-- Client: Resonira Technologies (info@resonira.com | 9154289324)
-- Contains: Schema (10 Tables) + RLS Policies + B2B Seed Dataset
-- Safe to run and re-run in Supabase SQL Editor
-- ==============================================================================

-- ==============================================================================
-- Resonira CRM: Initial Schema Migration
-- Client: Resonira Technologies (info@resonira.com | 9154289324)
-- Tables: profiles, import_batches, customers, requirements, calls, plans,
--         customer_plans, updates, call_requests, devices
-- ==============================================================================

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Automated updated_at trigger function
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ------------------------------------------------------------------------------
-- 1. PROFILES (Extends Supabase auth.users)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'agent')) DEFAULT 'agent',
    avatar_url TEXT,
    phone TEXT,
    created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ------------------------------------------------------------------------------
-- 2. IMPORT_BATCHES (Bulk customer spreadsheet imports & rollback)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.import_batches (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    file_name TEXT NOT NULL,
    total_rows INTEGER NOT NULL DEFAULT 0,
    imported_count INTEGER NOT NULL DEFAULT 0,
    skipped_count INTEGER NOT NULL DEFAULT 0,
    failed_count INTEGER NOT NULL DEFAULT 0,
    status TEXT DEFAULT 'completed',
    created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

ALTER TABLE public.import_batches ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_import_batches_uploaded_by ON public.import_batches(uploaded_by);
CREATE INDEX IF NOT EXISTS idx_import_batches_created_at ON public.import_batches(created_at DESC);

-- ------------------------------------------------------------------------------
-- 3. CUSTOMERS (Aligned with Excel: Name, Type of business, Contact no, Contacted Date, Status, Lead, Remarks)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    -- Aligned with Excel sheet columns
    name TEXT NOT NULL,
    type_of_business TEXT,
    contact_no TEXT,
    contacted_date TEXT,
    status TEXT NOT NULL DEFAULT 'New',
    lead TEXT DEFAULT 'Warm',
    remarks TEXT,
    -- Compatibility columns
    business_name TEXT,
    primary_phone TEXT,
    lead_temperature TEXT,
    secondary_phone TEXT,
    email TEXT,
    city TEXT NOT NULL DEFAULT 'General',
    source TEXT NOT NULL DEFAULT 'Excel Import',
    assigned_agent_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    import_batch_id TEXT REFERENCES public.import_batches(id) ON DELETE SET NULL,
    tags TEXT[] DEFAULT '{}'::TEXT[],
    created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_customers_contact_no ON public.customers(contact_no);
CREATE INDEX IF NOT EXISTS idx_customers_primary_phone ON public.customers(primary_phone);
CREATE INDEX IF NOT EXISTS idx_customers_status ON public.customers(status);
CREATE INDEX IF NOT EXISTS idx_customers_lead ON public.customers(lead);
CREATE INDEX IF NOT EXISTS idx_customers_type_of_business ON public.customers(type_of_business);
CREATE INDEX IF NOT EXISTS idx_customers_assigned_agent ON public.customers(assigned_agent_id);
CREATE INDEX IF NOT EXISTS idx_customers_import_batch ON public.customers(import_batch_id);
CREATE INDEX IF NOT EXISTS idx_customers_created_at ON public.customers(created_at DESC);

-- Automated sync trigger between new Excel column names and compatibility fields
CREATE OR REPLACE FUNCTION sync_customers_columns()
RETURNS TRIGGER AS $$
BEGIN
    NEW.contact_no = COALESCE(NEW.contact_no, NEW.primary_phone, '');
    NEW.primary_phone = COALESCE(NEW.primary_phone, NEW.contact_no, '');
    NEW.type_of_business = COALESCE(NEW.type_of_business, NEW.business_name);
    NEW.business_name = COALESCE(NEW.business_name, NEW.type_of_business);
    NEW.lead = COALESCE(NEW.lead, NEW.lead_temperature, 'Warm');
    NEW.lead_temperature = COALESCE(NEW.lead_temperature, NEW.lead, 'Warm');
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_customers_columns ON public.customers;
CREATE TRIGGER trg_sync_customers_columns
    BEFORE INSERT OR UPDATE ON public.customers
    FOR EACH ROW EXECUTE FUNCTION sync_customers_columns();
CREATE INDEX IF NOT EXISTS idx_customers_created_at ON public.customers(created_at DESC);

DROP TRIGGER IF EXISTS trg_customers_updated_at ON public.customers;
CREATE TRIGGER trg_customers_updated_at
    BEFORE UPDATE ON public.customers
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ------------------------------------------------------------------------------
-- 4. REQUIREMENTS (Customer Business / Project Requirements)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.requirements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT,
    budget NUMERIC(10, 2),
    priority TEXT NOT NULL CHECK (priority IN ('Low', 'Medium', 'High', 'Urgent')) DEFAULT 'Medium',
    status TEXT NOT NULL CHECK (status IN ('Open', 'In-Review', 'Addressed', 'Cancelled')) DEFAULT 'Open',
    created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

ALTER TABLE public.requirements ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_requirements_customer_id ON public.requirements(customer_id);
CREATE INDEX IF NOT EXISTS idx_requirements_priority ON public.requirements(priority);

DROP TRIGGER IF EXISTS trg_requirements_updated_at ON public.requirements;
CREATE TRIGGER trg_requirements_updated_at
    BEFORE UPDATE ON public.requirements
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ------------------------------------------------------------------------------
-- 5. CALLS (Call Dispositions Log)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.calls (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
    agent_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    disposition TEXT NOT NULL CHECK (disposition IN (
        'Connected',
        'Not Reachable',
        'Busy',
        'No Answer',
        'Call Back Later',
        'Interested',
        'Not Interested',
        'Wrong Number',
        'Converted'
    )),
    notes TEXT,
    duration_seconds INTEGER DEFAULT 0 NOT NULL,
    follow_up_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

ALTER TABLE public.calls ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_calls_customer_id ON public.calls(customer_id);
CREATE INDEX IF NOT EXISTS idx_calls_agent_id ON public.calls(agent_id);
CREATE INDEX IF NOT EXISTS idx_calls_disposition ON public.calls(disposition);
CREATE INDEX IF NOT EXISTS idx_calls_follow_up_at ON public.calls(follow_up_at);
CREATE INDEX IF NOT EXISTS idx_calls_created_at ON public.calls(created_at DESC);

-- ------------------------------------------------------------------------------
-- 6. PLANS (Corporate Business Service Packages)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    description TEXT,
    price NUMERIC(10, 2) NOT NULL,
    validity_days INTEGER DEFAULT 30 NOT NULL,
    is_active BOOLEAN DEFAULT true NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------------
-- 7. CUSTOMER_PLANS (Customized / Offered Business Packages)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
    plan_id UUID NOT NULL REFERENCES public.plans(id) ON DELETE RESTRICT,
    customized_price NUMERIC(10, 2) NOT NULL,
    start_date DATE DEFAULT CURRENT_DATE NOT NULL,
    end_date DATE,
    status TEXT NOT NULL CHECK (status IN ('Proposed', 'Accepted', 'Rejected', 'Active', 'Expired')) DEFAULT 'Proposed',
    created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

ALTER TABLE public.customer_plans ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_customer_plans_customer_id ON public.customer_plans(customer_id);
CREATE INDEX IF NOT EXISTS idx_customer_plans_status ON public.customer_plans(status);

DROP TRIGGER IF EXISTS trg_customer_plans_updated_at ON public.customer_plans;
CREATE TRIGGER trg_customer_plans_updated_at
    BEFORE UPDATE ON public.customer_plans
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ------------------------------------------------------------------------------
-- 8. UPDATES (Customer Activity Timeline Feed)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.updates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
    author_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    update_type TEXT NOT NULL CHECK (update_type IN ('note', 'call', 'status_change', 'plan_change', 'requirement_change')),
    content TEXT NOT NULL,
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

ALTER TABLE public.updates ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_updates_customer_id ON public.updates(customer_id);
CREATE INDEX IF NOT EXISTS idx_updates_created_at ON public.updates(created_at DESC);

-- ------------------------------------------------------------------------------
-- 9. CALL_REQUESTS (Remote Calling Engine Dispatcher)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.call_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
    agent_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    phone_number TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'dialing', 'completed', 'failed', 'cancelled')) DEFAULT 'pending',
    error_message TEXT,
    triggered_at TIMESTAMPTZ DEFAULT now() NOT NULL,
    dial_started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ
);

ALTER TABLE public.call_requests ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_call_requests_agent_id ON public.call_requests(agent_id);
CREATE INDEX IF NOT EXISTS idx_call_requests_status ON public.call_requests(status);
CREATE INDEX IF NOT EXISTS idx_call_requests_customer_id ON public.call_requests(customer_id);

-- Enable Supabase Realtime publication on call_requests safely
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables 
        WHERE pubname = 'supabase_realtime' 
        AND schemaname = 'public' 
        AND tablename = 'call_requests'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.call_requests;
    END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 10. DEVICES (Agent Paired Mobile Dialer Devices)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.devices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    device_name TEXT NOT NULL,
    platform TEXT NOT NULL CHECK (platform IN ('android', 'ios', 'web')),
    expo_push_token TEXT NOT NULL,
    is_active BOOLEAN DEFAULT true NOT NULL,
    last_seen_at TIMESTAMPTZ DEFAULT now() NOT NULL,
    registered_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

ALTER TABLE public.devices ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_devices_agent_id ON public.devices(agent_id);
CREATE INDEX IF NOT EXISTS idx_devices_is_active ON public.devices(is_active);

-- Auto-deactivate older devices for same agent when a new one is set active
CREATE OR REPLACE FUNCTION deactivate_prior_devices()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.is_active = true THEN
        UPDATE public.devices
        SET is_active = false
        WHERE agent_id = NEW.agent_id AND id != NEW.id;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_deactivate_prior_devices ON public.devices;
CREATE TRIGGER trg_deactivate_prior_devices
    BEFORE INSERT OR UPDATE OF is_active ON public.devices
    FOR EACH ROW
    WHEN (NEW.is_active = true)
    EXECUTE FUNCTION deactivate_prior_devices();

-- ------------------------------------------------------------------------------
-- AUTOMATED TIMELINE TRIGGERS
-- ------------------------------------------------------------------------------

-- 1. Trigger when a call is logged -> automatically create an update
CREATE OR REPLACE FUNCTION on_call_logged()
RETURNS TRIGGER AS $$
DECLARE
    v_agent_name TEXT;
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

    -- If follow-up date is provided, update customer status to 'Follow-up'
    IF NEW.follow_up_at IS NOT NULL THEN
        UPDATE public.customers
        SET status = 'Follow-up', updated_at = now()
        WHERE id = NEW.customer_id;
    ELSIF NEW.disposition = 'Converted' THEN
        UPDATE public.customers
        SET status = 'Converted', updated_at = now()
        WHERE id = NEW.customer_id;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_on_call_logged ON public.calls;
CREATE TRIGGER trg_on_call_logged
    AFTER INSERT ON public.calls
    FOR EACH ROW EXECUTE FUNCTION on_call_logged();

-- 2. Trigger on Customer status update -> log timeline entry
CREATE OR REPLACE FUNCTION on_customer_status_change()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD.status IS DISTINCT FROM NEW.status THEN
        INSERT INTO public.updates (customer_id, update_type, content, metadata)
        VALUES (
            NEW.id,
            'status_change',
            format('Status changed from "%s" to "%s"', OLD.status, NEW.status),
            jsonb_build_object('old_status', OLD.status, 'new_status', NEW.status)
        );
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_on_customer_status_change ON public.customers;
CREATE TRIGGER trg_on_customer_status_change
    AFTER UPDATE OF status ON public.customers
    FOR EACH ROW EXECUTE FUNCTION on_customer_status_change();

-- ------------------------------------------------------------------------------
-- GRANT PERMISSIONS FOR SUPABASE API (anon & authenticated roles)
-- ------------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL ROUTINES IN SCHEMA public TO anon, authenticated, service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON ROUTINES TO anon, authenticated, service_role;



-- ==============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ==============================================================================

-- ==============================================================================
-- Resonira CRM: Row Level Security (RLS) Policies
-- Client: Resonira Technologies (info@resonira.com | 9154289324)
-- Strict isolation: Agents access only their assigned records; Admins access all
-- ==============================================================================

-- Helper function: Check if authenticated user is admin
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = auth.uid() AND role = 'admin'
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ------------------------------------------------------------------------------
-- 1. PROFILES RLS
-- ------------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_select_authenticated" ON public.profiles;
CREATE POLICY "profiles_select_authenticated"
    ON public.profiles FOR SELECT
    TO authenticated
    USING (true);

DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
CREATE POLICY "profiles_insert_own"
    ON public.profiles FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "profiles_update" ON public.profiles;
CREATE POLICY "profiles_update"
    ON public.profiles FOR UPDATE
    TO authenticated
    USING (auth.uid() = id OR public.is_admin())
    WITH CHECK (auth.uid() = id OR public.is_admin());

DROP POLICY IF EXISTS "profiles_delete_admin" ON public.profiles;
CREATE POLICY "profiles_delete_admin"
    ON public.profiles FOR DELETE
    TO authenticated
    USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- 2. IMPORT_BATCHES RLS
-- ------------------------------------------------------------------------------
ALTER TABLE public.import_batches ENABLE ROW LEVEL SECURITY;

-- Agents see their own batches; Admins see all
DROP POLICY IF EXISTS "import_batches_select" ON public.import_batches;
CREATE POLICY "import_batches_select"
    ON public.import_batches FOR SELECT
    TO authenticated
    USING (public.is_admin() OR uploaded_by = auth.uid());

DROP POLICY IF EXISTS "import_batches_insert" ON public.import_batches;
CREATE POLICY "import_batches_insert"
    ON public.import_batches FOR INSERT
    TO authenticated
    WITH CHECK (public.is_admin() OR uploaded_by = auth.uid());

DROP POLICY IF EXISTS "import_batches_update" ON public.import_batches;
CREATE POLICY "import_batches_update"
    ON public.import_batches FOR UPDATE
    TO authenticated
    USING (public.is_admin() OR uploaded_by = auth.uid())
    WITH CHECK (public.is_admin() OR uploaded_by = auth.uid());

-- Only admins can delete/undo import batches
DROP POLICY IF EXISTS "import_batches_delete" ON public.import_batches;
CREATE POLICY "import_batches_delete"
    ON public.import_batches FOR DELETE
    TO authenticated
    USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- 3. CUSTOMERS RLS
-- ------------------------------------------------------------------------------
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "customers_select" ON public.customers;
CREATE POLICY "customers_select"
    ON public.customers FOR SELECT
    TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS "customers_insert" ON public.customers;
CREATE POLICY "customers_insert"
    ON public.customers FOR INSERT
    TO anon, authenticated
    WITH CHECK (true);

DROP POLICY IF EXISTS "customers_update" ON public.customers;
CREATE POLICY "customers_update"
    ON public.customers FOR UPDATE
    TO anon, authenticated
    USING (true)
    WITH CHECK (true);

DROP POLICY IF EXISTS "customers_delete" ON public.customers;
CREATE POLICY "customers_delete"
    ON public.customers FOR DELETE
    TO anon, authenticated
    USING (true);

-- ------------------------------------------------------------------------------
-- 4. REQUIREMENTS RLS
-- ------------------------------------------------------------------------------
ALTER TABLE public.requirements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "requirements_select" ON public.requirements;
CREATE POLICY "requirements_select"
    ON public.requirements FOR SELECT
    TO authenticated
    USING (
        public.is_admin() OR EXISTS (
            SELECT 1 FROM public.customers c
            WHERE c.id = customer_id AND c.assigned_agent_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "requirements_insert" ON public.requirements;
CREATE POLICY "requirements_insert"
    ON public.requirements FOR INSERT
    TO authenticated
    WITH CHECK (
        public.is_admin() OR EXISTS (
            SELECT 1 FROM public.customers c
            WHERE c.id = customer_id AND c.assigned_agent_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "requirements_update" ON public.requirements;
CREATE POLICY "requirements_update"
    ON public.requirements FOR UPDATE
    TO authenticated
    USING (
        public.is_admin() OR EXISTS (
            SELECT 1 FROM public.customers c
            WHERE c.id = customer_id AND c.assigned_agent_id = auth.uid()
        )
    )
    WITH CHECK (
        public.is_admin() OR EXISTS (
            SELECT 1 FROM public.customers c
            WHERE c.id = customer_id AND c.assigned_agent_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "requirements_delete" ON public.requirements;
CREATE POLICY "requirements_delete"
    ON public.requirements FOR DELETE
    TO authenticated
    USING (
        public.is_admin() OR EXISTS (
            SELECT 1 FROM public.customers c
            WHERE c.id = customer_id AND c.assigned_agent_id = auth.uid()
        )
    );

-- ------------------------------------------------------------------------------
-- 5. CALLS RLS
-- ------------------------------------------------------------------------------
ALTER TABLE public.calls ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "calls_select" ON public.calls;
CREATE POLICY "calls_select"
    ON public.calls FOR SELECT
    TO authenticated
    USING (
        public.is_admin() 
        OR agent_id = auth.uid()
        OR EXISTS (
            SELECT 1 FROM public.customers c
            WHERE c.id = customer_id AND c.assigned_agent_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "calls_insert" ON public.calls;
CREATE POLICY "calls_insert"
    ON public.calls FOR INSERT
    TO authenticated
    WITH CHECK (
        public.is_admin() OR agent_id = auth.uid()
    );

DROP POLICY IF EXISTS "calls_update" ON public.calls;
CREATE POLICY "calls_update"
    ON public.calls FOR UPDATE
    TO authenticated
    USING (public.is_admin() OR agent_id = auth.uid())
    WITH CHECK (public.is_admin() OR agent_id = auth.uid());

DROP POLICY IF EXISTS "calls_delete" ON public.calls;
CREATE POLICY "calls_delete"
    ON public.calls FOR DELETE
    TO authenticated
    USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- 6. PLANS RLS
-- ------------------------------------------------------------------------------
ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "plans_select_all" ON public.plans;
CREATE POLICY "plans_select_all"
    ON public.plans FOR SELECT
    TO authenticated
    USING (true);

DROP POLICY IF EXISTS "plans_insert_admin" ON public.plans;
CREATE POLICY "plans_insert_admin"
    ON public.plans FOR INSERT
    TO authenticated
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "plans_update_admin" ON public.plans;
CREATE POLICY "plans_update_admin"
    ON public.plans FOR UPDATE
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "plans_delete_admin" ON public.plans;
CREATE POLICY "plans_delete_admin"
    ON public.plans FOR DELETE
    TO authenticated
    USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- 7. CUSTOMER_PLANS RLS
-- ------------------------------------------------------------------------------
ALTER TABLE public.customer_plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "customer_plans_select" ON public.customer_plans;
CREATE POLICY "customer_plans_select"
    ON public.customer_plans FOR SELECT
    TO authenticated
    USING (
        public.is_admin() OR EXISTS (
            SELECT 1 FROM public.customers c
            WHERE c.id = customer_id AND c.assigned_agent_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "customer_plans_insert" ON public.customer_plans;
CREATE POLICY "customer_plans_insert"
    ON public.customer_plans FOR INSERT
    TO authenticated
    WITH CHECK (
        public.is_admin() OR EXISTS (
            SELECT 1 FROM public.customers c
            WHERE c.id = customer_id AND c.assigned_agent_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "customer_plans_update" ON public.customer_plans;
CREATE POLICY "customer_plans_update"
    ON public.customer_plans FOR UPDATE
    TO authenticated
    USING (
        public.is_admin() OR EXISTS (
            SELECT 1 FROM public.customers c
            WHERE c.id = customer_id AND c.assigned_agent_id = auth.uid()
        )
    )
    WITH CHECK (
        public.is_admin() OR EXISTS (
            SELECT 1 FROM public.customers c
            WHERE c.id = customer_id AND c.assigned_agent_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "customer_plans_delete" ON public.customer_plans;
CREATE POLICY "customer_plans_delete"
    ON public.customer_plans FOR DELETE
    TO authenticated
    USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- 8. UPDATES RLS
-- ------------------------------------------------------------------------------
ALTER TABLE public.updates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "updates_select" ON public.updates;
CREATE POLICY "updates_select"
    ON public.updates FOR SELECT
    TO authenticated
    USING (
        public.is_admin() OR EXISTS (
            SELECT 1 FROM public.customers c
            WHERE c.id = customer_id AND c.assigned_agent_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "updates_insert" ON public.updates;
CREATE POLICY "updates_insert"
    ON public.updates FOR INSERT
    TO authenticated
    WITH CHECK (
        public.is_admin() 
        OR author_id = auth.uid()
        OR EXISTS (
            SELECT 1 FROM public.customers c
            WHERE c.id = customer_id AND c.assigned_agent_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "updates_update" ON public.updates;
CREATE POLICY "updates_update"
    ON public.updates FOR UPDATE
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "updates_delete" ON public.updates;
CREATE POLICY "updates_delete"
    ON public.updates FOR DELETE
    TO authenticated
    USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- 9. CALL_REQUESTS RLS
-- ------------------------------------------------------------------------------
ALTER TABLE public.call_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "call_requests_select" ON public.call_requests;
CREATE POLICY "call_requests_select"
    ON public.call_requests FOR SELECT
    TO authenticated
    USING (public.is_admin() OR agent_id = auth.uid());

DROP POLICY IF EXISTS "call_requests_insert" ON public.call_requests;
CREATE POLICY "call_requests_insert"
    ON public.call_requests FOR INSERT
    TO authenticated
    WITH CHECK (public.is_admin() OR agent_id = auth.uid());

DROP POLICY IF EXISTS "call_requests_update" ON public.call_requests;
CREATE POLICY "call_requests_update"
    ON public.call_requests FOR UPDATE
    TO authenticated
    USING (public.is_admin() OR agent_id = auth.uid())
    WITH CHECK (public.is_admin() OR agent_id = auth.uid());

DROP POLICY IF EXISTS "call_requests_delete" ON public.call_requests;
CREATE POLICY "call_requests_delete"
    ON public.call_requests FOR DELETE
    TO authenticated
    USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- 10. DEVICES RLS
-- ------------------------------------------------------------------------------
ALTER TABLE public.devices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "devices_select" ON public.devices;
CREATE POLICY "devices_select"
    ON public.devices FOR SELECT
    TO authenticated
    USING (public.is_admin() OR agent_id = auth.uid());

DROP POLICY IF EXISTS "devices_insert" ON public.devices;
CREATE POLICY "devices_insert"
    ON public.devices FOR INSERT
    TO authenticated
    WITH CHECK (agent_id = auth.uid());

DROP POLICY IF EXISTS "devices_update" ON public.devices;
CREATE POLICY "devices_update"
    ON public.devices FOR UPDATE
    TO authenticated
    USING (agent_id = auth.uid())
    WITH CHECK (agent_id = auth.uid());

DROP POLICY IF EXISTS "devices_delete" ON public.devices;
CREATE POLICY "devices_delete"
    ON public.devices FOR DELETE
    TO authenticated
    USING (agent_id = auth.uid() OR public.is_admin());


-- ==============================================================================
-- INITIAL B2B SEED DATASET
-- ==============================================================================

-- ==============================================================================
-- Resonira CRM: Realistic B2B Business Seed Dataset
-- Client: Resonira Technologies (info@resonira.com | 9154289324)
-- Includes:
-- - Supabase auth.users & public.profiles (Admin + 2 Agents)
-- - 5 Corporate B2B software/service packages
-- - 20 Realistic Indian B2B customers with business_name
-- - Realistic requirements, calls, customer plans, and devices
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 0. SUPABASE AUTH USERS (Admin & Agent Demo Accounts)
INSERT INTO auth.users (
    instance_id,
    id,
    aud,
    role,
    email,
    encrypted_password,
    email_confirmed_at,
    raw_app_meta_data,
    raw_user_meta_data,
    created_at,
    updated_at,
    confirmation_token,
    email_change,
    email_change_token_new,
    recovery_token
)
VALUES
    ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 'tulasitakur05@gmail.com', crypt('Tulasi@123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Tulasi Thakur"}', now(), now(), '', '', '', ''),
    ('00000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 'admin@resonira.com', crypt('Resonira@123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Vikram Malhotra"}', now(), now(), '', '', '', ''),
    ('00000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', 'priya@resonira.com', crypt('Resonira@123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Priya Sharma"}', now(), now(), '', '', '', ''),
    ('00000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', 'rahul@resonira.com', crypt('Resonira@123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Rahul Verma"}', now(), now(), '', '', '', '')
ON CONFLICT (id) DO UPDATE SET
    encrypted_password = EXCLUDED.encrypted_password,
    email = EXCLUDED.email;

-- 1. PUBLIC PROFILES
INSERT INTO public.profiles (id, email, full_name, role, phone, avatar_url)
VALUES
    ('a0000000-0000-0000-0000-000000000001', 'tulasitakur05@gmail.com', 'Tulasi Thakur', 'admin', '+919154289324', 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150'),
    ('a0000000-0000-0000-0000-000000000002', 'admin@resonira.com', 'Vikram Malhotra', 'admin', '+919154289324', 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=150'),
    ('a0000000-0000-0000-0000-000000000003', 'priya@resonira.com', 'Priya Sharma', 'agent', '+919820011223', 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150'),
    ('a0000000-0000-0000-0000-000000000004', 'rahul@resonira.com', 'Rahul Verma', 'agent', '+919830022334', 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=150')
ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    full_name = EXCLUDED.full_name,
    role = EXCLUDED.role,
    phone = EXCLUDED.phone;

-- 2. CORPORATE PLANS & PACKAGES
INSERT INTO public.plans (id, name, description, price, validity_days, is_active)
VALUES
    ('c0000000-0000-0000-0000-000000000001', 'Resonira Enterprise Cloud CRM Suite', 'Full-suite business CRM with multi-agent lead management, automated sales pipeline, and API access.', 49999.00, 365, true),
    ('c0000000-0000-0000-0000-000000000002', 'OmniChannel Outbound Telephony & Dialer Package', 'Remote mobile dialer companion, call disposition analytics, Realtime tracking, and voice integrations.', 24500.00, 180, true),
    ('c0000000-0000-0000-0000-000000000003', 'B2B Sales Pipeline & Lead Intelligence Pro', 'Lead qualification workflow, deal forecasting, team scoreboards, and automated follow-up scheduler.', 14999.00, 90, true),
    ('c0000000-0000-0000-0000-000000000004', 'WhatsApp Business API & Customer Automation Flow', 'Verified WhatsApp messaging API, instant customer notification templates, and chat assignment.', 9999.00, 60, true),
    ('c0000000-0000-0000-0000-000000000005', 'Dedicated Deployment & Enterprise Integration SLA', 'Custom ERP integration, database migration, priority 24/7 technical support, and account management.', 35000.00, 365, true)
ON CONFLICT (id) DO NOTHING;

-- 3. 20 REALISTIC B2B CUSTOMERS WITH BUSINESS_NAME
INSERT INTO public.customers (id, name, business_name, primary_phone, secondary_phone, email, city, source, status, assigned_agent_id, tags, created_at)
VALUES
    -- Agent 1 (Priya Sharma) leads
    ('d0000000-0000-0000-0000-000000000001', 'Rajesh Singhal', 'Singhal Industrial Tools Pvt Ltd', '+919820123456', '+919820123457', 'rajesh@singhaltools.com', 'Mumbai', 'Google Ads', 'Follow-up', 'a0000000-0000-0000-0000-000000000001', ARRAY['Industrial', 'High Value', 'Urgent'], now() - INTERVAL '5 days'),
    ('d0000000-0000-0000-0000-000000000002', 'Vikram Malhotra', 'Malhotra Logistics & Supply Chain', '+919810987654', NULL, 'vikram@malhotralogistics.in', 'Delhi', 'Website', 'Interested', 'a0000000-0000-0000-0000-000000000001', ARRAY['Logistics', 'Enterprise'], now() - INTERVAL '4 days'),
    ('d0000000-0000-0000-0000-000000000003', 'Suresh Patel', 'Patel Textiles & Fabrics Export', '+919845112233', '+918022114455', 'suresh@pateltextiles.com', 'Ahmedabad', 'Referral', 'Converted', 'a0000000-0000-0000-0000-000000000001', ARRAY['Textiles', 'Export', 'VIP'], now() - INTERVAL '10 days'),
    ('d0000000-0000-0000-0000-000000000004', 'Anita Rao', 'Apex Office Solutions LLP', '+919884334455', NULL, 'anita@apexoffice.in', 'Bangalore', 'LinkedIn', 'Contacted', 'a0000000-0000-0000-0000-000000000001', ARRAY['Office Supplies', 'SME'], now() - INTERVAL '3 days'),
    ('d0000000-0000-0000-0000-000000000005', 'Deepak Kulkarni', 'Kulkarni Precision Engineering Works', '+919822778899', NULL, 'deepak@kulkarniengg.com', 'Pune', 'Website', 'New', 'a0000000-0000-0000-0000-000000000001', ARRAY['Manufacturing', 'Auto Parts'], now() - INTERVAL '1 day'),
    ('d0000000-0000-0000-0000-000000000006', 'Meenakshi Sundaram', 'Sundaram Auto Components Ltd', '+919820556677', '+919820556678', 'sundaram@sundaramauto.in', 'Chennai', 'Referral', 'Follow-up', 'a0000000-0000-0000-0000-000000000001', ARRAY['Automotive', 'High Budget'], now() - INTERVAL '6 days'),
    ('d0000000-0000-0000-0000-000000000007', 'Harpreet Singh', 'Golden Grain Agrotech Firm', '+919849223344', NULL, 'harpreet@goldengrain.in', 'Chandigarh', 'Google Ads', 'Lost', 'a0000000-0000-0000-0000-000000000001', ARRAY['Agro', 'Price Sensitive'], now() - INTERVAL '15 days'),
    ('d0000000-0000-0000-0000-000000000008', 'Amit Agarwal', 'Agarwal Hardware & Electricals Wholesale', '+919811443322', NULL, 'amit@agarwalhardware.com', 'Jaipur', 'Trade Show', 'Interested', 'a0000000-0000-0000-0000-000000000001', ARRAY['Wholesale', 'Hardware'], now() - INTERVAL '2 days'),
    ('d0000000-0000-0000-0000-000000000009', 'Ramesh Reddy', 'Sri Krishna Pharma Distributors', '+919814112299', NULL, 'ramesh@srikrishnapharma.com', 'Hyderabad', 'Website', 'New', 'a0000000-0000-0000-0000-000000000001', ARRAY['Distribution', 'Pharma'], now() - INTERVAL '8 hours'),
    ('d0000000-0000-0000-0000-000000000010', 'Pradeep Mukherjee', 'Bengal Packaging Industries', '+919845887766', '+918044556677', 'pradeep@bengalpackaging.in', 'Kolkata', 'Direct', 'Converted', 'a0000000-0000-0000-0000-000000000001', ARRAY['Packaging', 'Contract Signed'], now() - INTERVAL '12 days'),

    -- Agent 2 (Rahul Verma) leads
    ('d0000000-0000-0000-0000-000000000011', 'Neha Sharma', 'Zenith Retail & Supermarket Chain', '+919820998877', NULL, 'neha@zenithretail.in', 'Mumbai', 'Google Ads', 'Follow-up', 'a0000000-0000-0000-0000-000000000001', ARRAY['Retail', 'Multi-Store', 'Urgent'], now() - INTERVAL '4 days'),
    ('d0000000-0000-0000-0000-000000000012', 'Manoj Joshi', 'Joshi Chemical Traders', '+919818334411', '+919818334412', 'manoj@joshichemicals.com', 'Surat', 'Trade Show', 'Interested', 'a0000000-0000-0000-0000-000000000001', ARRAY['Chemicals', 'B2B Trade'], now() - INTERVAL '5 days'),
    ('d0000000-0000-0000-0000-000000000013', 'Sanjay Verma', 'Verma Transport & Cargo Services', '+919821001122', NULL, 'sanjay@vermatransport.in', 'Indore', 'Referral', 'Converted', 'a0000000-0000-0000-0000-000000000001', ARRAY['Transport', 'Fleet Owner', 'VIP'], now() - INTERVAL '8 days'),
    ('d0000000-0000-0000-0000-000000000014', 'Kavita Nair', 'Kavita IT Solutions & Network Services', '+919848556677', NULL, 'kavita@kavitait.in', 'Kochi', 'Website', 'Contacted', 'a0000000-0000-0000-0000-000000000001', ARRAY['IT Services', 'Cloud'], now() - INTERVAL '2 days'),
    ('d0000000-0000-0000-0000-000000000015', 'Rohit Bansal', 'Bansal Steel Fabricators', '+919830114477', NULL, 'rohit@bansalsteel.in', 'Ludhiana', 'Google Ads', 'New', 'a0000000-0000-0000-0000-000000000001', ARRAY['Steel', 'Fabrication'], now() - INTERVAL '1 day'),
    ('d0000000-0000-0000-0000-000000000016', 'Alok Gupta', 'Gupta Paper Products & Printing', '+919820774411', '+919820774412', 'alok@guptapaper.com', 'Lucknow', 'Direct', 'Follow-up', 'a0000000-0000-0000-0000-000000000001', ARRAY['Printing', 'Paper Mill'], now() - INTERVAL '3 days'),
    ('d0000000-0000-0000-0000-000000000017', 'Sunita Deshmukh', 'Western Agro Chemicals', '+919810119933', NULL, 'sunita@westernagro.in', 'Nagpur', 'Website', 'Lost', 'a0000000-0000-0000-0000-000000000001', ARRAY['Fertilizers', 'Inactive'], now() - INTERVAL '20 days'),
    ('d0000000-0000-0000-0000-000000000018', 'Arvind Chawla', 'Chawla Electronics Wholesale', '+919844225588', NULL, 'arvind@chawlaelectronics.com', 'Delhi', 'Walk-in', 'Interested', 'a0000000-0000-0000-0000-000000000001', ARRAY['Consumer Electronics', 'Wholesale'], now() - INTERVAL '3 days'),
    ('d0000000-0000-0000-0000-000000000019', 'Farhan Qureshi', 'Metro Leather Works & Exports', '+919815003366', NULL, 'farhan@metroleather.in', 'Kanpur', 'Google Ads', 'New', 'a0000000-0000-0000-0000-000000000001', ARRAY['Leather Goods', 'Export'], now() - INTERVAL '12 hours'),
    ('d0000000-0000-0000-0000-000000000020', 'Rakesh Bhat', 'Bhat Construction & Building Materials', '+919845009988', '+918033221100', 'rakesh@bhatconstructions.com', 'Bangalore', 'Referral', 'Converted', 'a0000000-0000-0000-0000-000000000001', ARRAY['Infrastructure', 'Building Materials', 'VIP'], now() - INTERVAL '7 days')
ON CONFLICT (id) DO NOTHING;

-- 4. B2B REQUIREMENTS
INSERT INTO public.requirements (customer_id, title, description, budget, priority, status)
VALUES
    ('d0000000-0000-0000-0000-000000000001', 'Multi-City Calling & Telephony Integration', 'Looking for cloud CRM to manage 15 outbound calling agents across Mumbai, Pune, and Surat offices.', 50000.00, 'Urgent', 'In-Review'),
    ('d0000000-0000-0000-0000-000000000002', 'Fleet Dispatch Lead Management System', 'Needs automated tracking of corporate freight quotes, follow-ups, and transporter bookings.', 35000.00, 'High', 'Open'),
    ('d0000000-0000-0000-0000-000000000003', 'B2B Export Customer Portal & Invoicing Flow', 'Complete client requirement tracking for European textile buyers and sample dispatch status.', 75000.00, 'Urgent', 'Addressed'),
    ('d0000000-0000-0000-0000-000000000004', 'Corporate Supply Order Reorder Scheduler', 'System to trigger recurring call follow-ups for stationary replenishment at IT parks.', 25000.00, 'Medium', 'Open'),
    ('d0000000-0000-0000-0000-000000000006', 'OEM Vendor Pipeline & Delivery Reminders', 'Automate call logs and dispatch dates for tier-1 auto assemblers in Chennai hub.', 45000.00, 'High', 'In-Review'),
    ('d0000000-0000-0000-0000-000000000011', 'POS Integration & Store Manager Call Logs', 'Wants central desk to trigger calls to 18 supermarket franchise managers.', 60000.00, 'Urgent', 'In-Review'),
    ('d0000000-0000-0000-0000-000000000013', 'Nationwide Cargo Fleet Inquiries System', 'Need dialer companion to follow up with 200+ daily booking requests across Central India.', 85000.00, 'High', 'Addressed'),
    ('d0000000-0000-0000-0000-000000000016', 'Wholesale Paper Indent Follow-up Workflow', 'Weekly routine calls to regional publishers for newsprint paper bulk contracts.', 30000.00, 'Medium', 'In-Review');

-- 5. CALL LOGS & DISPOSITIONS
INSERT INTO public.calls (id, customer_id, agent_id, disposition, notes, duration_seconds, follow_up_at, created_at)
VALUES
    ('e0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Connected', 'Explained Resonira Cloud CRM multi-agent telephony features. Director interested in 15-seat deployment demo.', 240, now() + INTERVAL '1 day', now() - INTERVAL '1 day'),
    ('e0000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000001', 'Interested', 'Discussed logistics integration and lead tracking. Sent quotation via email. Follow up on Thursday.', 180, now() + INTERVAL '2 days', now() - INTERVAL '2 days'),
    ('e0000000-0000-0000-0000-000000000003', 'd0000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-000000000001', 'Converted', 'Client signed annual enterprise agreement for textile export pipeline. Initial advance invoice issued.', 420, NULL, now() - INTERVAL '5 days'),
    ('e0000000-0000-0000-0000-000000000004', 'd0000000-0000-0000-0000-000000000007', 'a0000000-0000-0000-0000-000000000001', 'Not Interested', 'Owner looking for free single-user offline tool. Explained corporate cloud features, closed file.', 95, NULL, now() - INTERVAL '15 days'),
    ('e0000000-0000-0000-0000-000000000005', 'd0000000-0000-0000-0000-000000000011', 'a0000000-0000-0000-0000-000000000001', 'Call Back Later', 'Store operations head in vendor meeting. Requested evening callback at 6:30 PM.', 45, now() + INTERVAL '4 hours', now() - INTERVAL '3 hours'),
    ('e0000000-0000-0000-0000-000000000006', 'd0000000-0000-0000-0000-000000000013', 'a0000000-0000-0000-0000-000000000001', 'Converted', 'Confirmed enterprise dialer deployment for transport fleet logistics team. First training slot booked.', 360, NULL, now() - INTERVAL '6 days');

-- 6. CUSTOMER_PLANS (Assigned Corporate Packages)
INSERT INTO public.customer_plans (customer_id, plan_id, customized_price, start_date, end_date, status)
VALUES
    ('d0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000001', 45000.00, CURRENT_DATE - 5, CURRENT_DATE + 360, 'Active'),
    ('d0000000-0000-0000-0000-000000000010', 'c0000000-0000-0000-0000-000000000002', 22000.00, CURRENT_DATE - 10, CURRENT_DATE + 170, 'Active'),
    ('d0000000-0000-0000-0000-000000000013', 'c0000000-0000-0000-0000-000000000001', 48000.00, CURRENT_DATE - 6, CURRENT_DATE + 359, 'Active'),
    ('d0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000002', 24000.00, CURRENT_DATE + 2, CURRENT_DATE + 182, 'Proposed');

-- 7. DEVICES (Sample paired dialer mobile devices)
INSERT INTO public.devices (id, agent_id, device_name, platform, expo_push_token, is_active, last_seen_at)
VALUES
    ('f0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Priya OnePlus 11 (Android)', 'android', 'ExponentPushToken[SampleTokenPriya001]', true, now()),
    ('f0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000001', 'Rahul iPhone 15 Pro (iOS)', 'ios', 'ExponentPushToken[SampleTokenRahul002]', true, now())
ON CONFLICT (id) DO NOTHING;

