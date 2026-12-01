const fs = require('fs');

const f1 = fs.readFileSync('supabase/migrations/20261121000001_initial_schema.sql', 'utf8');
const f2 = fs.readFileSync('supabase/migrations/20261121000002_rls_policies.sql', 'utf8');
const f3 = fs.readFileSync('supabase/seed.sql', 'utf8');

const combined = `
-- ==============================================================================
-- Resonira CRM: Complete 1-Click All-in-One Database Setup Script
-- Client: Resonira Technologies (info@resonira.com | 9154289324)
-- Contains: Schema (10 Tables) + RLS Policies + B2B Seed Dataset
-- Safe to run and re-run in Supabase SQL Editor
-- ==============================================================================

${f1}

-- ==============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ==============================================================================

${f2}

-- ==============================================================================
-- INITIAL B2B SEED DATASET
-- ==============================================================================

${f3}
`;

fs.writeFileSync('supabase/complete_setup.sql', combined);
console.log('Successfully created supabase/complete_setup.sql');
