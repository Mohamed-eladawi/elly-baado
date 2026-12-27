-- Appointments, papers, opening hours, running late, sending someone to another
-- office, and the page of all offices. Run once, after setup.sql, in the SQL editor.
-- It adds to what is there: no place, ticket or account is deleted.
begin;

alter table public.places
  add column kind text not null default 'queue' check (kind in ('queue', 'booking')),
  add column hours jsonb,
  add column services jsonb not null default '[]' check (jsonb_typeof(services) = 'array' and length(services::text) < 20000),
  add column help text check (char_length(help) <= 20),   -- null: no help button. Empty: no number yet.
  add column listed boolean not null default true,
  -- Only people with a confirmed email here may take a number or book. Null: anyone.
  add column email_domain text check (email_domain ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$' and length(email_domain) <= 100);
alter table public.tickets
  add column service text check (char_length(service) <= 40),
  add column hold_until timestamptz,
  add column delayed boolean not null default false,
  add column moved_in boolean not null default false,
  add column holder bytea;   -- a fingerprint of the account, so one person holds one number. Goes with the name.
alter table public.tickets drop constraint tickets_status_check;
alter table public.tickets add constraint tickets_status_check check (status in ('waiting', 'called', 'done', 'missed', 'left', 'moved'));

create or replace function private.forget_name() returns trigger
language plpgsql set search_path = '' as $$ begin new.person := null; new.holder := null; return new; end $$;
drop trigger forget_name on public.tickets;
create trigger forget_name before update on public.tickets for each row when (new.status in ('done', 'left', 'moved')) execute function private.forget_name();

-- One page that lists all of an owner's places.
create table public.groups (
  id bigint generated always as identity primary key,
  code text not null unique,
  owner uuid not null unique references auth.users on delete cascade,
  name text not null check (char_length(name) between 1 and 60)
);
-- An appointment. Nobody is asked why they come, and the name goes when it is over.
-- closed: the staff are not available then. left: the person cancelled it themselves.
create table public.bookings (
  id bigint generated always as identity primary key,
  place_id bigint not null references public.places on delete cascade,
  starts_at timestamptz not null,
  secret uuid not null unique default gen_random_uuid(),
  label text not null default '',
  person text check (char_length(person) <= 30),
  holder bytea,
  status text not null default 'booked' check (status in ('booked', 'done', 'missed', 'cancelled', 'left', 'closed')),
  made_at timestamptz not null default now()
);
create unique index one_person_each on public.bookings (place_id, starts_at) where status in ('booked', 'closed');
create index on public.bookings (place_id, starts_at);
create trigger forget_name before update on public.bookings for each row when (new.status <> 'booked') execute function private.forget_name();
create table private.booking_watchers (
  booking_id bigint primary key references public.bookings on delete cascade,
  endpoint text not null, p256dh text not null, auth text not null,
  lang text not null check (lang in ('ar', 'en')),
  told_at timestamptz, cancel_told_at timestamptz
);
-- A place of another owner can be on the page too, once the page's owner accepts it. That
-- owner sees its numbers only, never its desk. This suits a doctor with their own account.
alter table public.places add column group_id bigint references public.groups on delete set null, add column group_ok boolean not null default false;
create index on public.places (group_id);
alter table public.groups enable row level security;
alter table public.bookings enable row level security;
alter table private.booking_watchers enable row level security;
revoke all on public.groups, public.bookings from anon, authenticated;
revoke all on private.booking_watchers from public, anon, authenticated;

-- ---- The same rules as web/js/services.js. All places are in Egypt's time. ----

create function private.good_hours(h jsonb, need_every boolean) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(h->'days') = 'array' and jsonb_array_length(h->'days') between 1 and 7
    and not exists (select 1 from jsonb_array_elements(h->'days') d where d::text !~ '^[0-6]$')
    and h->>'from' ~ '^\d{1,4}$' and h->>'to' ~ '^\d{1,4}$' and h->>'every' ~ '^\d{1,3}$'
    and (h->>'from')::integer < (h->>'to')::integer and (h->>'to')::integer <= 1440
    and (not need_every or ((h->>'every')::integer between 10 and 240 and (h->>'to')::integer - (h->>'from')::integer >= (h->>'every')::integer)), false);
$$;

create function private.is_open(p public.places) returns boolean
language sql stable set search_path = '' as $$
  select p.open and (p.hours is null or p.kind = 'booking' or (p.hours->'days' @> to_jsonb(extract(dow from c.t)::integer)
    and extract(hour from c.t) * 60 + extract(minute from c.t) >= (p.hours->>'from')::integer and extract(hour from c.t) * 60 + extract(minute from c.t) < (p.hours->>'to')::integer))
  from (select now() at time zone 'Africa/Cairo' as t) c;
$$;

create function private.free_slots(p public.places) returns setof timestamptz
language sql stable set search_path = '' as $$
  select s.at from (
    select (((now() at time zone 'Africa/Cairo')::date + d)::timestamp + make_interval(mins => m)) at time zone 'Africa/Cairo' as at
    from generate_series(0, 13) d, generate_series((p.hours->>'from')::integer, (p.hours->>'to')::integer - (p.hours->>'every')::integer, (p.hours->>'every')::integer) m
    where p.hours->'days' @> to_jsonb(extract(dow from (now() at time zone 'Africa/Cairo')::date + d)::integer)) s
  where p.kind = 'booking' and p.open and s.at > now()
    and not exists (select 1 from public.bookings b where b.place_id = p.id and b.starts_at = s.at and b.status in ('booked', 'closed'))
  order by s.at;
$$;
create function private.slots_json(p public.places) returns jsonb
language sql stable set search_path = '' as $$ select coalesce(jsonb_agg(private.ms(s) order by s), '[]') from private.free_slots(p) s; $$;

-- Checks the account against the place's email rule. The place never sees the email.
create function private.holder(p public.places) returns bytea
language plpgsql stable set search_path = '' as $$
begin
  if p.email_domain is null then return null; end if;
  if not exists (select 1 from auth.users where id = auth.uid() and email_confirmed_at is not null and lower(split_part(email, '@', 2)) = p.email_domain) then raise exception 'awla:email'; end if;
  return sha256(convert_to(auth.uid()::text || ':' || p.id, 'UTF8'));
end $$;

create function private.in_group(p public.places, g public.groups) returns boolean
language sql immutable set search_path = '' as $$ select p.owner = g.owner or (p.group_id = g.id and p.group_ok); $$;

create function private.new_code() returns text
language plpgsql set search_path = '' as $$
declare letters constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; made text;
begin
  loop
    select string_agg(substr(letters, 1 + floor(random() * 32)::integer, 1), '') into made from generate_series(1, 6);
    exit when not exists (select 1 from public.places where code = made) and not exists (select 1 from public.groups where code = made);
  end loop;
  return made;
end $$;

-- Only the browsers' own notification services, so this cannot be pointed at another site.
create function private.check_push(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql set search_path = '' as $$
begin
  if p_endpoint is null or p_p256dh is null or p_auth is null
    or length(p_endpoint) > 1000 or p_endpoint !~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/'
    or p_p256dh !~ '^[A-Za-z0-9_-]{80,100}$' or p_auth !~ '^[A-Za-z0-9_-]{16,40}$' then raise exception 'awla:notify'; end if;
end $$;

-- ---- For the owner ----

drop function public.create_place(text, text[], integer[]);
create function public.create_place(p_name text, p_lines text[], p_scores integer[], p_kind text default 'queue') returns text
language plpgsql security definer set search_path = '' as $$
declare made text;
begin
  if auth.uid() is null then raise exception 'awla:signin'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));
  if (select count(*) from public.places where owner = auth.uid()) >= 20 then raise exception 'awla:places'; end if;
  if exists (select 1 from unnest(p_lines) line where line is null or char_length(line) not between 1 and 24) then raise exception 'awla:names'; end if;
  made := private.new_code();
  insert into public.places (code, owner, name, lines, scores, kind, hours) values (made, auth.uid(), trim(p_name), p_lines, p_scores, p_kind,
    case when p_kind = 'booking' then '{"days":[0,1,2,3,4],"from":540,"to":900,"every":45}'::jsonb end);
  return made;
end $$;

create or replace function public.my_places() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('code', code, 'name', name, 'kind', kind, 'waiting',
    case when kind = 'booking' then (select count(*) from public.bookings b where b.place_id = p.id and b.status = 'booked' and b.starts_at > now()) else private.waiting(p) end) order by id), '[]')
  from public.places p where owner = (select auth.uid());
$$;

create function public.set_details(p_code text, p_hours jsonb, p_services jsonb, p_help text, p_listed boolean, p_domain text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.places;
begin
  p := private.own_place(p_code);
  if (p.kind = 'booking' or p_hours is not null) and not private.good_hours(p_hours, p.kind = 'booking') then raise exception 'awla:hours'; end if;
  if jsonb_typeof(p_services) <> 'array' or jsonb_array_length(p_services) > 12 or exists (select 1 from jsonb_array_elements(p_services) s
    where char_length(coalesce(s->>'name', '')) not between 1 and 40 or jsonb_typeof(s->'papers') is distinct from 'array' or jsonb_array_length(s->'papers') > 12) then raise exception 'awla:other'; end if;
  if p_domain !~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$' or length(p_domain) > 100 then raise exception 'awla:domain'; end if;
  update public.places set hours = p_hours, services = p_services, help = trim(p_help), listed = p_listed, email_domain = p_domain where id = p.id;
end $$;

create function public.my_group() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('code', code, 'name', name) from public.groups where owner = (select auth.uid())), 'null');
$$;
create function public.set_group(p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'awla:signin'; end if;
  insert into public.groups (code, owner, name) values (private.new_code(), auth.uid(), trim(p_name)) on conflict (owner) do update set name = excluded.name;
  return public.my_group();
end $$;

-- Asks to be on another owner's page. An empty code leaves it.
create function public.ask_group(p_code text, p_group text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.places; g public.groups;
begin
  p := private.own_place(p_code);
  if p_group is null or p_group = '' then update public.places set group_id = null, group_ok = false where id = p.id; return; end if;
  select * into g from public.groups where code = upper(trim(p_group)) and owner <> p.owner;
  if not found then raise exception 'awla:missing'; end if;
  if (select count(*) from public.places where group_id = g.id) >= 50 then raise exception 'awla:busy'; end if;
  update public.places set group_id = g.id, group_ok = false where id = p.id;
end $$;
create function public.answer_group(p_code text, p_yes boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.places p set group_ok = p_yes, group_id = case when p_yes then p.group_id end from public.groups g where p.code = p_code and g.id = p.group_id and g.owner = auth.uid();
  if not found then raise exception 'awla:missing'; end if;
end $$;

-- The last 30 days of each office, in numbers only.
create function public.group_report() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(case when p.owner <> (select auth.uid()) and not p.group_ok then jsonb_build_object('code', p.code, 'name', p.name, 'asks', true)
    when p.kind = 'booking' then jsonb_build_object('code', p.code, 'name', p.name, 'kind', p.kind, 'mine', p.owner = (select auth.uid()), 'open', p.open, 'average', null, 'stars', null, 'rated', 0,
      'waiting', (select count(*) from public.bookings where place_id = p.id and status = 'booked' and starts_at > now()),
      'people', (select count(*) from public.bookings where place_id = p.id and status in ('booked', 'done', 'missed') and starts_at between now() - interval '30 days' and now()),
      'absent', (select count(*) from public.bookings where place_id = p.id and status = 'missed' and starts_at > now() - interval '30 days'))
    else (select jsonb_build_object('code', p.code, 'name', p.name, 'kind', p.kind, 'mine', p.owner = (select auth.uid()), 'open', private.is_open(p), 'waiting', private.waiting(p), 'people', count(*),
      'average', avg(extract(epoch from called_at - joined_at) / 60) filter (where not moved_in), 'stars', avg(stars) filter (where not moved_in), 'rated', count(stars) filter (where not moved_in), 'absent', count(*) filter (where status = 'missed' and not moved_in))
      from public.tickets where place_id = p.id and joined_at > now() - interval '30 days') end order by p.id), '[]')
  from public.places p where p.owner = (select auth.uid()) or p.group_id = (select id from public.groups where owner = (select auth.uid()));
$$;

create or replace function public.place_history(p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.places;
begin
  select * into p from public.places where code = p_code and owner = auth.uid();
  if not found then raise exception 'awla:missing'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('day', day, 'number', number, 'kind', kind, 'urgency', urgency, 'status', status, 'counter', counter, 'by_desk', by_desk, 'stars', stars, 'moved', moved_in,
      'joined', private.ms(joined_at), 'called', private.ms(called_at), 'finished', private.ms(finished_at)) order by joined_at), '[]')
    from (select * from public.tickets where place_id = p.id order by joined_at desc limit 20000) t);
end $$;

-- ---- For the staff ----

create or replace function public.staff_board(p_code text, p_key uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.places;
begin
  select * into p from public.places where code = p_code;
  if not found or not private.may_run(p, p_key) then raise exception 'awla:missing'; end if;
  return jsonb_build_object('now', private.ms(now()), 'code', p.code, 'name', p.name, 'lines', p.lines, 'scores', p.scores, 'weights', p.weights, 'open', p.open, 'owner', coalesce(p.owner = auth.uid(), false),
    'day', p.day, 'kind', p.kind, 'hours', p.hours, 'services', p.services, 'help', p.help, 'listed', p.listed, 'domain', p.email_domain, 'grouped', exists (select 1 from public.groups g where private.in_group(p, g)),
    'group', (select jsonb_build_object('name', g.name, 'code', g.code, 'ok', p.group_ok, 'own', g.owner = p.owner) from public.groups g where g.owner = p.owner or g.id = p.group_id order by g.owner = p.owner desc limit 1),
    'others', (select coalesce(jsonb_agg(jsonb_build_object('code', o.code, 'name', o.name) order by o.id), '[]') from public.places o where o.owner = p.owner and o.id <> p.id and o.kind = 'queue' and private.is_open(o)),
    'watched', exists (select 1 from private.watchers w join public.tickets x on x.id = w.ticket_id where x.place_id = p.id and x.day = p.day and x.status in ('waiting', 'called'))
      or exists (select 1 from private.booking_watchers w join public.bookings b on b.id = w.booking_id where b.place_id = p.id and b.starts_at > now()),
    'joined', p.last_number,
    'average', (select avg(extract(epoch from called_at - joined_at) / 60) from public.tickets where place_id = p.id and day = p.day and called_at is not null and not moved_in),
    'served', (select count(*) from public.tickets where place_id = p.id and day = p.day and status = 'done'),
    'tickets', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'number', number, 'person', person, 'kind', kind, 'asked', asked, 'asked_at', private.ms(asked_at), 'urgency', urgency, 'status', status,
        'counter', counter, 'joined', private.ms(joined_at), 'called', private.ms(called_at), 'finished', private.ms(finished_at), 'service', service, 'hold', private.ms(hold_until)) order by number), '[]')
      from public.tickets where place_id = p.id and day = p.day and (status in ('waiting', 'called', 'missed') or number > p.last_number - 30)))
    || case when p.kind = 'booking' then jsonb_build_object('slots', private.slots_json(p),
      'bookings', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'at', private.ms(starts_at), 'label', label, 'person', person, 'status', status) order by starts_at), '[]') from public.bookings
        where place_id = p.id and status in ('booked', 'done', 'missed', 'closed') and starts_at >= (now() at time zone 'Africa/Cairo')::date::timestamp at time zone 'Africa/Cairo')) else '{}'::jsonb end;
end $$;

create or replace function public.call_next(p_code text, p_counter integer, p_key uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare p public.places; called integer;
begin
  p := private.desk_place(p_code, p_key);
  update public.tickets set status = 'done', finished_at = now()
    where place_id = p.id and day = p.day and status = 'called' and counter = p_counter;
  update public.tickets set status = 'called', counter = p_counter, called_at = now()
    where id = (select t.id from public.tickets t where t.place_id = p.id and t.day = p.day and t.status = 'waiting' and (t.hold_until is null or t.hold_until <= now())
      order by private.score(t, p, now()) desc, t.joined_at, t.number limit 1)
    returning number into called;
  return called;
end $$;

-- Sends the person at the counter to another office of the same owner. They keep the time
-- they waited, and their phone follows because the new ticket takes the old one's secret.
create function public.transfer_ticket(p_id bigint, p_to text, p_key uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare t public.tickets; target public.places; made public.tickets;
begin
  t := private.desk_ticket(p_id, p_key);
  if t.status <> 'called' then raise exception 'awla:changed'; end if;
  select o.* into target from public.places o join public.places p on p.id = t.place_id where o.code = p_to and o.owner = p.owner and o.id <> p.id and o.kind = 'queue';
  if not found then raise exception 'awla:missing'; end if;
  if not private.is_open(target) then raise exception 'awla:closed'; end if;
  select * into target from public.places where id = target.id for update;
  made := private.add_ticket(target, 'regular', null, 2, t.by_desk, t.person);
  update public.tickets set status = 'moved', finished_at = now(), secret = gen_random_uuid() where id = t.id;
  update public.tickets set secret = t.secret, joined_at = t.joined_at, moved_in = true where id = made.id;
  update private.watchers set ticket_id = made.id, near_at = null, called_at = null where ticket_id = t.id;
  return made.number;
end $$;

create function public.set_booking(p_id bigint, p_status text, p_key uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; p public.places;
begin
  select * into b from public.bookings where id = p_id for update;
  select * into p from public.places where id = b.place_id;
  if p.id is null or not private.may_run(p, p_key) then raise exception 'awla:missing'; end if;
  if b.status <> 'booked' or p_status is null or p_status not in ('done', 'missed', 'cancelled') or (p_status <> 'cancelled' and b.starts_at > now()) then raise exception 'awla:changed'; end if;
  update public.bookings set status = p_status where id = p_id;
end $$;

create function public.close_slot(p_code text, p_at bigint, p_closed boolean, p_key uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.places; at_ timestamptz := to_timestamp(p_at / 1000.0);
begin
  p := private.desk_place(p_code, p_key);
  if p_closed then
    if not exists (select 1 from private.free_slots(p) s where s = at_) then raise exception 'awla:taken'; end if;
    insert into public.bookings (place_id, starts_at, status) values (p.id, at_, 'closed');
  else
    delete from public.bookings where place_id = p.id and starts_at = at_ and status = 'closed';
  end if;
end $$;

-- ---- For everyone with the code ----

drop function public.join_queue(text, text, text);
create function public.join_queue(p_code text, p_asked text, p_name text default null, p_service text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare p public.places; t public.tickets; who bytea;
begin
  select * into p from public.places where code = p_code for update;
  if not found then raise exception 'awla:missing'; end if;
  if p.kind = 'booking' or not private.is_open(p) then raise exception 'awla:closed'; end if;
  who := private.holder(p);
  if who is not null and exists (select 1 from public.tickets where place_id = p.id and day = p.day and holder = who and status in ('waiting', 'called')) then raise exception 'awla:already'; end if;
  -- Stops a script from filling the line.
  if (select count(*) from public.tickets where place_id = p.id and joined_at > now() - interval '1 minute') >= 30 then raise exception 'awla:busy'; end if;
  -- People can ask for a more urgent line, but only the staff can put them in it.
  t := private.add_ticket(p, 'regular', nullif(p_asked, 'regular'), 2, false, p_name);
  update public.tickets set holder = who, service = (select s->>'name' from jsonb_array_elements(p.services) s where s->>'name' = p_service limit 1) where id = t.id;
  return t.secret;
end $$;

create or replace function public.my_ticket(p_secret uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t public.tickets; p public.places; mine double precision; ahead integer; served integer; minutes double precision; desks integer;
begin
  select * into t from public.tickets where secret = p_secret;
  if not found then raise exception 'awla:missing'; end if;
  select * into p from public.places where id = t.place_id;
  mine := private.score(t, p, now());
  select count(*) into ahead from public.tickets o where o.place_id = p.id and o.day = t.day and o.status = 'waiting' and o.id <> t.id and (o.hold_until is null or o.hold_until <= now())
    and (-private.score(o, p, now()), o.joined_at, o.number) < (-mine, t.joined_at, t.number);
  select count(*), avg(extract(epoch from finished_at - called_at) / 60) into served, minutes
    from (select * from public.tickets where place_id = p.id and day = t.day and status = 'done' order by finished_at desc limit 20) d;
  select count(distinct counter) into desks from public.tickets where place_id = p.id and day = t.day and called_at > now() - interval '1 hour';
  return jsonb_build_object('now', private.ms(now()), 'code', p.code, 'name', p.name, 'lines', p.lines, 'scores', p.scores, 'weights', p.weights, 'services', p.services, 'number', t.number, 'kind', t.kind, 'asked', t.asked, 'asked_at', private.ms(t.asked_at),
    'urgency', t.urgency, 'status', t.status, 'counter', t.counter, 'joined', private.ms(t.joined_at), 'ahead', ahead, 'service', t.service, 'hold', private.ms(t.hold_until), 'delayed', t.delayed, 'moved', t.moved_in,
    'estimate', case when served >= 3 then ceil(minutes * (ahead + 1) / greatest(1, desks)) end);
end $$;

-- Late by a few minutes: others go first until then. Once for each number. 0 means "I am here".
create function public.delay_ticket(p_secret uuid, p_minutes integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_minutes > 0 then
    update public.tickets set hold_until = now() + make_interval(mins => least(p_minutes, 10)), delayed = true where secret = p_secret and status = 'waiting' and not delayed;
  else
    update public.tickets set hold_until = null where secret = p_secret and status = 'waiting';
  end if;
  if not found then raise exception 'awla:delayed'; end if;
end $$;

create or replace function public.hall_screen(p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.places;
begin
  select * into p from public.places where code = p_code;
  if not found then raise exception 'awla:missing'; end if;
  return jsonb_build_object('now', private.ms(now()), 'code', p.code, 'name', p.name, 'lines', p.lines, 'open', private.is_open(p), 'waiting', private.waiting(p), 'kind', p.kind, 'hours', p.hours, 'services', p.services, 'help', p.help, 'domain', p.email_domain,
    'called', (select coalesce(jsonb_agg(jsonb_build_object('number', number, 'counter', counter, 'kind', kind, 'at', private.ms(called_at)) order by called_at desc), '[]')
      from (select * from public.tickets where place_id = p.id and day = p.day and status = 'called' order by called_at desc limit 8) c),
    'next', (select coalesce(jsonb_agg(jsonb_build_object('number', number, 'kind', kind) order by place), '[]')
      from (select t.number, t.kind, row_number() over (order by private.score(t, p, now()) desc, t.joined_at, t.number) as place
        from public.tickets t where t.place_id = p.id and t.day = p.day and t.status = 'waiting' and (t.hold_until is null or t.hold_until <= now()) order by place limit 5) n));
end $$;

create function public.wait_by_hour(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('hour', hour, 'people', people, 'days', days, 'wait', wait)), '[]') from (
    select extract(hour from t.joined_at at time zone 'Africa/Cairo')::integer as hour, count(*) as people, count(distinct (t.joined_at at time zone 'Africa/Cairo')::date) as days, avg(extract(epoch from t.called_at - t.joined_at) / 60) as wait
    from public.tickets t join public.places p on p.id = t.place_id where p.code = p_code and t.day < p.day and t.called_at is not null and not t.moved_in and t.joined_at > now() - interval '30 days' group by 1) h;
$$;

create function public.group_board(p_group text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare g public.groups;
begin
  select * into g from public.groups where code = p_group;
  if not found then raise exception 'awla:missing'; end if;
  return jsonb_build_object('now', private.ms(now()), 'name', g.name, 'places', (select coalesce(jsonb_agg(jsonb_build_object('code', p.code, 'name', p.name, 'kind', p.kind, 'open', private.is_open(p), 'hours', p.hours,
    'waiting', private.waiting(p), 'free', (select private.ms(min(s)) from private.free_slots(p) s)) order by p.id), '[]') from public.places p where private.in_group(p, g) and p.listed));
end $$;

create function public.free_slots(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$ select private.slots_json(p) from public.places p where code = p_code; $$;

create function public.book_slot(p_code text, p_at bigint, p_name text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare p public.places; made uuid; who bytea; at_ timestamptz := to_timestamp(p_at / 1000.0);
begin
  select * into p from public.places where code = p_code for update;
  if not found then raise exception 'awla:missing'; end if;
  if p.kind <> 'booking' or not p.open then raise exception 'awla:closed'; end if;
  who := private.holder(p);
  if who is not null and exists (select 1 from public.bookings where place_id = p.id and holder = who and status = 'booked' and starts_at > now()) then raise exception 'awla:already'; end if;
  -- Slows down a script that tries to take every appointment.
  if (select count(*) from public.bookings where place_id = p.id and status <> 'closed' and made_at > now() - interval '1 minute') >= 5 then raise exception 'awla:busy'; end if;
  if not exists (select 1 from private.free_slots(p) s where s = at_) then raise exception 'awla:taken'; end if;
  insert into public.bookings (place_id, starts_at, label, person, holder) values (p.id, at_, (1000 + floor(random() * 9000))::integer::text, nullif(left(trim(p_name), 30), ''), who) returning secret into made;
  return made;
end $$;

create function public.my_booking(p_secret uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare b public.bookings; p public.places;
begin
  select * into b from public.bookings where secret = p_secret;
  if not found then raise exception 'awla:missing'; end if;
  select * into p from public.places where id = b.place_id;
  return jsonb_build_object('now', private.ms(now()), 'kind', 'booking', 'booking', true, 'code', p.code, 'name', p.name, 'help', p.help, 'every', (p.hours->>'every')::integer, 'at', private.ms(b.starts_at), 'label', b.label, 'status', b.status);
end $$;

create function public.move_booking(p_secret uuid, p_at bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; p public.places; at_ timestamptz := to_timestamp(p_at / 1000.0);
begin
  select x.* into p from public.places x join public.bookings y on y.place_id = x.id where y.secret = p_secret for update of x;
  select * into b from public.bookings where secret = p_secret for update;
  if b.id is null or b.status <> 'booked' or b.starts_at <= now() then raise exception 'awla:changed'; end if;
  if not exists (select 1 from private.free_slots(p) s where s = at_) then raise exception 'awla:taken'; end if;
  update public.bookings set starts_at = at_ where id = b.id;
  update private.booking_watchers set told_at = null where booking_id = b.id;
end $$;

create function public.cancel_booking(p_secret uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.bookings set status = 'left' where secret = p_secret and status = 'booked';
  if not found then raise exception 'awla:changed'; end if;
end $$;

create or replace function public.watch_ticket(p_secret uuid, p_endpoint text, p_p256dh text, p_auth text, p_lang text) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tickets;
begin
  select * into t from public.tickets where secret = p_secret and status = 'waiting';
  if not found then raise exception 'awla:changed'; end if;
  perform private.check_push(p_endpoint, p_p256dh, p_auth);
  insert into private.watchers (ticket_id, endpoint, p256dh, auth, lang, near_at)
    values (t.id, p_endpoint, p_p256dh, p_auth, p_lang, case when (public.my_ticket(p_secret)->>'ahead')::integer <= 2 then now() end)
    on conflict (ticket_id) do update set endpoint = excluded.endpoint, p256dh = excluded.p256dh, auth = excluded.auth, lang = excluded.lang;
end $$;
create function public.watch_booking(p_secret uuid, p_endpoint text, p_p256dh text, p_auth text, p_lang text) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.bookings;
begin
  select * into b from public.bookings where secret = p_secret and status = 'booked' and starts_at > now();
  if not found then raise exception 'awla:changed'; end if;
  perform private.check_push(p_endpoint, p_p256dh, p_auth);
  insert into private.booking_watchers (booking_id, endpoint, p256dh, auth, lang) values (b.id, p_endpoint, p_p256dh, p_auth, p_lang)
    on conflict (booking_id) do update set endpoint = excluded.endpoint, p256dh = excluded.p256dh, auth = excluded.auth, lang = excluded.lang;
end $$;

create or replace function private.due_notices() returns table (ticket_id bigint, kind text, number integer, counter smallint, ahead integer, place text, code text, endpoint text, p256dh text, auth text, lang text)
language plpgsql set search_path = '' as $$
#variable_conflict use_column
begin
  return query with due as (
    select w.ticket_id from private.watchers w join public.tickets t on t.id = w.ticket_id
      where t.status = 'called' and t.called_at > now() - interval '10 minutes' and (w.called_at is null or w.called_at < t.called_at) for update of w skip locked)
    update private.watchers w set called_at = now(), near_at = coalesce(w.near_at, now()) from due, public.tickets t, public.places p
      where w.ticket_id = due.ticket_id and t.id = w.ticket_id and p.id = t.place_id
      returning w.ticket_id, 'called'::text, t.number, t.counter, 0, p.name, p.code, w.endpoint, w.p256dh, w.auth, w.lang;
  return query with places as (
    select distinct p.id from private.watchers w join public.tickets t on t.id = w.ticket_id join public.places p on p.id = t.place_id and p.day = t.day
      where t.status = 'waiting' and w.near_at is null),
    ranked as (
      select t.id, (row_number() over (partition by p.id order by private.score(t, p, now()) desc, t.joined_at, t.number) - 1)::integer as place_ahead
        from public.tickets t join public.places p on p.id = t.place_id and p.day = t.day where t.status = 'waiting' and (t.hold_until is null or t.hold_until <= now()) and p.id in (select id from places))
    update private.watchers w set near_at = now() from ranked r, public.tickets t, public.places p
      where w.ticket_id = r.id and r.place_ahead <= 2 and w.near_at is null and t.id = w.ticket_id and p.id = t.place_id
      returning w.ticket_id, 'near'::text, t.number, t.counter, r.place_ahead, p.name, p.code, w.endpoint, w.p256dh, w.auth, w.lang;
end $$;

-- Appointments in the next hour, and ones the staff cancelled. No place name comes out:
-- a notification can be read by whoever is near the phone.
create function private.due_reminders() returns table (booking_id bigint, kind text, at_time text, code text, endpoint text, p256dh text, auth text, lang text)
language plpgsql set search_path = '' as $$
#variable_conflict use_column
begin
  return query update private.booking_watchers w set told_at = now() from public.bookings b, public.places p
    where b.id = w.booking_id and p.id = b.place_id and b.status = 'booked' and w.told_at is null and b.starts_at > now() and b.starts_at <= now() + interval '1 hour'
    returning w.booking_id, 'soon'::text, to_char(b.starts_at at time zone 'Africa/Cairo', 'FMHH12:MI'), p.code, w.endpoint, w.p256dh, w.auth, w.lang;
  return query update private.booking_watchers w set cancel_told_at = now() from public.bookings b, public.places p
    where b.id = w.booking_id and p.id = b.place_id and b.status = 'cancelled' and w.cancel_told_at is null and b.starts_at > now()
    returning w.booking_id, 'cancelled'::text, to_char(b.starts_at at time zone 'Africa/Cairo', 'FMHH12:MI'), p.code, w.endpoint, w.p256dh, w.auth, w.lang;
end $$;

revoke execute on all functions in schema private from public;
revoke execute on function public.create_place, public.set_details, public.my_group, public.set_group, public.ask_group, public.answer_group, public.group_report, public.transfer_ticket, public.set_booking, public.close_slot, public.join_queue,
  public.delay_ticket, public.wait_by_hour, public.group_board, public.free_slots, public.book_slot, public.my_booking, public.move_booking, public.cancel_booking, public.watch_booking from public, anon, authenticated;
grant execute on function public.create_place, public.set_details, public.my_group, public.set_group, public.ask_group, public.answer_group, public.group_report to authenticated;
grant execute on function public.transfer_ticket, public.set_booking, public.close_slot, public.join_queue, public.delay_ticket, public.wait_by_hour, public.group_board, public.free_slots,
  public.book_slot, public.my_booking, public.move_booking, public.cancel_booking, public.watch_booking to anon, authenticated;
commit;
