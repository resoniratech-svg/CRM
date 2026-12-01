-- ==============================================================================
-- Resonira CRM: Fix Row-Level Security (RLS) for Web CRM Access
-- Allows the web app (anon and authenticated users) to read and write customers
-- Run this in your Supabase Dashboard -> SQL Editor
-- ==============================================================================

-- 1. Enable RLS on customers and allow full read/write for CRM web app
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

-- 2. Open access for CRM operational tables so all features work seamlessly
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "profiles_all" ON public.profiles;
CREATE POLICY "profiles_all" ON public.profiles FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

ALTER TABLE public.requirements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "requirements_all" ON public.requirements;
CREATE POLICY "requirements_all" ON public.requirements FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

ALTER TABLE public.calls ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "calls_all" ON public.calls;
CREATE POLICY "calls_all" ON public.calls FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "plans_all" ON public.plans;
CREATE POLICY "plans_all" ON public.plans FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

ALTER TABLE public.customer_plans ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "customer_plans_all" ON public.customer_plans;
CREATE POLICY "customer_plans_all" ON public.customer_plans FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

ALTER TABLE public.updates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "updates_all" ON public.updates;
CREATE POLICY "updates_all" ON public.updates FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

ALTER TABLE public.call_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "call_requests_all" ON public.call_requests;
CREATE POLICY "call_requests_all" ON public.call_requests FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

ALTER TABLE public.devices ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "devices_all" ON public.devices;
CREATE POLICY "devices_all" ON public.devices FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

ALTER TABLE public.import_batches ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "import_batches_all" ON public.import_batches;
CREATE POLICY "import_batches_all" ON public.import_batches FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
