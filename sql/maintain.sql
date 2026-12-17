begin;
select pg_advisory_xact_lock(928320);
-- Snapshot only closed local periods. The oldest retained day can become partial
-- during deletion, so finalized totals are immutable.
create temporary table expiring on commit drop as
 select p.site,p.id,p.visit,p.browser,p.repeat_visit,p.active,p.day,date_trunc('month',p.day)::date as month_start
 from (select p.*, (at at time zone zone)::date as day, (now() at time zone zone)::date today
 from reporting.pages p join core.sites using(site) where at<now()-interval '53 days') p
 where p.day < date_trunc('month',p.today-54)::date or p.day < p.today-86;
insert into reporting.daily
 select site,day,jsonb_build_object('views',count(*),'sessions',count(distinct visit),'browsers',count(distinct browser),'repeat_visit',count(distinct visit) filter(where repeat_visit),'active',sum(active))
 from expiring join core.sites using(site)
 where day < (now() at time zone zone)::date-86
 group by site,day on conflict do nothing;
insert into reporting.monthly
 select site,month_start,jsonb_build_object('views',count(*),'sessions',count(distinct visit),'browsers',count(distinct browser),'repeat_visit',count(distinct visit) filter(where repeat_visit),'active',sum(active))
 from expiring join core.sites using(site)
 where month_start < date_trunc('month',(now() at time zone zone)::date-54)::date
 group by site,month_start on conflict do nothing;
delete from replay.revoked where at<now()-interval '40 minutes';
delete from replay.standalone where at<=now()-interval '7 days';
delete from replay.chunks c using traffic.views v where c.site=v.site and c.view_id=v.id and v.at<=now()-interval '7 days';
delete from goals.outcomes where at<=now()-interval '90 days';
delete from traffic.views where at<=now()-interval '90 days';
delete from traffic.visits v where not exists(select from traffic.views p where p.site=v.site and p.visit=v.visit);
delete from core.browsers b where not exists(select from traffic.visits v where v.site=b.site and v.browser=b.browser);
-- If recognition was refreshed by older clients, discard any expired first-touch evidence.
with first_page as (
 select distinct on(p.site,p.browser) p.site,p.browser,p.at,p.source from reporting.pages p
 where p.first_seen<=now()-interval '90 days' order by p.site,p.browser,p.at
) update core.browsers b set first_seen=f.at,original=f.source from first_page f where b.site=f.site and b.browser=f.browser;
delete from core.dashboard_sessions where expires<=now();
delete from core.login_attempts where expires<=now();
delete from core.audit where at<now()-interval '90 days';
delete from core.search_attempts where expires<=now();
commit;
