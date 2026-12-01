# Resonira CRM 🏢📞

> **Production-grade B2B outbound sales and telecalling CRM built exclusively with React + TypeScript (Expo) and Supabase.**
> Built for **Resonira Technologies** (`info@resonira.com` | `9154289324`).
> Enables desktop agents to trigger outbound phone calls to business customers and leads directly from their workstation, while their paired mobile phone acts as the physical dialer.

---

## 🏢 Company Profile & Details

- **Company Name**: Resonira Technologies
- **Email**: `info@resonira.com`
- **Phone**: `9154289324`
- **Branding**: Clean, professional corporate design with deep blue (`#0f172a`, `#1e3a8a`) and teal (`#06b6d4`, `#0891b2`) accents.

---

## 🏗️ Architecture & Technology Stack

- **Frontend**: **React 18 + TypeScript**, universal codebase using **Expo SDK 52** (`react-native-web` + React Native) and **Expo Router**. Runs responsively in desktop browsers (master-detail split view with keyboard shortcuts) and on mobile phones (bottom tabs, dialer companion mode).
- **Backend & Database**: **Supabase**
  - **PostgreSQL 15+**: 10 core relational tables (`profiles`, `import_batches`, `customers` with `business_name`, `requirements`, `calls`, `plans`, `customer_plans`, `updates`, `call_requests`, `devices`).
  - **Supabase Auth**: Email/password authentication with Role-Based Access Control (`admin` vs `agent`).
  - **Row Level Security (RLS)**: Strict data isolation where agents access only their assigned business customers and related records, while admins have full company-wide visibility.
  - **Supabase Realtime**: WebSocket stream on `call_requests` enabling sub-second dispatch between desktop and mobile.
  - **Supabase Edge Functions**: High-priority Expo push notification dispatcher on call request insertion.
- **State & Data**: **TanStack Query v5** + `@supabase/supabase-js`.
- **Forms**: **React Hook Form** + **Zod** (E.164 phone formatting with default `+91` India support).
- **Flexible Lead Import Engine**: Excel (`.xlsx`, `.xls`) and CSV parser supporting messy headers via fuzzy synonym matching, E.164 phone sanitization (handling scientific notation and multiple numbers), 20-row preview, chunked 500-row batching, and one-click rollback (`import_batches`).

---

## 📱 Remote Calling Architecture

```
[Agent clicks "📞 Call" on Desktop]
               │
               ▼
   [INSERT into call_requests]
               │
      ┌────────┴────────┐
      ▼                 ▼
[Supabase Realtime]   [Edge Function -> Expo Push]
      │                 │
      └────────┬────────┘
               ▼
[Paired Mobile Phone receives dispatch in < 2s]
               │
               ▼
   [Native Dialer Opens with tel:+91...]
               │
               ▼
[Call Concludes -> Desktop automatically opens Mandatory Disposition Modal]
```

1. **Desktop Initiation**: The agent clicks "📞 Call" next to any business customer. An outbound `call_request` row is created with `status = 'pending'`.
2. **Instant Dispatch**: The agent's paired mobile device receives the request immediately via **Supabase Realtime** (foreground) and **Expo Push Notification** (background).
3. **Dialing**: The mobile app invokes the native phone dialer (`tel:` scheme).
4. **Live Synchronization**: As dialing commences, status updates to `dialing` with a live duration timer on desktop.
5. **Mandatory Disposition**: When completed, the desktop interface automatically pops open the **Mandatory Disposition Modal** (Connected, Interested, Converted, Busy, Follow-up date/time, Notes).
6. **Mobile Protection**: The mobile app intentionally does **not** have a manual outbound call button on customer screens in standard browsing mode; calling is orchestrated centrally from the desktop.

---

## 📲 Mobile Dialer Device Setup

### Android Development Build (Direct Calling)
On Android, you can either:
- **Option A (Default Expo Go / Standard)**: Opens the native phone app with the number prefilled via `tel:`.
- **Option B (Direct Call Build)**: Using the included permission in `app.json`:
  ```json
  "permissions": ["android.permission.CALL_PHONE", "android.permission.POST_NOTIFICATIONS"]
  ```
  Run:
  ```bash
  npx expo run:android
  ```
  This allows placing calls directly from the app without pressing the green dial button twice.

### iOS Limitation Notice ⚠️
Apple iOS security sandboxing strictly **prohibits** third-party apps from dialing phone numbers without explicit user confirmation. When an outbound call request arrives on iOS:
1. The app receives the push notification or Realtime event.
2. The incoming call overlay displays the customer's business name and number.
3. Tapping **Call Now** triggers the iOS native system prompt (`Call +91...`), requiring **one confirmation tap** from the agent. This is an OS-level security constraint on all iOS devices.

---

## 👥 Demo Logins & Testing Roles

You can test permissions and RLS filtering directly using the perspective switcher in the left sidebar or the login page:

| Name | Role | Email | Assigned Leads | Access Level |
| :--- | :--- | :--- | :--- | :--- |
| **Vikram Malhotra** | Admin | `admin@resonira.com` | 20 (All company leads) | Full system access, team scoreboard, plan management, import rollback |
| **Priya Sharma** | Agent | `priya@resonira.com` | 10 leads (North & West regions) | Own queue, own calls, own follow-ups |
| **Rahul Verma** | Agent | `rahul@resonira.com` | 10 leads (South & East regions) | Own queue, own calls, own follow-ups |

---

## 🗂️ Project Directory Structure

```
CRM/
├── app/
│   ├── (auth)/login.tsx          # Resonira Technologies sign-in with instant demo pills
│   ├── customers/index.tsx       # Desktop split-view & mobile stack directory
│   ├── follow-ups/index.tsx      # Today's & overdue follow-up queues with 1-click call
│   ├── plans/index.tsx           # B2B software & services plans catalog
│   ├── dialer/index.tsx          # Mobile device pairing screen & status
│   ├── import/index.tsx          # Flexible Excel/CSV import engine & batch rollback
│   ├── _layout.tsx               # Providers (Auth, TanStack Query, Toast)
│   └── index.tsx                 # Main workstation shell & modal orchestrator
├── components/
│   ├── ui/                       # Button, Badge, Input, Card, Modal, Skeleton, Toast
│   ├── layout/ResponsiveShell.tsx# Adaptive desktop sidebar vs mobile bottom tabs
│   ├── customers/                # CustomerCard, CustomerDetailPanel, CustomerFormModal
│   └── calls/                    # ActiveCallModal, DispositionModal, IncomingCallOverlay
├── features/
│   ├── auth/AuthContext.tsx      # Supabase Auth + Role-Based Access Control
│   ├── calling/useCallRequest.ts # Remote call trigger, Realtime sync, dialer listener
│   ├── customers/                # useCustomers, useCustomerDetail hooks
│   └── dashboard/DashboardView.tsx # Analytics KPI cards & agent scoreboard
├── lib/
│   ├── import/                   # Column synonyms, fuzzy matcher, phoneCleaner
│   ├── supabase/client.ts        # Supabase client initialization
│   ├── supabase/types.ts         # Full TypeScript database schema interfaces
│   └── supabase/mock-data.ts     # Offline fallback seed dataset
└── supabase/
    ├── migrations/               # DDL migrations & RLS policies
    ├── functions/                # Push notification edge function
    └── seed.sql                  # 20 realistic Indian B2B customer leads
```
# CRM
