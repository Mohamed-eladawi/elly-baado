-- Appointment reminders need something that runs by itself. This asks the notify
-- function every five minutes who is due. Run it after update-services.sql and after
-- deploying the new notify function. Put the project's own address in place of PROJECT.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('appointment-reminders', '*/5 * * * *', $$ select net.http_post(url := 'https://PROJECT.supabase.co/functions/v1/notify'); $$);
-- To stop it: select cron.unschedule('appointment-reminders');
