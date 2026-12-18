begin;
-- Only the existing Terra account can use the shared notebook and usage ledger.
create table if not exists terra_private.voice_turns (
  ticket uuid primary key, started timestamptz not null default now(),
  proof text not null, micros integer not null default 1000000, settled boolean not null default false
);
create index if not exists voice_turns_time on terra_private.voice_turns(started);
create table if not exists terra_private.voice_memory (
  id uuid primary key default gen_random_uuid(), created timestamptz not null default now(),
  note text not null unique check (length(note) between 1 and 300)
);
alter table terra_private.voice_turns enable row level security;
alter table terra_private.voice_memory enable row level security;
revoke all on terra_private.voice_turns, terra_private.voice_memory from public,anon,authenticated;

create or replace function public.terra_voice(op text, args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  used bigint;
  ceiling constant integer := 50000000;
  pending integer;
  ok boolean := true;
begin
  perform public.terra_queue('read','{}','');
  perform pg_advisory_xact_lock(29004319);
  if op='settle' then
    update terra_private.voice_turns set settled=true,micros=(args->>'micros')::integer
      where ticket=(args->>'ticket')::uuid and not settled
        and proof=encode(sha256(convert_to(args->>'secret','UTF8')),'hex')
        and (args->>'micros')::integer between 0 and 10000000;
    if not found then raise exception 'Unknown or settled turn'; end if;
  elsif op='remember' then
    if (select count(*) from terra_private.voice_memory)>=30 then raise exception 'Memory full'; end if;
    insert into terra_private.voice_memory(note) values(btrim(args->>'note')) on conflict do nothing;
  elsif op='forget' then
    delete from terra_private.voice_memory where id=(args->>'id')::uuid;
    if not found then raise exception 'Memory changed'; end if;
  elsif op not in ('status','reserve') then raise exception 'Invalid operation';
  end if;
  select coalesce(sum(micros),0),count(*) filter(where not settled) into used,pending
    from terra_private.voice_turns where started>now()-interval '31 days';
  if op='reserve' then
    if used+1000000>ceiling or (select count(*) from terra_private.voice_turns
      where started>now()-interval '1 minute')>=20 then
      ok:=false;
    else
      insert into terra_private.voice_turns(ticket,proof) values((args->>'ticket')::uuid,args->>'proof');
      used:=used+1000000;
      pending:=pending+1;
      delete from terra_private.voice_turns where started<now()-interval '60 days';
    end if;
  end if;
  return jsonb_build_object('ok',ok,'used',used,'limit',ceiling,'pending',pending,'notes',
    coalesce((select jsonb_agg(jsonb_build_object('id',id,'note',note) order by created) from terra_private.voice_memory),'[]'::jsonb));
end $$;
revoke all on function public.terra_voice(text,jsonb) from public,anon,authenticated;
grant execute on function public.terra_voice(text,jsonb) to authenticated;
commit;
