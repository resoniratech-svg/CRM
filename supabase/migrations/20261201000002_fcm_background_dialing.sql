-- ==============================================================================
-- Resonira CRM: Native Android Background Service & FCM Token Registration
-- ==============================================================================

ALTER TABLE public.devices
    ADD COLUMN IF NOT EXISTS fcm_token TEXT,
    ADD COLUMN IF NOT EXISTS device_manufacturer TEXT;

CREATE INDEX IF NOT EXISTS idx_devices_fcm_token ON public.devices(fcm_token);
