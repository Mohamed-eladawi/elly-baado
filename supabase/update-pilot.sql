-- Elly Baado: staff links, working offline, notifications. Run once, after update-urgent.sql.

begin;

alter table public.tickets add column by_desk boolean, add column person text check (char_length(person) <= 30), add column stars smallint check (stars between 1 and 5);

-- A person's name is only for calling them, so it goes as soon as they are done.
create function private.forget_name() returns trigger
language plpgsql set search_path = '' as $$ begin new.person := null; return new; end $$;
create trigger forget_name before update on public.tickets for each row when (new.status in ('done', 'left')) execute function private.forget_name();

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

alter table public.staff_links enable row level security;
alter table private.watchers enable row level security;
alter table private.push_keys enable row level security;
revoke all on public.staff_links from anon, authenticated;

-- These take a staff key now, so the old versions go first.
drop function public.staff_board(text), public.call_next(text, integer), public.set_ticket(bigint, text), public.rate_ticket(bigint, text, integer), public.walk_in(text, text, integer), public.set_open(text, boolean), public.join_queue(text, text);
drop function private.own_ticket(bigint), private.add_ticket(public.places, text, text, integer);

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

create function public.walk_in(p_code text, p_kind text, p_urgency integer, p_key uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare p public.places; t public.tickets;
begin
  p := private.desk_place(p_code, p_key);
  t := private.add_ticket(p, p_kind, null, p_urgency, true, null);
  return t.number;
end $$;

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

create or replace function public.new_day(p_code text) returns void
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

create or replace function public.place_history(p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.places;
begin
  select * into p from public.places where code = p_code and owner = auth.uid();
  if not found then raise exception 'awla:missing'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('day', day, 'number', number, 'kind', kind, 'urgency', urgency, 'status', status, 'counter', counter, 'by_desk', by_desk, 'stars', stars,
      'joined', private.ms(joined_at), 'called', private.ms(called_at), 'finished', private.ms(finished_at)) order by joined_at), '[]')
    from (select * from public.tickets where place_id = p.id order by joined_at desc limit 20000) t);
end $$;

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

-- One rating for each visit, on the day it ended.
create function public.rate_visit(p_secret uuid, p_stars integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.tickets set stars = p_stars where secret = p_secret and status = 'done' and stars is null and finished_at > now() - interval '1 day';
  if not found then raise exception 'awla:changed'; end if;
end $$;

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

commit;
