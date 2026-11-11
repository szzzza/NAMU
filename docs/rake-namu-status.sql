-- Read-only diagnostics. No contact fields, tokens or secrets are printed.
select d.id,d.job_key,d.revision,d.attempted_at,d.queue_status,
 r.status_code,r.timed_out,
 case when d.queue_status='not_configured' then 'Vault secret required'
      when d.queue_status='queue_failed' then 'Queue failed; retry after checking pg_net'
      when r.id is null then 'Pending, or response expired (pg_net retains responses temporarily)'
      when r.status_code=200 then 'Delivered / already registered'
      when r.status_code=401 then 'Secret mismatch'
      when r.status_code=503 then 'NAMU integration/server configuration required'
      else 'Failed; inspect server response without exposing credentials' end as delivery_status
from public.rake_namu_delivery d
left join net._http_response r on r.id=d.request_id
order by d.id desc limit 30;
-- An administrator can retry a single job from the SQL Editor:
-- select public.rake_namu_enqueue('work24:EXACT_JOB_KEY');
-- Staff applications may instead call rake_namu_retry after signing in as an approved administrator.
