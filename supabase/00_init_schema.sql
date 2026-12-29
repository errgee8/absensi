-- =========================================================================
-- STAFF PORTAL PWA — ONE-CLICK SUPABASE BOOTSTRAP SCHEMA
-- Jalankan file ini di Supabase SQL Editor untuk project KLIEN BARU.
-- Aman dijalankan ulang (idempotent: IF NOT EXISTS).
-- =========================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Staff Table
CREATE TABLE IF NOT EXISTS public.staff (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_code TEXT UNIQUE,
  name TEXT NOT NULL,
  pin TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'Staff',
  venue TEXT NOT NULL DEFAULT 'Main Outlet',
  division TEXT NOT NULL DEFAULT 'Operasional',
  department TEXT NOT NULL DEFAULT 'Operasional',
  shift_start TEXT DEFAULT '09:00',
  shift_end TEXT DEFAULT '17:00',
  standard_hours NUMERIC DEFAULT 8,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Shift Schedules Table
CREATE TABLE IF NOT EXISTS public.shift_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  venue TEXT NOT NULL,
  division TEXT NOT NULL,
  shift_number INTEGER NOT NULL DEFAULT 1,
  name TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  is_flexible_checkout BOOLEAN NOT NULL DEFAULT false,
  allows_break BOOLEAN NOT NULL DEFAULT true,
  max_break_end TEXT,
  grace_period_minutes INTEGER NOT NULL DEFAULT 10,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Attendance Logs Table
CREATE TABLE IF NOT EXISTS public.attendance_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id UUID NOT NULL REFERENCES public.staff(id) ON DELETE CASCADE,
  shift_date TEXT NOT NULL,
  check_in_time TIMESTAMPTZ,
  check_in_photo_url TEXT,
  check_in_lat NUMERIC,
  check_in_lng NUMERIC,
  check_in_accuracy NUMERIC,
  check_in_distance NUMERIC,
  check_in_network_status TEXT,
  check_in_ip TEXT,
  check_in_wifi_pass BOOLEAN,
  check_out_time TIMESTAMPTZ,
  check_out_photo_url TEXT,
  check_out_lat NUMERIC,
  check_out_lng NUMERIC,
  check_out_accuracy NUMERIC,
  check_out_distance NUMERIC,
  check_out_network_status TEXT,
  check_out_ip TEXT,
  check_out_wifi_pass BOOLEAN,
  duration_minutes INTEGER,
  status TEXT NOT NULL DEFAULT 'ON_DUTY',
  flags JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Break Logs Table
CREATE TABLE IF NOT EXISTS public.break_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  attendance_id UUID NOT NULL REFERENCES public.attendance_logs(id) ON DELETE CASCADE,
  staff_id UUID NOT NULL REFERENCES public.staff(id) ON DELETE CASCADE,
  break_start TIMESTAMPTZ,
  break_end TIMESTAMPTZ,
  break_start_photo_url TEXT,
  break_end_photo_url TEXT,
  allowed_minutes INTEGER DEFAULT 60,
  excess_minutes INTEGER DEFAULT 0,
  duration_minutes INTEGER,
  verification_method TEXT,
  status TEXT NOT NULL DEFAULT 'ON_BREAK',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. App Settings Key-Value Store (used by core + optional add-ons)
CREATE TABLE IF NOT EXISTS public.app_settings (
  key TEXT PRIMARY KEY,
  value JSONB,
  description TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. Performance Indexes
CREATE INDEX IF NOT EXISTS idx_attendance_logs_shift_date ON public.attendance_logs (shift_date);
CREATE INDEX IF NOT EXISTS idx_attendance_logs_staff_id ON public.attendance_logs (staff_id);
CREATE INDEX IF NOT EXISTS idx_attendance_logs_status ON public.attendance_logs (status);
CREATE INDEX IF NOT EXISTS idx_break_logs_attendance_id ON public.break_logs (attendance_id);
CREATE INDEX IF NOT EXISTS idx_staff_venue ON public.staff (venue);
CREATE INDEX IF NOT EXISTS idx_staff_legacy_code ON public.staff (legacy_code);

-- 7. Enable Row-Level Security (RLS)
-- Backend Express server uses SUPABASE_SERVICE_ROLE_KEY (bypasses RLS).
-- Keep anon key access minimal and private by default.
ALTER TABLE public.staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shift_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.break_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

-- 8. Private Storage Bucket for Attendance Photos
INSERT INTO storage.buckets (id, name, public)
VALUES ('attendance-photos', 'attendance-photos', false)
ON CONFLICT (id) DO NOTHING;

-- 9. Default Minimal Seed for app_settings (safe placeholders)
INSERT INTO public.app_settings (key, value, description)
VALUES
  ('geofence_radius', '75'::jsonb, 'Default geofence radius in meters'),
  ('staff_points', '[]'::jsonb, 'Staff points ledger'),
  ('leave_requests', '[]'::jsonb, 'Staff leave requests'),
  ('staff_overtime_logs', '[]'::jsonb, 'Staff overtime requests'),
  ('staff_biodata', '{}'::jsonb, 'Staff biodata map'),
  ('staff_whistleblower_reports', '[]'::jsonb, 'Anonymous whistleblower reports and 2-way chat'),
  ('push_subscriptions', '[]'::jsonb, 'Web push subscriptions'),
  ('toilet_inspections_v2', '[]'::jsonb, 'Optional Toilet QR inspection logs'),
  ('roster_weekly_data', '{}'::jsonb, 'Weekly roster data')
ON CONFLICT (key) DO NOTHING;
