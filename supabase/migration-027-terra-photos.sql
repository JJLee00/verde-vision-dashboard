begin;
create or replace function public.terra_queue(op text default 'read', input jsonb default '{}', known text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  g terra_private.greenhouse;
  ticket uuid;
  data jsonb;
  photos jsonb := coalesce(input->'photos','[]'::jsonb);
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
    if op in ('draft','edit') and length(btrim(input->>'name')) between 1 and 120
       and length(input->>'brief') <= 4000 then
      if jsonb_typeof(photos) <> 'array' or jsonb_array_length(photos)>5
        or exists (select 1 from jsonb_array_elements(photos) f where not (
          (jsonb_typeof(f)='string' and length(f#>>'{}')<=480000
            and left(f#>>'{}',23)='data:image/jpeg;base64,')
          or (op='edit' and jsonb_typeof(f)='number' and f::text ~ '^[0-4]$')
        )) then raise exception 'Invalid photo'; end if;
      data := jsonb_build_object('name',btrim(input->>'name'),'brief',input->>'brief',
        'latin',left(coalesce(input->>'latin',''),140),'photos',photos,'front',coalesce(input->>'front'='true',false));
      if op='edit' then
        if not coalesce(input->>'version'=g.version and length(input->>'target') between 1 and 128
            and g.running and g.seen>now()-interval '60 seconds',false)
          then raise exception 'Stale draft'; end if;
        data := data || jsonb_build_object('target',input->>'target','version',g.version);
      end if;
    elsif op in ('start','named','first','remove','order') and input->>'version' = g.version
      and g.seen > now() - interval '60 seconds' and g.running
      and length(input->>'target') between 1 and 12000 then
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
      'result',result,'created',created,'front',body->'front','count',jsonb_array_length(coalesce(body->'photos','[]'::jsonb))) order by created) from terra_private.commands
      where finished is null or (result <> 'ok' and finished > now()-interval '10 minutes')),'[]'::jsonb));
end $$;
revoke all on function public.terra_queue(text,jsonb,text) from public, anon, authenticated;
grant execute on function public.terra_queue(text,jsonb,text) to authenticated;

-- A worker can publish progress and receive typed commands. No user session needed.
create or replace function public.terra_sync(version_in text, alive boolean, snapshot jsonb, receipts jsonb)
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
    (select id,action,body from terra_private.commands where finished is null order by created limit 1) x),'[]'::jsonb));
end $$;
revoke all on function public.terra_sync(text,boolean,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.terra_sync(text,boolean,jsonb,jsonb) to anon;
commit;
