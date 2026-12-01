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

