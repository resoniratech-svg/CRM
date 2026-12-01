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
    TO authenticated
    USING (public.is_admin() OR assigned_agent_id = auth.uid());

DROP POLICY IF EXISTS "customers_insert" ON public.customers;
CREATE POLICY "customers_insert"
    ON public.customers FOR INSERT
    TO authenticated
    WITH CHECK (
        public.is_admin() 
        OR assigned_agent_id = auth.uid() 
        OR assigned_agent_id IS NULL
    );

DROP POLICY IF EXISTS "customers_update" ON public.customers;
CREATE POLICY "customers_update"
    ON public.customers FOR UPDATE
    TO authenticated
    USING (public.is_admin() OR assigned_agent_id = auth.uid())
    WITH CHECK (public.is_admin() OR assigned_agent_id = auth.uid());

DROP POLICY IF EXISTS "customers_delete" ON public.customers;
CREATE POLICY "customers_delete"
    ON public.customers FOR DELETE
    TO authenticated
    USING (public.is_admin());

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
