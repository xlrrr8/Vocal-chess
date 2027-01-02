-- Run against a TEST database after migrations 001-004. All fixture changes roll back.
-- Execute as SQL editor/database owner; never expose the signing secret to an application.
begin;
insert into vc_online_private.config(singleton,signing_secret)
values(true,repeat('test-fixture-',5)) on conflict(singleton) do update set signing_secret=excluded.signing_secret;
create function pg_temp.online(u uuid, payload jsonb) returns jsonb language plpgsql as $$
declare body text; sig text;
begin
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
  body := (payload||jsonb_build_object('issuedAt',floor(extract(epoch from clock_timestamp())*1000)::bigint))::text;
  sig := encode(extensions.hmac(convert_to(u::text||chr(10)||body,'UTF8'),convert_to(repeat('test-fixture-',5),'UTF8'),'sha256'),'hex');
  return public.vc_online_action(body,sig);
end $$;
do $$
declare
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); spectator uuid:=gen_random_uuid(); unverified uuid:=gen_random_uuid();
  r jsonb; c text; rev integer; new_code text; score integer; v jsonb;
begin
  insert into auth.users(id,aud,role,email,email_confirmed_at,raw_user_meta_data)
  select id,'authenticated','authenticated',id||'@test.invalid',confirmed,jsonb_build_object('display_name',name)
    from (values(a,clock_timestamp(),'Online test A'),(b,clock_timestamp(),'Online test B'),
      (spectator,clock_timestamp(),'Online test spectator'),(unverified,null::timestamptz,'Unverified')) f(id,confirmed,name);
  if has_table_privilege('authenticated','vc_online_private.rooms','UPDATE') then raise exception 'Client can write state'; end if;
  if pg_temp.online(unverified,'{"action":"history"}') ->> 'error' is distinct from 'AUTH_REQUIRED' then raise exception 'Unverified accepted'; end if;
  r:=pg_temp.online(a,'{"action":"create","control":"blitz-5"}'); c:=r#>>'{room,code}';
  if c is null or r#>>'{room,status}' is distinct from 'waiting' then raise exception 'Create failed: %',r; end if;
  r:=pg_temp.online(b,jsonb_build_object('action','join','code',c));
  if r#>>'{room,status}' is distinct from 'active' or r#>>'{room,yourColor}' is distinct from 'b' then raise exception 'Join failed: %',r; end if;
  rev:=(r#>>'{room,revision}')::integer;
  if pg_temp.online(spectator,jsonb_build_object('action','get','code',c))#>>'{room,yourColor}' is not null then raise exception 'Spectator got color'; end if;
  if pg_temp.online(spectator,jsonb_build_object('action','resign','code',c))->>'error' is distinct from 'NOT_A_PLAYER' then raise exception 'Spectator mutated state'; end if;
  if pg_temp.online(b,jsonb_build_object('action','move','code',c,'revision',rev))->>'error' is distinct from 'NOT_YOUR_TURN' then raise exception 'Wrong turn accepted'; end if;
  v:=jsonb_build_object('action','move','code',c,'revision',rev,'fen','rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1','move',jsonb_build_object('from','e2','to','e4','san','e4'),'result',null,'reason',null);
  r:=pg_temp.online(a,v);
  if r#>>'{room,turn}' is distinct from 'b' or jsonb_array_length(r#>'{room,moves}') is distinct from 1 then raise exception 'Move failed: %',r; end if;
  if pg_temp.online(a,v)->>'error' is distinct from 'NOT_YOUR_TURN' then raise exception 'Replay accepted'; end if;
  r:=pg_temp.online(b,jsonb_build_object('action','get','code',c));
  if r#>>'{room,moves,0,san}' is distinct from 'e4' then raise exception 'Reconnect lost move'; end if;
  perform pg_temp.online(a,jsonb_build_object('action','draw','code',c));
  r:=pg_temp.online(b,jsonb_build_object('action','draw','code',c));
  if r#>>'{room,result}' is distinct from '1/2-1/2' then raise exception 'Draw failed'; end if;
  perform pg_temp.online(a,jsonb_build_object('action','rematch','code',c));
  r:=pg_temp.online(b,jsonb_build_object('action','rematch','code',c)); new_code:=r#>>'{room,rematchCode}';
  if new_code is null then raise exception 'Rematch failed'; end if;
  r:=pg_temp.online(b,jsonb_build_object('action','get','code',new_code));
  if r#>>'{room,yourColor}' is distinct from 'w' then raise exception 'Rematch colors wrong'; end if;
  perform pg_temp.online(b,jsonb_build_object('action','resign','code',new_code));
  r:=pg_temp.online(a,'{"action":"quick","control":"bullet-1"}');c:=r#>>'{room,code}';
  r:=pg_temp.online(b,'{"action":"quick","control":"bullet-1"}');
  if r#>>'{room,code}' is distinct from c or r#>>'{room,status}' is distinct from 'active' then raise exception 'Matchmaking failed'; end if;
  update vc_online_private.rooms set turn_started_at=clock_timestamp()-interval '61 seconds' where code=c;
  r:=pg_temp.online(b,jsonb_build_object('action','get','code',c));
  if r#>>'{room,result}' is distinct from '0-1' or (r#>>'{room,whiteMs}')::integer is distinct from 0 then raise exception 'Timeout failed'; end if;
  score:=(pg_temp.online(b,'{"action":"history"}')->>'rating')::integer;
  if score is distinct from 1212 then raise exception 'Rating incorrect: %',score; end if;
  perform pg_temp.online(b,jsonb_build_object('action','get','code',c));
  if (pg_temp.online(b,'{"action":"history"}')->>'rating')::integer is distinct from score then raise exception 'Rating duplicated'; end if;
  raise notice 'V5 online database smoke passed: rooms, auth, moves, reconnect, draw, rematch, quick match, timeout, Elo';
end $$;
rollback;
