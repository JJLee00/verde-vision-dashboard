begin;
-- Private, immutable client packages. The dashboard pins a digest for every release.
create table if not exists terra_private.workspace (
  digest text primary key, content bytea not null
);
alter table terra_private.workspace enable row level security;
revoke all on terra_private.workspace from public,anon,authenticated;
create or replace function public.terra_workspace_publish(payload text)
returns text language plpgsql security definer set search_path='' as $$
declare
  supplied text := current_setting('request.headers',true)::jsonb->>'x-terra-worker';
  packed bytea;
  fingerprint text;
begin
  if supplied is null or not exists(select 1 from terra_private.greenhouse where
      worker_digest=encode(sha256(convert_to(supplied,'UTF8')),'hex'))
    then raise insufficient_privilege; end if;
  if length(payload)>4800000 then raise exception 'Package too large'; end if;
  packed:=decode(payload,'base64');
  fingerprint:=encode(sha256(packed),'hex');
  insert into terra_private.workspace values(fingerprint,packed) on conflict do nothing;
  return fingerprint;
end $$;
revoke all on function public.terra_workspace_publish(text) from public,anon,authenticated;
grant execute on function public.terra_workspace_publish(text) to anon;

create or replace function public.terra_workspace_read(fingerprint text)
returns text language plpgsql security definer set search_path='' as $$
begin
  perform public.terra_queue('read','{}','');
  return (select encode(content,'base64') from terra_private.workspace where digest=fingerprint);
end $$;
revoke all on function public.terra_workspace_read(text) from public,anon,authenticated;
grant execute on function public.terra_workspace_read(text) to authenticated;
commit;
