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
