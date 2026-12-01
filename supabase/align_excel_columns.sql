-- ==============================================================================
-- Resonira CRM: Align Database Columns With Excel Sheet
-- Columns: Name, Type of business, Contact no, Contacted Date, Status, Lead, Remarks
-- Safe to run in Supabase SQL Editor
-- ==============================================================================

-- 1. Ensure all columns matching the Excel sheet image exist in customers table
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS type_of_business TEXT;
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS contact_no TEXT;
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS contacted_date TEXT;
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS lead TEXT DEFAULT 'Warm';
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS remarks TEXT;

-- 2. Make primary_phone nullable so inserts using only contact_no succeed seamlessly
ALTER TABLE public.customers ALTER COLUMN primary_phone DROP NOT NULL;
ALTER TABLE public.customers ALTER COLUMN city SET DEFAULT 'General';

-- 3. Sync existing data between older names and new aligned column names
UPDATE public.customers SET type_of_business = business_name WHERE type_of_business IS NULL AND business_name IS NOT NULL;
UPDATE public.customers SET contact_no = primary_phone WHERE contact_no IS NULL AND primary_phone IS NOT NULL;
UPDATE public.customers SET lead = lead_temperature WHERE lead IS NULL AND lead_temperature IS NOT NULL;

-- 4. Create automated sync trigger to keep both sets of column names in sync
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

-- 5. Add search indexes for the new columns
CREATE INDEX IF NOT EXISTS idx_customers_type_of_business ON public.customers(type_of_business);
CREATE INDEX IF NOT EXISTS idx_customers_contact_no ON public.customers(contact_no);
CREATE INDEX IF NOT EXISTS idx_customers_lead ON public.customers(lead);
CREATE INDEX IF NOT EXISTS idx_customers_contacted_date ON public.customers(contacted_date);

-- 6. Row-Level Security (RLS) policies allowing web CRM to read and write
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "customers_select" ON public.customers;
CREATE POLICY "customers_select" ON public.customers FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "customers_insert" ON public.customers;
CREATE POLICY "customers_insert" ON public.customers FOR INSERT TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "customers_update" ON public.customers;
CREATE POLICY "customers_update" ON public.customers FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "customers_delete" ON public.customers;
CREATE POLICY "customers_delete" ON public.customers FOR DELETE TO anon, authenticated USING (true);
