// ==============================================================================
// Resonira CRM: Database TypeScript Interfaces
// Client: Resonira Technologies (info@resonira.com | 9154289324)
// ==============================================================================

export type UserRole = 'admin' | 'agent';

export type CustomerStatus =
  | 'New'
  | 'Contacted'
  | 'Interested'
  | 'Follow-up'
  | 'Converted'
  | 'Lost';

export type RequirementPriority = 'Low' | 'Medium' | 'High' | 'Urgent';
export type RequirementStatus = 'Open' | 'In-Review' | 'Addressed' | 'Cancelled';

export type CallDisposition =
  | 'Connected'
  | 'Not Reachable'
  | 'Busy'
  | 'No Answer'
  | 'Call Back Later'
  | 'Interested'
  | 'Not Interested'
  | 'Wrong Number'
  | 'Converted';

export type CustomerPlanStatus =
  | 'Proposed'
  | 'Accepted'
  | 'Rejected'
  | 'Active'
  | 'Expired';

export type UpdateType =
  | 'note'
  | 'call'
  | 'status_change'
  | 'plan_change'
  | 'requirement_change';

export type CallRequestStatus =
  | 'pending'
  | 'dialing'
  | 'connected'
  | 'ended'
  | 'failed'
  | 'missed'
  | 'expired'
  | 'cancelled';

export type DevicePlatform = 'android' | 'ios' | 'web';

export type CallbackReminderStatus = 'scheduled' | 'completed' | 'cancelled';
export type CallbackEmailStatus = 'pending' | 'processing' | 'retry' | 'sent' | 'failed' | 'cancelled';
export type EmailEventType = 'call_summary' | 'callback_reminder';
export type CallTrackingSource = 'android_call_log' | 'telephony_offhook' | 'desktop_fallback';

export interface CallTrackingMetadata {
  callRequestId?: string | null;
  initiatedAt?: string | null;
  connectedAt?: string | null;
  endedAt?: string | null;
  connectedDurationSeconds: number;
  totalDurationSeconds?: number | null;
  trackingSource: CallTrackingSource;
}

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  avatar_url?: string | null;
  phone?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ImportBatch {
  id: string;
  uploaded_by: string;
  file_name: string;
  total_rows: number;
  imported_count: number;
  skipped_count: number;
  failed_count: number;
  created_at: string;
  // Joined fields
  uploader?: Profile | null;
}

export interface Customer {
  id: string;
  name: string;
  type_of_business?: string | null;
  business_name?: string | null;
  contact_no: string;
  primary_phone: string;
  secondary_phone?: string | null;
  email?: string | null;
  city: string;
  source: string;
  status: CustomerStatus;
  lead?: 'Hot' | 'Warm' | 'Cold' | string | null;
  lead_temperature?: 'Hot' | 'Warm' | 'Cold' | string | null;
  contacted_date?: string | null;
  remarks?: string | null;
  next_follow_up_at?: string | null;
  last_disposition?: CallDisposition | string | null;
  last_dispositions?: CallDisposition[];
  last_called_at?: string | null;
  assigned_agent_id?: string | null;
  import_batch_id?: string | null;
  tags: string[];
  created_at: string;
  updated_at: string;
  // Joined fields
  assigned_agent?: Profile | null;
  requirements?: Requirement[];
  calls?: Call[];
  plans?: CustomerPlan[];
  import_batch?: ImportBatch | null;
  customer_dispositions?: CustomerDisposition[];
}

export interface CustomerDisposition {
  id: string;
  customer_id: string;
  call_id: string;
  disposition: CallDisposition;
  created_at: string;
}

export interface EmailEvent {
  id: string;
  event_type: EmailEventType;
  call_id?: string | null;
  reminder_id?: string | null;
  customer_id: string;
  agent_id?: string | null;
  scheduled_for: string;
  status: CallbackEmailStatus;
  sender_email: string;
  primary_recipient: string;
  cc_recipient: string;
  payload: Record<string, any>;
  attempt_count: number;
  max_attempts: number;
  last_error?: string | null;
  gmail_message_id?: string | null;
  sent_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Requirement {
  id: string;
  customer_id: string;
  title: string;
  description?: string | null;
  budget?: number | null;
  priority: RequirementPriority;
  status: RequirementStatus;
  created_at: string;
  updated_at: string;
}

export interface Call {
  id: string;
  customer_id: string;
  agent_id: string;
  disposition: CallDisposition;
  dispositions?: CallDisposition[];
  notes?: string | null;
  duration_seconds: number;
  connected_duration_seconds?: number;
  total_duration_seconds?: number | null;
  initiated_at?: string | null;
  connected_at?: string | null;
  ended_at?: string | null;
  tracking_source?: CallTrackingSource | string | null;
  call_request_id?: string | null;
  follow_up_at?: string | null;
  created_at: string;
  // Joined fields
  agent?: Profile | null;
}

export interface Plan {
  id: string;
  name: string;
  description?: string | null;
  price: number;
  validity_days: number;
  is_active: boolean;
  created_at: string;
}

export interface CustomerPlan {
  id: string;
  customer_id: string;
  plan_id: string;
  customized_price: number;
  start_date: string;
  end_date?: string | null;
  status: CustomerPlanStatus;
  created_at: string;
  updated_at: string;
  // Joined fields
  plan?: Plan | null;
}

export interface CustomerUpdate {
  id: string;
  customer_id: string;
  author_id?: string | null;
  update_type: UpdateType;
  content: string;
  metadata?: Record<string, any>;
  created_at: string;
  author?: Profile | null;
}

export interface CallRequest {
  id: string;
  customer_id: string | null;
  agent_id: string;
  device_id?: string | null;
  phone_number: string;
  status: CallRequestStatus;
  error_message?: string | null;
  failure_reason?: string | null;
  triggered_at: string;
  expires_at?: string | null;
  ringing_at?: string | null;
  accepted_at?: string | null;
  connected_at?: string | null;
  ended_at?: string | null;
  duration_seconds?: number | null;
  total_duration_seconds?: number | null;
  duration_source?: CallTrackingSource | string | null;
  dial_started_at?: string | null;
  completed_at?: string | null;
  is_test?: boolean;
  customer?: Customer;
}

export interface Device {
  id: string;
  agent_id: string;
  device_name: string;
  platform: DevicePlatform;
  expo_push_token: string;
  fcm_token?: string | null;
  device_manufacturer?: string | null;
  push_subscription?: Record<string, any> | null;
  pairing_token?: string | null;
  pairing_token_expires_at?: string | null;
  selected_sim_slot?: number | null;
  selected_sim_label?: string | null;
  is_active: boolean;
  last_seen_at: string;
  registered_at: string;
}

export interface CallbackReminder {
  id: string;
  customer_id: string;
  call_id?: string | null;
  agent_id: string;
  callback_at: string;
  reminder_at: string;
  notes?: string | null;
  previous_disposition?: string | null;
  status: CallbackReminderStatus;
  email_status: CallbackEmailStatus;
  sender_email: string;
  primary_recipient: string;
  cc_recipient: string;
  attempt_count: number;
  max_attempts: number;
  last_error?: string | null;
  sent_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CallbackEmailLog {
  id: string;
  reminder_id: string;
  customer_id?: string | null;
  sender_email: string;
  primary_recipient: string;
  cc_recipient: string;
  customer_name: string;
  callback_at: string;
  scheduled_email_at: string;
  sent_at?: string | null;
  delivery_status: 'sent' | 'retry' | 'failed' | 'skipped';
  gmail_message_id?: string | null;
  error_message?: string | null;
  created_at: string;
}

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: Profile;
        Insert: Partial<Profile> & { id: string; email: string; full_name: string };
        Update: Partial<Profile>;
      };
      import_batches: {
        Row: ImportBatch;
        Insert: Omit<ImportBatch, 'id' | 'created_at'> & { id?: string };
        Update: Partial<ImportBatch>;
      };
      customers: {
        Row: Customer;
        Insert: Omit<Customer, 'id' | 'created_at' | 'updated_at'> & { id?: string };
        Update: Partial<Customer>;
      };
      requirements: {
        Row: Requirement;
        Insert: Omit<Requirement, 'id' | 'created_at' | 'updated_at'> & { id?: string };
        Update: Partial<Requirement>;
      };
      calls: {
        Row: Call;
        Insert: Omit<Call, 'id' | 'created_at'> & { id?: string };
        Update: Partial<Call>;
      };
      plans: {
        Row: Plan;
        Insert: Omit<Plan, 'id' | 'created_at'> & { id?: string };
        Update: Partial<Plan>;
      };
      customer_plans: {
        Row: CustomerPlan;
        Insert: Omit<CustomerPlan, 'id' | 'created_at' | 'updated_at'> & { id?: string };
        Update: Partial<CustomerPlan>;
      };
      updates: {
        Row: CustomerUpdate;
        Insert: Omit<CustomerUpdate, 'id' | 'created_at'> & { id?: string };
        Update: Partial<CustomerUpdate>;
      };
      call_requests: {
        Row: CallRequest;
        Insert: Omit<CallRequest, 'id' | 'triggered_at'> & { id?: string };
        Update: Partial<CallRequest>;
      };
      devices: {
        Row: Device;
        Insert: Omit<Device, 'id' | 'registered_at' | 'last_seen_at'> & { id?: string };
        Update: Partial<Device>;
      };
    };
  };
}
