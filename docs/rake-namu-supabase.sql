-- RAKE -> NAMU. Installing this script never imports existing companies.
-- Store the matching random secret in Supabase Vault as rake_namu_webhook_secret first.
begin;
create extension if not exists pg_net;
do $$
declare missing text;
begin
 if to_regclass('vault.decrypted_secrets') is null then raise exception 'Supabase Vault must be enabled before installing RAKE NAMU integration'; end if;
 select string_agg(required.name, ', ') into missing from (values
 ('job_key','text'),('record','jsonb'),('contacted','bool'),('hiring_result','text'),('revision','int8'),('updated_by','text')
 ) required(name,kind) where not exists(select 1 from information_schema.columns c where c.table_schema='public' and c.table_name='rake_shared_jobs_v2' and c.column_name=required.name and c.udt_name=required.kind);
 if missing is not null then raise exception 'RAKE v2 schema mismatch: %. No changes committed.',missing; end if;
end $$;
create table if not exists public.rake_namu_delivery (
 id bigint generated always as identity primary key,
 job_key text not null, revision bigint not null, request_id bigint,
 queue_status text not null check(queue_status in ('queued','not_configured','queue_failed')),
 attempted_at timestamptz not null default now()
);
alter table public.rake_namu_delivery enable row level security;
revoke all on public.rake_namu_delivery from public,anon,authenticated;
create index if not exists rake_namu_delivery_job on public.rake_namu_delivery(job_key,attempted_at desc);

create or replace function public.rake_namu_enqueue(p_job_key text)
returns bigint language plpgsql security definer set search_path='' as $$
declare item public.rake_shared_jobs_v2; secret_value text; actor_name text; req bigint; delivery bigint;
begin
 select * into item from public.rake_shared_jobs_v2 where job_key=p_job_key;
 if not found or not item.contacted or item.hiring_result<>'채용' then raise exception 'A currently hired RAKE job is required'; end if;
 select decrypted_secret into secret_value from vault.decrypted_secrets where name='rake_namu_webhook_secret' order by created_at desc limit 1;
 if secret_value is null or length(secret_value)<32 then
  insert into public.rake_namu_delivery(job_key,revision,queue_status) values(item.job_key,item.revision,'not_configured') returning id into delivery;
  return delivery;
 end if;
 select trim(full_name) into actor_name from public.rake_members where username=item.updated_by and approved;
 begin
  select net.http_post(
    url := 'https://mp-namu.vercel.app/api/rake-company-import',
    headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||secret_value),
    body := jsonb_build_object('event','rake.hired.v1','projectRef','zdrhxeolpyymmuxcdvap','actorName',coalesce(actor_name,''),
     'job',jsonb_build_object('job_key',item.job_key,'revision',item.revision::text,'contacted',item.contacted,'hiring_result',item.hiring_result,
      'record',item.record-array['contactNote','contact_note','sharedBy','sharedAt','sharedRevision'])),
    timeout_milliseconds := 10000
  ) into req;
  insert into public.rake_namu_delivery(job_key,revision,request_id,queue_status) values(item.job_key,item.revision,req,'queued') returning id into delivery;
 exception when others then
  insert into public.rake_namu_delivery(job_key,revision,queue_status) values(item.job_key,item.revision,'queue_failed') returning id into delivery;
 end;
 return delivery;
end $$;
revoke all on function public.rake_namu_enqueue(text) from public,anon,authenticated;

create or replace function public.rake_namu_on_hired()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not new.contacted or new.hiring_result<>'채용' then return new; end if;
 if tg_op='UPDATE' then
  if old.contacted and old.hiring_result='채용' then return new; end if;
 end if;
 perform public.rake_namu_enqueue(new.job_key);
 return new;
end $$;
revoke all on function public.rake_namu_on_hired() from public,anon,authenticated;
drop trigger if exists rake_namu_hired on public.rake_shared_jobs_v2;
create trigger rake_namu_hired after insert or update on public.rake_shared_jobs_v2
for each row execute function public.rake_namu_on_hired();

-- Retry a selected job only; never bulk-import existing records.
create or replace function public.rake_namu_retry(p_job_key text)
returns bigint language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.rake_members where id=auth.uid() and approved and is_admin) then raise exception 'Administrator only' using errcode='42501'; end if;
 return public.rake_namu_enqueue(p_job_key);
end $$;
revoke all on function public.rake_namu_retry(text) from public,anon,authenticated;
grant execute on function public.rake_namu_retry(text) to authenticated;
commit;
select 'RAKE → NAMU trigger ready. Existing companies were not sent.' as result;
