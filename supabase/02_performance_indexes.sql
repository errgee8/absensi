-- Performance indexes for high-frequency attendance, break, and staff queries
CREATE INDEX IF NOT EXISTS idx_attendance_logs_shift_date ON public.attendance_logs (shift_date);
CREATE INDEX IF NOT EXISTS idx_attendance_logs_staff_id ON public.attendance_logs (staff_id);
CREATE INDEX IF NOT EXISTS idx_attendance_logs_status ON public.attendance_logs (status);
CREATE INDEX IF NOT EXISTS idx_break_logs_attendance_id ON public.break_logs (attendance_id);
CREATE INDEX IF NOT EXISTS idx_staff_venue ON public.staff (venue);
CREATE INDEX IF NOT EXISTS idx_staff_legacy_code ON public.staff (legacy_code);
