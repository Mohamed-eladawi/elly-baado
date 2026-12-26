-- Run once in the SQL editor of the Supabase project.
-- Everyone can read and write only their own rows.

create table public.challenge_results (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  scenario text not null check (scenario in ('normal', 'hospital', 'bank', 'broken')),
  seed bigint not null check (seed between 0 and 4294967295),
  score integer not null check (score >= 0),
  smart_score integer not null check (smart_score >= 0),
  created_at timestamptz not null default now()
);
create index on public.challenge_results (user_id, created_at desc);

create table public.saved_settings (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  settings jsonb not null check (jsonb_typeof(settings) = 'object' and length(settings::text) < 2000),
  updated_at timestamptz not null default now()
);

alter table public.challenge_results enable row level security;
alter table public.saved_settings enable row level security;

revoke all on public.challenge_results, public.saved_settings from anon, authenticated;
grant select, insert on public.challenge_results to authenticated;
grant select, insert, update on public.saved_settings to authenticated;

create policy "read own results" on public.challenge_results
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "add own results" on public.challenge_results
  for insert to authenticated with check ((select auth.uid()) = user_id);

create policy "read own settings" on public.saved_settings
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "add own settings" on public.saved_settings
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "change own settings" on public.saved_settings
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Lets a signed-in person delete their own account and nothing else.
create function public.delete_own_account() returns void
language sql security definer set search_path = '' as
$$ delete from auth.users where id = (select auth.uid()); $$;
revoke all on function public.delete_own_account() from public, anon;
grant execute on function public.delete_own_account() to authenticated;

-- ===== Real queues =====
-- Nobody touches these tables directly. Every read and change goes through the
-- functions below, which check who is asking. A name is optional, only the
-- staff see it, and it is deleted when the visit ends. No phone numbers are kept.

create schema private;

create table public.places (
  id bigint generated always as identity primary key,
  code text not null unique,
  owner uuid not null references auth.users on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  lines text[] not null check (array_length(lines, 1) = 3),
  scores integer[] not null check (array_length(scores, 1) = 3 and 0 <= all (scores) and 10 >= all (scores)),
  -- How much urgency, each waited minute and the line's score count.
  weights double precision[] not null default '{0.5,0.3,0.2}' check (array_length(weights, 1) = 3 and 0 <= all (weights) and 1 >= all (weights)),
  open boolean not null default true,
  day integer not null default 1,
  last_number integer not null default 0
);
create index on public.places (owner);

create table public.tickets (
  id bigint generated always as identity primary key,
  place_id bigint not null references public.places on delete cascade,
  day integer not null,
  number integer not null,
  secret uuid not null unique default gen_random_uuid(),
  kind text not null check (kind in ('emergency', 'vip', 'regular')),
  asked text check (asked in ('emergency', 'vip')),
  asked_at timestamptz,
  urgency smallint not null default 2 check (urgency between 1 and 5),
  status text not null default 'waiting' check (status in ('waiting', 'called', 'done', 'missed', 'left')),
  counter smallint check (counter between 1 and 50),
  joined_at timestamptz not null default now(),
  called_at timestamptz,
  finished_at timestamptz,
  by_desk boolean,   -- added by the staff, for people without a phone
  person text check (char_length(person) <= 30),
  stars smallint check (stars between 1 and 5),
  unique (place_id, day, number)
);

-- A link that lets one member of staff run the desk without an account. Only a
-- fingerprint of its key is kept, and the owner can cancel it at any time.
create table public.staff_links (
  id bigint generated always as identity primary key,
  place_id bigint not null references public.places on delete cascade,
  name text not null check (char_length(name) between 1 and 30),
  key_hash bytea not null unique,
  created_at timestamptz not null default now()
);
create index on public.staff_links (place_id);

-- Phones that asked to be told when their turn comes. Deleted with the ticket.
create table private.watchers (
  ticket_id bigint primary key references public.tickets on delete cascade,
  endpoint text not null, p256dh text not null, auth text not null,
  lang text not null check (lang in ('ar', 'en')),
  near_at timestamptz, called_at timestamptz
);
-- The site's own keys for sending notifications. The notify function makes them.
create table private.push_keys (
  only_one boolean primary key default true check (only_one),
  public_key text not null, private_key jsonb not null
);

alter table public.places enable row level security;
alter table public.tickets enable row level security;
alter table public.staff_links enable row level security;
alter table private.watchers enable row level security;
alter table private.push_keys enable row level security;
revoke all on public.places, public.tickets, public.staff_links from anon, authenticated;

-- A person's name is only for calling them, so it goes as soon as they are done.
create function private.forget_name() returns trigger
language plpgsql set search_path = '' as $$ begin new.person := null; return new; end $$;
create trigger forget_name before update on public.tickets for each row when (new.status in ('done', 'left')) execute function private.forget_name();

-- The same score as SQ.explain in web/js/engine.js, with the place's own weights.
-- Urgency 5 always goes first: nobody waits long enough to reach 1000.
create function private.score(t public.tickets, p public.places, at timestamptz) returns double precision
language sql stable set search_path = '' as $$
  select case when t.urgency = 5 then 1000 else 0 end + t.urgency * p.weights[1] + w.m * p.weights[2] + p.scores[array_position(array['emergency', 'vip', 'regular'], t.kind)] * p.weights[3] + greatest(0, w.m - 25) * 0.5
  from (select extract(epoch from at - t.joined_at)::double precision / 60 as m) w;
$$;

create function private.ms(at timestamptz) returns bigint
language sql immutable set search_path = '' as $$ select (extract(epoch from at) * 1000)::bigint; $$;

create function private.waiting(p public.places) returns integer
language sql stable set search_path = '' as $$
  select count(*)::integer from public.tickets where place_id = p.id and day = p.day and status = 'waiting';
$$;

-- The owner, or someone holding a staff link for this place.
create function private.may_run(p public.places, p_key uuid) returns boolean
language sql stable set search_path = '' as $$
  select coalesce(p.owner = auth.uid(), false)
    or exists (select 1 from public.staff_links where place_id = p.id and key_hash = sha256(convert_to(p_key::text, 'UTF8')));
$$;

create function private.desk_place(p_code text, p_key uuid) returns public.places
language plpgsql set search_path = '' as $$
declare p public.places;
begin
  select * into p from public.places where code = p_code for update;
  if not found or not private.may_run(p, p_key) then raise exception 'awla:missing'; end if;
  return p;
end $$;

-- The caller's own place, locked so two counters can never call the same person.
create function private.own_place(p_code text) returns public.places
language plpgsql set search_path = '' as $$
declare p public.places;
begin
  select * into p from public.places where code = p_code and owner = auth.uid() for update;
  if not found then raise exception 'awla:missing'; end if;
  return p;
end $$;

create function private.desk_ticket(p_id bigint, p_key uuid) returns public.tickets
language plpgsql set search_path = '' as $$
declare t public.tickets; p public.places;
begin
  select * into t from public.tickets where id = p_id for update;
  select * into p from public.places where id = t.place_id;
  if p.id is null or not private.may_run(p, p_key) then raise exception 'awla:missing'; end if;
  return t;
end $$;

create function private.add_ticket(p public.places, p_kind text, p_asked text, p_urgency integer, p_by_desk boolean, p_person text) returns public.tickets
language plpgsql set search_path = '' as $$
declare t public.tickets;
begin
  if private.waiting(p) >= 300 then raise exception 'awla:full'; end if;
  update public.places set last_number = last_number + 1 where id = p.id returning * into p;
  insert into public.tickets (place_id, day, number, kind, asked, urgency, by_desk, person)
    values (p.id, p.day, p.last_number, p_kind, p_asked, p_urgency, p_by_desk, nullif(left(trim(p_person), 30), '')) returning * into t;
  return t;
end $$;

-- ---- For the staff, signed in ----

create function public.create_place(p_name text, p_lines text[], p_scores integer[]) returns text
language plpgsql security definer set search_path = '' as $$
declare
  letters constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  made text;
begin
  if auth.uid() is null then raise exception 'awla:signin'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));
  if (select count(*) from public.places where owner = auth.uid()) >= 5 then raise exception 'awla:places'; end if;
  if exists (select 1 from unnest(p_lines) line where line is null or char_length(line) not between 1 and 24) then raise exception 'awla:names'; end if;
  loop
    select string_agg(substr(letters, 1 + floor(random() * 32)::integer, 1), '') into made from generate_series(1, 6);
    exit when not exists (select 1 from public.places where code = made);
  end loop;
  insert into public.places (code, owner, name, lines, scores) values (made, auth.uid(), trim(p_name), p_lines, p_scores);
  return made;
end $$;

create function public.my_places() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('code', code, 'name', name, 'waiting', private.waiting(p)) order by id), '[]')
  from public.places p where owner = (select auth.uid());
$$;

create function public.staff_board(p_code text, p_key uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.places;
begin
  select * into p from public.places where code = p_code;
  if not found or not private.may_run(p, p_key) then raise exception 'awla:missing'; end if;
  return jsonb_build_object('now', private.ms(now()), 'code', p.code, 'name', p.name, 'lines', p.lines, 'scores', p.scores, 'weights', p.weights, 'open', p.open, 'owner', coalesce(p.owner = auth.uid(), false),
    'watched', exists (select 1 from private.watchers w join public.tickets x on x.id = w.ticket_id where x.place_id = p.id and x.day = p.day and x.status in ('waiting', 'called')),
    'joined', p.last_number,
    'average', (select avg(extract(epoch from called_at - joined_at) / 60) from public.tickets where place_id = p.id and day = p.day and called_at is not null),
    'served', (select count(*) from public.tickets where place_id = p.id and day = p.day and status = 'done'),
    'tickets', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'number', number, 'person', person, 'kind', kind, 'asked', asked, 'asked_at', private.ms(asked_at), 'urgency', urgency, 'status', status,
        'counter', counter, 'joined', private.ms(joined_at), 'called', private.ms(called_at), 'finished', private.ms(finished_at)) order by number), '[]')
      from public.tickets where place_id = p.id and day = p.day and (status in ('waiting', 'called', 'missed') or number > p.last_number - 30)));
end $$;

create function public.call_next(p_code text, p_counter integer, p_key uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare p public.places; called integer;
begin
  p := private.desk_place(p_code, p_key);
  update public.tickets set status = 'done', finished_at = now()
    where place_id = p.id and day = p.day and status = 'called' and counter = p_counter;
  update public.tickets set status = 'called', counter = p_counter, called_at = now()
    where id = (select t.id from public.tickets t where t.place_id = p.id and t.day = p.day and t.status = 'waiting'
      order by private.score(t, p, now()) desc, t.joined_at, t.number limit 1)
    returning number into called;
  return called;
end $$;

-- done: served. missed: did not come. waiting: back in line, with the time already waited.
create function public.set_ticket(p_id bigint, p_status text, p_key uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tickets;
begin
  t := private.desk_ticket(p_id, p_key);
  if not ((t.status = 'called' and p_status in ('done', 'missed', 'waiting')) or (t.status = 'missed' and p_status = 'waiting')) then
    raise exception 'awla:changed';
  end if;
  if p_status = 'waiting' then
    update public.tickets set status = 'waiting', counter = null, called_at = null, finished_at = null where id = p_id;
  else
    update public.tickets set status = p_status, finished_at = now() where id = p_id;
  end if;
end $$;

create function public.rate_ticket(p_id bigint, p_kind text, p_urgency integer, p_key uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.desk_ticket(p_id, p_key);
  update public.tickets set kind = p_kind, urgency = p_urgency, asked = null where id = p_id;
end $$;

-- For people without a phone.
create function public.walk_in(p_code text, p_kind text, p_urgency integer, p_key uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare p public.places; t public.tickets;
begin
  p := private.desk_place(p_code, p_key);
  t := private.add_ticket(p, p_kind, null, p_urgency, true, null);
  return t.number;
end $$;

-- What a desk did while its connection was down. Each ticket comes with the state it
-- had before, and is left alone if another counter has changed it since. Returns
-- how many were left alone. Sending the same thing twice changes nothing.
create function public.sync_desk(p_code text, p_tickets jsonb, p_key uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare p public.places; t public.tickets; x jsonb; skipped integer := 0; called timestamptz; finished timestamptz;
begin
  p := private.desk_place(p_code, p_key);
  if jsonb_typeof(p_tickets) <> 'array' or jsonb_array_length(p_tickets) > 400 then raise exception 'awla:changed'; end if;
  for x in select value from jsonb_array_elements(p_tickets) loop
    select * into t from public.tickets where id = (x->>'id')::bigint and place_id = p.id and day = p.day for update;
    if found and t.status = x->>'status' and t.counter is not distinct from (x->>'counter')::smallint and t.urgency = (x->>'urgency')::smallint and t.kind = x->>'kind' then
      continue;
    end if;
    if not found or t.status <> x->'was'->>'status' or t.counter is distinct from (x->'was'->>'counter')::smallint
      or t.status not in ('waiting', 'called', 'missed') or x->>'status' not in ('waiting', 'called', 'done', 'missed') then
      skipped := skipped + 1;
      continue;
    end if;
    -- The device's clock is not trusted outside the time that is possible.
    called := least(now(), greatest(t.joined_at, to_timestamp((x->>'called')::double precision / 1000)));
    finished := least(now(), greatest(called, to_timestamp((x->>'finished')::double precision / 1000)));
    update public.tickets set status = x->>'status', counter = (x->>'counter')::smallint, kind = x->>'kind', urgency = (x->>'urgency')::smallint,
      asked = case when (x->>'answered')::boolean then null else asked end,
      called_at = case when x->>'status' = 'waiting' then null else coalesce(called, now()) end,
      finished_at = case when x->>'status' in ('done', 'missed') then coalesce(finished, now()) end
      where id = t.id;
  end loop;
  return skipped;
end $$;

create function public.set_open(p_code text, p_open boolean, p_key uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.places;
begin
  p := private.desk_place(p_code, p_key);
  update public.places set open = p_open where id = p.id;
end $$;

create function public.set_place(p_code text, p_name text, p_lines text[], p_weights double precision[]) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.places;
begin
  p := private.own_place(p_code);
  if exists (select 1 from unnest(p_lines) line where line is null or char_length(line) not between 1 and 24) then raise exception 'awla:names'; end if;
  update public.places set name = trim(p_name), lines = p_lines, weights = p_weights where id = p.id;
end $$;

-- Numbers start from 1 again. Days older than 90 days are deleted.
create function public.new_day(p_code text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.places;
begin
  p := private.own_place(p_code);
  update public.tickets set status = case status when 'called' then 'done' else 'left' end, finished_at = now()
    where place_id = p.id and status in ('waiting', 'called');
  update public.tickets set person = null where place_id = p.id and person is not null;
  delete from public.tickets where place_id = p.id and joined_at < now() - interval '90 days';
  update public.places set day = day + 1, last_number = 0 where id = p.id;
end $$;

create function public.place_history(p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.places;
begin
  select * into p from public.places where code = p_code and owner = auth.uid();
  if not found then raise exception 'awla:missing'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('day', day, 'number', number, 'kind', kind, 'urgency', urgency, 'status', status, 'counter', counter, 'by_desk', by_desk, 'stars', stars,
      'joined', private.ms(joined_at), 'called', private.ms(called_at), 'finished', private.ms(finished_at)) order by joined_at), '[]')
    from (select * from public.tickets where place_id = p.id order by joined_at desc limit 20000) t);
end $$;

-- Returns the key once. It cannot be read again.
create function public.add_staff(p_code text, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare p public.places; made uuid := gen_random_uuid();
begin
  p := private.own_place(p_code);
  if (select count(*) from public.staff_links where place_id = p.id) >= 10 then raise exception 'awla:staff'; end if;
  insert into public.staff_links (place_id, name, key_hash) values (p.id, trim(p_name), sha256(convert_to(made::text, 'UTF8')));
  return made;
end $$;

create function public.staff_list(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'since', private.ms(s.created_at)) order by s.id), '[]')
  from public.staff_links s join public.places p on p.id = s.place_id where p.code = p_code and p.owner = (select auth.uid());
$$;

create function public.remove_staff(p_code text, p_id bigint) returns void
language sql security definer set search_path = '' as $$
  delete from public.staff_links s using public.places p
    where s.id = p_id and p.id = s.place_id and p.code = p_code and p.owner = (select auth.uid());
$$;

create function public.delete_place(p_code text) returns void
language sql security definer set search_path = '' as $$
  delete from public.places where code = p_code and owner = (select auth.uid());
$$;

-- ---- For everyone with the code ----

create function public.join_queue(p_code text, p_asked text, p_name text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare p public.places; t public.tickets;
begin
  select * into p from public.places where code = p_code for update;
  if not found then raise exception 'awla:missing'; end if;
  if not p.open then raise exception 'awla:closed'; end if;
  -- Stops a script from filling the line.
  if (select count(*) from public.tickets where place_id = p.id and joined_at > now() - interval '1 minute') >= 30 then raise exception 'awla:busy'; end if;
  -- People can ask for a more urgent line, but only the staff can put them in it.
  t := private.add_ticket(p, 'regular', nullif(p_asked, 'regular'), 2, false, p_name);
  return t.secret;
end $$;

create function public.my_ticket(p_secret uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t public.tickets; p public.places; mine double precision; ahead integer; served integer; minutes double precision; desks integer;
begin
  select * into t from public.tickets where secret = p_secret;
  if not found then raise exception 'awla:missing'; end if;
  select * into p from public.places where id = t.place_id;
  mine := private.score(t, p, now());
  select count(*) into ahead from public.tickets o where o.place_id = p.id and o.day = t.day and o.status = 'waiting' and o.id <> t.id
    and (-private.score(o, p, now()), o.joined_at, o.number) < (-mine, t.joined_at, t.number);
  select count(*), avg(extract(epoch from finished_at - called_at) / 60) into served, minutes
    from (select * from public.tickets where place_id = p.id and day = t.day and status = 'done' order by finished_at desc limit 20) d;
  select count(distinct counter) into desks from public.tickets where place_id = p.id and day = t.day and called_at > now() - interval '1 hour';
  return jsonb_build_object('now', private.ms(now()), 'code', p.code, 'name', p.name, 'lines', p.lines, 'scores', p.scores, 'weights', p.weights, 'number', t.number, 'kind', t.kind, 'asked', t.asked, 'asked_at', private.ms(t.asked_at),
    'urgency', t.urgency, 'status', t.status, 'counter', t.counter, 'joined', private.ms(t.joined_at), 'ahead', ahead,
    'estimate', case when served >= 3 then ceil(minutes * (ahead + 1) / greatest(1, desks)) end);
end $$;

-- A customer says their case is urgent. It only tells the staff: the place in line
-- stays the same until they have looked. Once every five minutes at most.
create function public.ask_urgent(p_secret uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.tickets set asked = 'emergency', asked_at = now()
    where secret = p_secret and status = 'waiting' and urgency < 5 and asked is null and (asked_at is null or asked_at < now() - interval '5 minutes');
  if not found then raise exception 'awla:asked'; end if;
end $$;

-- What a browser needs before it can ask for notifications. Empty until they are set up.
create function public.push_key() returns text
language sql stable security definer set search_path = '' as $$ select public_key from private.push_keys; $$;

create function public.watch_ticket(p_secret uuid, p_endpoint text, p_p256dh text, p_auth text, p_lang text) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tickets;
begin
  select * into t from public.tickets where secret = p_secret and status = 'waiting';
  if not found then raise exception 'awla:changed'; end if;
  -- Only the browsers' own notification services, so this cannot be pointed at another site.
  if length(p_endpoint) > 1000 or p_endpoint !~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/'
    or p_p256dh !~ '^[A-Za-z0-9_-]{80,100}$' or p_auth !~ '^[A-Za-z0-9_-]{16,40}$' then raise exception 'awla:notify'; end if;
  insert into private.watchers (ticket_id, endpoint, p256dh, auth, lang, near_at)
    values (t.id, p_endpoint, p_p256dh, p_auth, p_lang, case when (public.my_ticket(p_secret)->>'ahead')::integer <= 2 then now() end)
    on conflict (ticket_id) do update set endpoint = excluded.endpoint, p256dh = excluded.p256dh, auth = excluded.auth, lang = excluded.lang;
end $$;

-- Who should be told something now. Marks them, so nobody is told twice. Only the
-- notify function can run this.
create function private.due_notices() returns table (ticket_id bigint, kind text, number integer, counter smallint, ahead integer, place text, code text, endpoint text, p256dh text, auth text, lang text)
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
        from public.tickets t join public.places p on p.id = t.place_id and p.day = t.day where t.status = 'waiting' and p.id in (select id from places))
    update private.watchers w set near_at = now() from ranked r, public.tickets t, public.places p
      where w.ticket_id = r.id and r.place_ahead <= 2 and w.near_at is null and t.id = w.ticket_id and p.id = t.place_id
      returning w.ticket_id, 'near'::text, t.number, t.counter, r.place_ahead, p.name, p.code, w.endpoint, w.p256dh, w.auth, w.lang;
end $$;

-- One rating for each visit, on the day it ended.
create function public.rate_visit(p_secret uuid, p_stars integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.tickets set stars = p_stars where secret = p_secret and status = 'done' and stars is null and finished_at > now() - interval '1 day';
  if not found then raise exception 'awla:changed'; end if;
end $$;

create function public.leave_queue(p_secret uuid) returns void
language sql security definer set search_path = '' as $$
  update public.tickets set status = 'left', finished_at = now() where secret = p_secret and status = 'waiting';
$$;

create function public.hall_screen(p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.places;
begin
  select * into p from public.places where code = p_code;
  if not found then raise exception 'awla:missing'; end if;
  return jsonb_build_object('code', p.code, 'name', p.name, 'lines', p.lines, 'open', p.open, 'waiting', private.waiting(p),
    'called', (select coalesce(jsonb_agg(jsonb_build_object('number', number, 'counter', counter, 'kind', kind, 'at', private.ms(called_at)) order by called_at desc), '[]')
      from (select * from public.tickets where place_id = p.id and day = p.day and status = 'called' order by called_at desc limit 8) c),
    'next', (select coalesce(jsonb_agg(jsonb_build_object('number', number, 'kind', kind) order by place), '[]')
      from (select t.number, t.kind, row_number() over (order by private.score(t, p, now()) desc, t.joined_at, t.number) as place
        from public.tickets t where t.place_id = p.id and t.day = p.day and t.status = 'waiting' order by place limit 5) n));
end $$;

-- Who may call what. New functions are open to everyone until this runs.
revoke all on schema private from public;
revoke all on all tables in schema private from public, anon, authenticated;
revoke execute on all functions in schema private from public;
revoke execute on function public.create_place, public.my_places, public.staff_board, public.call_next, public.set_ticket, public.rate_ticket, public.walk_in, public.sync_desk,
  public.set_open, public.set_place, public.new_day, public.place_history, public.delete_place, public.add_staff, public.staff_list, public.remove_staff,
  public.join_queue, public.my_ticket, public.ask_urgent, public.leave_queue, public.hall_screen, public.push_key, public.watch_ticket, public.rate_visit from public, anon, authenticated;
grant execute on function public.create_place, public.my_places, public.set_place, public.new_day, public.place_history, public.delete_place,
  public.add_staff, public.staff_list, public.remove_staff to authenticated;
-- The desk also opens with a staff link, so these check the link or the owner themselves.
grant execute on function public.staff_board, public.call_next, public.set_ticket, public.rate_ticket, public.walk_in, public.sync_desk, public.set_open to anon, authenticated;
grant execute on function public.join_queue, public.my_ticket, public.ask_urgent, public.leave_queue, public.hall_screen, public.push_key, public.watch_ticket, public.rate_visit to anon, authenticated;
