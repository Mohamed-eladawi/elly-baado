-- Elly Baado: urgent reports. Adds one column and one function, and updates two.
begin;
alter table public.tickets add column asked_at timestamptz;

create or replace function public.staff_board(p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.places;
begin
  select * into p from public.places where code = p_code and owner = auth.uid();
  if not found then raise exception 'awla:missing'; end if;
  return jsonb_build_object('now', private.ms(now()), 'code', p.code, 'name', p.name, 'lines', p.lines, 'scores', p.scores, 'weights', p.weights, 'open', p.open, 'joined', p.last_number,
    'average', (select avg(extract(epoch from called_at - joined_at) / 60) from public.tickets where place_id = p.id and day = p.day and called_at is not null),
    'served', (select count(*) from public.tickets where place_id = p.id and day = p.day and status = 'done'),
    'tickets', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'number', number, 'kind', kind, 'asked', asked, 'asked_at', private.ms(asked_at), 'urgency', urgency, 'status', status,
        'counter', counter, 'joined', private.ms(joined_at), 'called', private.ms(called_at), 'finished', private.ms(finished_at)) order by number), '[]')
      from public.tickets where place_id = p.id and day = p.day and (status in ('waiting', 'called', 'missed') or number > p.last_number - 30)));
end $$;

create or replace function public.my_ticket(p_secret uuid) returns jsonb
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

create or replace function public.ask_urgent(p_secret uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.tickets set asked = 'emergency', asked_at = now()
    where secret = p_secret and status = 'waiting' and urgency < 5 and asked is null and (asked_at is null or asked_at < now() - interval '5 minutes');
  if not found then raise exception 'awla:asked'; end if;
end $$;

revoke execute on function public.ask_urgent from public, anon, authenticated;
grant execute on function public.ask_urgent to anon, authenticated;
commit;
