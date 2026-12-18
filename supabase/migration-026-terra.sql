-- Replace the placeholder locally with the SHA-256 digest of this Mac's random key.
begin;
create schema if not exists terra_private;
revoke all on schema terra_private from public, anon, authenticated;

create table terra_private.greenhouse (
  singleton boolean primary key default true check (singleton),
  worker_digest text not null check (worker_digest ~ '^[a-f0-9]{64}$'),
  seen timestamptz, version text, board jsonb, running boolean not null default false
);
insert into terra_private.greenhouse (worker_digest) values ('WORKER_SHA256');
create table terra_private.commands (
  id uuid primary key, created timestamptz not null default clock_timestamp(),
  action text not null, body jsonb not null, result text, finished timestamptz
);
alter table terra_private.greenhouse enable row level security;
alter table terra_private.commands enable row level security;
revoke all on all tables in schema terra_private from public, anon, authenticated;

-- The web user can submit constrained requests only. The Mac owns the board.
create function public.terra_queue(op text default 'read', input jsonb default '{}', known text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  g terra_private.greenhouse;
  ticket uuid;
  data jsonb;
begin
  if not exists (
    select 1 from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null
    and not coalesce(u.is_anonymous,false)
    and encode(sha256(convert_to('terra:v1:'||u.id::text,'UTF8')),'hex') =
    '0303f9da081934ea5b38476b51a829f2ee868b8efb8354e6122a73a62223a7ab'
  ) then raise insufficient_privilege; end if;
  select * into g from terra_private.greenhouse;
  if op <> 'read' then
    perform pg_advisory_xact_lock(26004319);
    ticket := (input->>'id')::uuid;
    if op = 'draft' and length(btrim(input->>'name')) between 1 and 120
       and length(input->>'brief') <= 4000 then
      data := jsonb_build_object('name', btrim(input->>'name'), 'brief', input->>'brief');
    elsif op in ('start','first','remove') and input->>'version' = g.version
      and g.seen > now() - interval '60 seconds' and g.running
      and length(input->>'target') between 1 and 128 then
      data := jsonb_build_object('target',input->>'target','version',g.version);
    else raise exception 'Invalid or stale greenhouse request'; end if;
    if (select count(*) from terra_private.commands where finished is null) >= 100
      then raise exception 'Inbox full'; end if;
    insert into terra_private.commands(id,action,body) values (ticket,op,data)
      on conflict (id) do nothing;
  end if;
  return jsonb_build_object('online',coalesce(g.running and g.seen > now()-interval '60 seconds',false),
    'seen',g.seen,'version',g.version,'board',case when g.version is distinct from known then g.board end,
    'inbox',coalesce((select jsonb_agg(jsonb_build_object('id',id,'action',action,'name',body->>'name',
      'result',result,'created',created) order by created) from terra_private.commands
      where finished is null or (result <> 'ok' and finished > now()-interval '10 minutes')),'[]'::jsonb));
end $$;
revoke all on function public.terra_queue(text,jsonb,text) from public, anon, authenticated;
grant execute on function public.terra_queue(text,jsonb,text) to authenticated;

-- A worker can publish progress and receive typed commands. No user session needed.
create function public.terra_sync(version_in text, alive boolean, snapshot jsonb, receipts jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  supplied text := current_setting('request.headers',true)::jsonb->>'x-terra-worker';
  current_version text;
begin
  if supplied is null or not exists(select 1 from terra_private.greenhouse where
      worker_digest = encode(sha256(convert_to(supplied,'UTF8')),'hex'))
    then raise insufficient_privilege; end if;
  select version into current_version from terra_private.greenhouse for update;
  if snapshot is null and current_version is distinct from version_in then
    return '{"refresh":true}'::jsonb;
  end if;
  update terra_private.greenhouse set seen=clock_timestamp(),running=alive,
    board=coalesce(snapshot,board),version=version_in where singleton;
  if receipts <> '{}'::jsonb then
    update terra_private.commands set finished=clock_timestamp(),result=left(receipts->>id::text,100),
      body='{}'::jsonb where finished is null and receipts ? id::text;
    delete from terra_private.commands where finished < now()-interval '7 days';
  end if;
  return jsonb_build_object('commands',coalesce((select jsonb_agg(x) from
    (select id,action,body from terra_private.commands where finished is null order by created limit 20) x),'[]'::jsonb));
end $$;
revoke all on function public.terra_sync(text,boolean,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.terra_sync(text,boolean,jsonb,jsonb) to anon;
commit;
