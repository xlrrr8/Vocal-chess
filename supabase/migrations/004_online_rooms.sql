-- V5 isolation: no existing V3/V4 tables or policies are changed.
-- After applying, provision the same random 64-character secret in
-- vc_online_private.config and the Cloudflare V5 Preview secret ONLINE_ROOM_SECRET.
begin;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists vc_online_private;
revoke all on schema vc_online_private from public, anon, authenticated;

create table if not exists vc_online_private.config (
  singleton boolean primary key default true check (singleton),
  signing_secret text not null check (length(signing_secret) >= 32)
);
create table if not exists vc_online_private.rooms (
  code text primary key default encode(extensions.gen_random_bytes(8), 'hex'),
  control text not null check (control in ('bullet-1','blitz-3','blitz-5','rapid-10','rapid-15','classical-30')),
  kind text not null check (kind in ('private','quick')),
  white_id uuid not null, black_id uuid,
  white_name text not null, black_name text,
  status text not null default 'waiting' check (status in ('waiting','active','finished','canceled')),
  fen text not null default 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  moves jsonb not null default '[]'::jsonb,
  turn text not null default 'w' check (turn in ('w','b')),
  revision integer not null default 0,
  white_ms bigint not null check (white_ms >= 0), black_ms bigint not null check (black_ms >= 0),
  turn_started_at timestamptz,
  result text check (result in ('1-0','0-1','1/2-1/2')), reason text,
  draw_offer text check (draw_offer in ('w','b')),
  rematch_offer text check (rematch_offer in ('w','b')),
  rematch_code text,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  check (white_id is distinct from black_id)
);
create index if not exists online_white_recent on vc_online_private.rooms(white_id, created_at desc);
create index if not exists online_black_recent on vc_online_private.rooms(black_id, created_at desc);
create index if not exists online_queue on vc_online_private.rooms(control, created_at) where status='waiting' and kind='quick';
create table if not exists vc_online_private.ratings (
  user_id uuid primary key, rating integer not null default 1200 check (rating >= 100),
  played integer not null default 0
);
alter table vc_online_private.config enable row level security;
alter table vc_online_private.rooms enable row level security;
alter table vc_online_private.ratings enable row level security;
revoke all on all tables in schema vc_online_private from public, anon, authenticated;

-- Update Elo once, atomically, only on a completed quick match.
create or replace function vc_online_private.rate_room() returns trigger
language plpgsql set search_path = pg_catalog as $$
declare a integer; b integer; delta integer; score numeric;
begin
  if old.status <> 'active' or new.status <> 'finished' or new.kind <> 'quick' then return new; end if;
  insert into vc_online_private.ratings(user_id)
    select u from unnest(array[new.white_id,new.black_id]) u order by u on conflict do nothing;
  perform user_id from vc_online_private.ratings where user_id in (new.white_id,new.black_id) order by user_id for update;
  select rating into a from vc_online_private.ratings where user_id=new.white_id;
  select rating into b from vc_online_private.ratings where user_id=new.black_id;
  score := case new.result when '1-0' then 1 when '0-1' then 0 else 0.5 end;
  delta := round(24 * (score - 1/(1+power(10::numeric,(b-a)::numeric/400))));
  update vc_online_private.ratings set rating=greatest(100,rating+case when user_id=new.white_id then delta else -delta end),played=played+1
    where user_id in (new.white_id,new.black_id);
  return new;
end $$;
drop trigger if exists rate_room on vc_online_private.rooms;
create trigger rate_room after update of status on vc_online_private.rooms for each row execute function vc_online_private.rate_room();

create or replace function vc_online_private.snapshot(r vc_online_private.rooms, u uuid) returns jsonb
language sql volatile set search_path = pg_catalog as $$
  select jsonb_build_object(
    'code',r.code,'control',r.control,'kind',r.kind,'whiteName',r.white_name,'blackName',r.black_name,
    'yourColor',case when u=r.white_id then 'w' when u=r.black_id then 'b' end,
    'status',r.status,'fen',r.fen,'moves',r.moves,'turn',r.turn,'revision',r.revision,
    'whiteMs',greatest(0,r.white_ms-case when r.status='active' and r.turn='w' then greatest(0,floor(extract(epoch from clock_timestamp()-r.turn_started_at)*1000)::bigint) else 0 end),
    'blackMs',greatest(0,r.black_ms-case when r.status='active' and r.turn='b' then greatest(0,floor(extract(epoch from clock_timestamp()-r.turn_started_at)*1000)::bigint) else 0 end),
    'result',r.result,'reason',r.reason,'drawOffer',r.draw_offer,'rematchOffer',r.rematch_offer,
    'rematchCode',case when u in (r.white_id,r.black_id) then r.rematch_code end
  )
$$;

-- Only this signed RPC is exposed; direct browser writes to rooms/clocks/results are impossible.
-- Supabase verifies the bearer JWT. Its verified auth.uid() is bound into the HMAC.
create or replace function public.vc_online_action(p_body text,p_sig text) returns jsonb
language plpgsql security definer set search_path = pg_catalog as $$
declare
  u uuid := auth.uid(); s text; p jsonb; act text; c text; tc text; nm text;
  r vc_online_private.rooms%rowtype; new_room vc_online_private.rooms%rowtype;
  side text; ms bigint; elapsed bigint; at_time timestamptz; next_result text;
  next_reason text; winner_pieces text; payload_issued bigint;
begin
  if u is null or not exists (select 1 from auth.users where id=u and email_confirmed_at is not null) then
    return jsonb_build_object('error','AUTH_REQUIRED');
  end if;
  select signing_secret into s from vc_online_private.config where singleton;
  if s is null or p_body is null or octet_length(p_body)>16384 or p_sig is null or
     p_sig !~ '^[0-9a-f]{64}$' or
     extensions.hmac(convert_to(u::text || chr(10) || p_body,'UTF8'),convert_to(s,'UTF8'),'sha256') <> decode(p_sig,'hex') then
    return jsonb_build_object('error','AUTH_REQUIRED');
  end if;
  p := p_body::jsonb; act := p->>'action'; c := p->>'code'; tc := p->>'control';
  payload_issued := (p->>'issuedAt')::bigint;
  if payload_issued is null or abs(extract(epoch from clock_timestamp())*1000-payload_issued)>60000 then
    return jsonb_build_object('error','STALE_REQUEST');
  end if;
  if act='history' then
    return jsonb_build_object('rooms',coalesce((select jsonb_agg(h.value order by h.created_at desc)
      from (select vc_online_private.snapshot(x,u) as value,x.created_at from vc_online_private.rooms x where u in (x.white_id,x.black_id) order by x.created_at desc limit 25) h),'[]'::jsonb),
      'rating',coalesce((select rating from vc_online_private.ratings where user_id=u),1200));
  end if;
  if act in ('create','quick','join','rematch') then
    -- Queue assignment and room creation are globally serialized, not read-then-write races.
    perform pg_advisory_xact_lock(519240178);
    select left(display_name,80) into nm from public.profiles where id=u;
    nm := coalesce(nullif(nm,''),'Player');
  end if;
  if act in ('create','quick','join') then
    -- A player may have one unexpired waiting/active game. Reopen it via History.
    if exists(select 1 from vc_online_private.rooms x where u in (x.white_id,x.black_id)
      and (x.status='waiting' and x.created_at > clock_timestamp()-interval '30 minutes'
       or x.status='active' and x.turn_started_at + (case when x.turn='w' then x.white_ms else x.black_ms end)*interval '1 millisecond' > clock_timestamp())
      and (c is null or x.code<>c)) then return jsonb_build_object('error','ACTIVE_ROOM_EXISTS'); end if;
  end if;
  if act in ('create','quick') then
    ms := case tc when 'bullet-1' then 60000 when 'blitz-3' then 180000 when 'blitz-5' then 300000
      when 'rapid-10' then 600000 when 'rapid-15' then 900000 when 'classical-30' then 1800000 end;
    if ms is null then return jsonb_build_object('error','INVALID_TIME_CONTROL'); end if;
    if act='quick' then
      select * into r from vc_online_private.rooms where kind='quick' and status='waiting' and control=tc
        and white_id<>u and created_at>clock_timestamp()-interval '30 minutes' order by created_at limit 1 for update;
      if found then
        update vc_online_private.rooms set black_id=u,black_name=nm,status='active',turn_started_at=clock_timestamp(),revision=revision+1,updated_at=clock_timestamp()
          where code=r.code returning * into r;
        return jsonb_build_object('room',vc_online_private.snapshot(r,u));
      end if;
    end if;
    if (select count(*) from vc_online_private.rooms where white_id=u and created_at>clock_timestamp()-interval '1 day')>=30 then
      return jsonb_build_object('error','LIMIT_REACHED');
    end if;
    insert into vc_online_private.rooms(control,kind,white_id,white_name,white_ms,black_ms)
      values(tc,case act when 'quick' then 'quick' else 'private' end,u,nm,ms,ms) returning * into r;
    return jsonb_build_object('room',vc_online_private.snapshot(r,u));
  end if;
  select * into r from vc_online_private.rooms where code=c for update;
  if not found then return jsonb_build_object('error','ROOM_NOT_FOUND'); end if;
  side := case when u=r.white_id then 'w' when u=r.black_id then 'b' end;
  at_time := clock_timestamp();
  if r.status='waiting' and r.created_at <= at_time-interval '30 minutes' then
    update vc_online_private.rooms set status='canceled',reason='room expired',revision=revision+1,updated_at=at_time where code=c returning * into r;
  elsif r.status='active' then
    elapsed := greatest(0,floor(extract(epoch from at_time-r.turn_started_at)*1000)::bigint);
    if elapsed >= (case when r.turn='w' then r.white_ms else r.black_ms end) then
      -- A bare king can never win on time. Other rare dead-position cases are not adjudicated here.
      winner_pieces := split_part(r.fen,' ',1);
      next_result := case when r.turn='w' and winner_pieces !~ '[pnbrq]' then '1/2-1/2'
        when r.turn='b' and winner_pieces !~ '[PNBRQ]' then '1/2-1/2'
        when r.turn='w' then '0-1' else '1-0' end;
      update vc_online_private.rooms set status='finished',result=next_result,reason='time expired',
        white_ms=case when turn='w' then 0 else white_ms end,black_ms=case when turn='b' then 0 else black_ms end,
        draw_offer=null,revision=revision+1,updated_at=at_time where code=c returning * into r;
    end if;
  end if;
  if act='get' then return jsonb_build_object('room',vc_online_private.snapshot(r,u)); end if;
  if act='join' then
    if side is not null then return jsonb_build_object('room',vc_online_private.snapshot(r,u)); end if;
    if r.status<>'waiting' or r.kind<>'private' then return jsonb_build_object('error','ROOM_NOT_JOINABLE'); end if;
    update vc_online_private.rooms set black_id=u,black_name=nm,status='active',turn_started_at=at_time,revision=revision+1,updated_at=at_time
      where code=c returning * into r;
    return jsonb_build_object('room',vc_online_private.snapshot(r,u));
  end if;
  if side is null then return jsonb_build_object('error','NOT_A_PLAYER'); end if;
  if act='cancel' and r.status='waiting' then
    update vc_online_private.rooms set status='canceled',reason='canceled',revision=revision+1,updated_at=at_time where code=c returning * into r;
  elsif act='rematch' and r.status='finished' then
    if r.rematch_code is not null then return jsonb_build_object('room',vc_online_private.snapshot(r,u)); end if;
    if r.rematch_offer is null then
      update vc_online_private.rooms set rematch_offer=side,updated_at=at_time where code=c returning * into r;
    elsif r.rematch_offer<>side then
      if exists (select 1 from vc_online_private.rooms x where x.code<>c and
          (r.white_id in (x.white_id,x.black_id) or r.black_id in (x.white_id,x.black_id)) and
          (x.status='waiting' and x.created_at>at_time-interval '30 minutes' or x.status='active'
           and x.turn_started_at + (case when x.turn='w' then x.white_ms else x.black_ms end)*interval '1 millisecond'>at_time))
        then return jsonb_build_object('error','ACTIVE_ROOM_EXISTS'); end if;
      ms := split_part(r.control,'-',2)::integer*60000;
      -- Rematches are friendly (not rated); swap colors and start only after both consent.
      insert into vc_online_private.rooms(control,kind,white_id,black_id,white_name,black_name,status,white_ms,black_ms,turn_started_at)
        values(r.control,'private',r.black_id,r.white_id,r.black_name,r.white_name,'active',ms,ms,at_time) returning * into new_room;
      update vc_online_private.rooms set rematch_code=new_room.code,updated_at=at_time where code=c returning * into r;
    end if;
  elsif r.status='active' then
    if act='move' then
      if r.turn<>side then return jsonb_build_object('error','NOT_YOUR_TURN'); end if;
      if (p->>'revision')::integer is distinct from r.revision then return jsonb_build_object('error','STALE_ROOM'); end if;
      -- A valid signature certifies that the edge has replayed the history and validated the move.
      next_result := p->>'result'; next_reason := p->>'reason';
      update vc_online_private.rooms set fen=p->>'fen',moves=moves||jsonb_build_array(p->'move'),
        white_ms=case when turn='w' then greatest(0,white_ms-elapsed) else white_ms end,
        black_ms=case when turn='b' then greatest(0,black_ms-elapsed) else black_ms end,
        turn=case when turn='w' then 'b' else 'w' end,turn_started_at=at_time,revision=revision+1,
        status=case when next_result is null then 'active' else 'finished' end,result=next_result,reason=next_reason,
        draw_offer=null,updated_at=at_time where code=c returning * into r;
    elsif act='resign' or (act='draw' and r.draw_offer is not null and r.draw_offer<>side) then
      next_result := case when act='draw' then '1/2-1/2' when side='w' then '0-1' else '1-0' end;
      update vc_online_private.rooms set status='finished',result=next_result,reason=case act when 'draw' then 'agreed draw' else 'resignation' end,
        white_ms=case when turn='w' then greatest(0,white_ms-elapsed) else white_ms end,
        black_ms=case when turn='b' then greatest(0,black_ms-elapsed) else black_ms end,
        revision=revision+1,draw_offer=null,updated_at=at_time where code=c returning * into r;
    elsif act='draw' then
      update vc_online_private.rooms set draw_offer=side,updated_at=at_time where code=c returning * into r;
    elsif act='decline' then
      update vc_online_private.rooms set draw_offer=null,updated_at=at_time where code=c returning * into r;
    else return jsonb_build_object('error','INVALID_ACTION'); end if;
  else return jsonb_build_object('error','ROOM_NOT_ACTIVE'); end if;
  return jsonb_build_object('room',vc_online_private.snapshot(r,u));
end $$;
revoke all on function public.vc_online_action(text,text) from public, anon, authenticated;
grant execute on function public.vc_online_action(text,text) to authenticated;
revoke all on all functions in schema vc_online_private from public, anon, authenticated;
commit;
