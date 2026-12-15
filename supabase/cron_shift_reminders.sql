-- Jadwalkan pemanggilan reminder shift tiap 10 menit (Supabase pg_cron + pg_net, gratis).
-- Ganti <YOUR-DOMAIN> dengan domain produksi Vercel (tanpa https://), lalu jalankan di SQL Editor Supabase.
-- Jalankan sekali. Untuk menghapus jadwal: select cron.unschedule('shift-reminders-10min');

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'shift-reminders-10min',
  '*/10 * * * *',
  $$
  select net.http_post(
    url := 'https://absensi-jplc.vercel.app/api/cron/shift-reminders',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := '{}'::jsonb
  );
  $$
);
