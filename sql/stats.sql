, summary as (
 select k period,count(distinct browser) browsers,count(*) views,count(*) filter(where visit is null) anonymous,
 count(distinct visit) sessions,count(distinct visit) filter(where repeat_visit) repeat_visit,
 count(distinct visit) filter(where not repeat_visit) fresh,round(avg(active) filter(where visit is not null),1) active,
 count(*) filter(where eligible) eligible,count(*) filter(where selected) selected,
 (select count(*) from visits where current_period=k and bounce) bounces,
 (select round(avg(duration)) from visits where current_period=k) duration,
 (select count(distinct visit) from hits where current_period=k) converting
 from filtered cross join lateral (select current_period k) a group by k
), days as (
 select current_period period,day,count(*) views,count(distinct browser) browsers,count(distinct visit) sessions,
 count(distinct visit) filter(where repeat_visit) repeat_visit,count(distinct visit) filter(where not repeat_visit) fresh,
 count(distinct visit) filter(where p.id in(select view_id from hits)) converting
 from filtered p group by 1,2
), custom_counts as (
 select split_part(k.key,':',2) name,k.value,count(distinct p.visit) filter(where k.key like 'custom:%') sessions,
 count(distinct p.browser) filter(where k.key like 'browser:%') browsers
 from (select distinct visit,browser,attrs from pages where attrs is not null) p
 cross join lateral jsonb_each_text(p.attrs) k group by 1,2
), movement as (
 select current_period, 'page' dimension,page label,count(*) amount from filtered group by 1,3
 union all select current_period,'channel',entry->>'channel',count(distinct visit) from filtered where visit is not null group by 1,3
 union all select current_period,'goal',name,count(distinct visit) from hits where visit is not null group by 1,3
), changes as (
 select dimension,label,coalesce(sum(amount) filter(where current_period=1),0) as value,
 coalesce(sum(amount) filter(where current_period=0),0) as previous
 from movement where label is not null group by 1,2
), movers as (
 select *,value-previous delta from changes where abs(value-previous)>=3 and greatest(value,previous)>=5
 and exists(select from summary where period=0) and exists(select from summary where period=1)
 order by abs(value-previous) desc,dimension,label limit 6
), dims as (
 select p.*, d.key dimension,coalesce(nullif(d.value,''),'Unknown') label from pages p
 cross join lateral jsonb_each_text((entry-'rule'-'paid'-'conflict')||tech||jsonb_build_object('country',coalesce(tech->>'country','Unknown'),'page',page,'route',route,'landing',landing,'exit',exit_page,'original',original->>'channel')) d
), breakdown as (
 select *,row_number() over(partition by dimension order by sessions desc,views desc,label) rank from (
 select dimension,label,count(*) views,count(distinct visit) sessions,count(distinct browser) browsers,count(distinct visit) filter(where repeat_visit) repeat_visit,
 round(avg(active) filter(where visit is not null),1) active,count(distinct visit) filter(where visit in(select visit from hits where current_period=1)) converting,
 count(distinct visit) filter(where page=landing) entries,count(distinct visit) filter(where page=exit_page) exits
 from dims group by 1,2 having dimension not in ('region','city') or count(distinct browser)>=5 or count(*) filter(where visit is null)>=5
 ) d
), interactions as (
 select kind,label,p.page,count(*) total,count(distinct e.view_id) views,count(distinct p.visit) sessions,count(distinct p.browser) browsers
 from traffic.events e join pages p on e.site=p.site and e.view_id=p.id group by 1,2,3
), clicks as (
 select label,sum(total) total from interactions where reporting.is_click(kind) group by label
), nexts as (
 select page,case when previous_id=parent then previous_page else 'Start / unlinked' end previous,
 case when next_parent=id then next_page else 'No linked page' end following,count(*) views,count(distinct visit) sessions
 from pages where visit is not null group by 1,2,3 order by views desc limit 150
), timings as (
 select current_period period,metric,coalesce(p.page,p.tech->>'device',p.tech->>'release','All') label,
 case when grouping(page)=0 then 'page' when grouping(tech->>'device')=0 then 'device' when grouping(tech->>'release')=0 then 'release' else 'total' end dimension,
 count(*) samples,percentile_cont(0.5) within group(order by val) median,percentile_cont(0.75) within group(order by val) p75,
 count(*) filter(where val>case metric when 'LCP' then 2500 when 'INP' then 200 when 'CLS' then 0.1 else 1000 end) slow
 from traffic.metrics m join filtered p on m.site=p.site and m.view_id=p.id
 group by current_period,metric,grouping sets((),(page),(tech->>'device'),(tech->>'release'))
), results as (
 select name,rule,unit,count(*) total,count(distinct visit) sessions,count(distinct browser) browsers,
 case unit when 'session' then count(distinct visit) when 'browser' then count(distinct browser) else count(*) end conversions,
 count(*) filter(where visit is null) missing from hits where current_period=1 group by 1,2,3
), cohort as(
 select n,count(*) eligible,count(*) filter(where exists(select from traffic.visits v where v.site=b.site and v.browser=b.browser and v.repeat_visit and v.started<=b.first_seen+n*interval '1 day')) retained
 from core.browsers b join dates d using(site) cross join (values(7),(30)) a(n)
 where first_seen>=lo and first_seen<hi and first_seen<=now()-n*interval '1 day' and browser in(select browser from pages) group by n
), record_stats as(
 select view_id,bool_or(seq=0) has_snapshot,sum(octet_length(payload)) bytes,max(duration) duration,bool_or(final) and max(seq)+1=count(*) complete
 from replay.chunks c join pages p on p.site=c.site and p.id=c.view_id group by view_id
), heat_pages as (
 select p.page, p.tech->>'device' device, count(*) recordings
 from pages p join record_stats r on r.view_id=p.id
 where p.at>now()-interval '7 days' and not p.withdrawn and p.visit is not null
 and r.has_snapshot
 group by 1,2 order by recordings desc,p.page,device limit 300
), credited as (
 select h.name,h.amount,h.currency,m.model,coalesce(m.touch->>'channel','Unattributed') channel,coalesce(m.touch->>'campaign','') campaign
 from hits h
 left join lateral(select t.source from reporting.pages t where t.site=h.site and t.browser=h.browser and t.at<=h.at and t.at>=h.at-interval '30 days' and t.source->>'channel'<>'Direct / unknown' order by t.at desc limit 1) l on true
 cross join lateral(values('First observed',h.original),('Session',h.entry),('Last non-direct · 30d',l.source)) m(model,touch)
 where h.current_period=1
), attribution as(
 select model,channel,campaign,name,currency,count(*) events,sum(amount) revenue from credited group by 1,2,3,4,5
), steps as(
 select ord::int step,name from jsonb_array_elements_text($7::jsonb) with ordinality f(name,ord)
), funnel as(
 select visit,reporting.depth(array_agg(name order by at),array_agg(at order by at),array(select name from steps order by step),$8) depth
 from hits where visit is not null and current_period=1 and name in(select name from steps) group by visit
), stages as(
 select s.step,s.name,count(f.visit) sessions from steps s left join funnel f on f.depth>=s.step group by 1,2 order by 1
)
select jsonb_build_object(
 'summary',(select jsonb_agg(t) from summary t),
 'days',(select jsonb_agg(t order by day) from days t),
 'breakdown',(select jsonb_agg(t order by rank) from breakdown t where rank<=100),
 'events',(select jsonb_agg(t) from (select * from interactions order by total desc limit 200) t),
 'clicks',(select jsonb_object_agg(label,total) from clicks),
 'paths',(select jsonb_agg(t) from nexts t),
 'performance',(select jsonb_agg(t order by slow desc) from timings t),
 'goals',(select jsonb_agg(t order by total desc) from results t),
 'attribution',(select jsonb_agg(t order by events desc) from attribution t),
 'funnel',(select jsonb_agg(t) from stages t),
 'retention',(select jsonb_agg(t order by n) from cohort t),
 'heatPages',(select jsonb_agg(t order by recordings desc,page,device) from heat_pages t),
 'replay',(select jsonb_build_object('uploaded',count(*),'complete',count(*) filter(where complete),'bytes',sum(bytes),'duration',sum(duration)) from record_stats),
 'monthly',(select jsonb_agg(t order by month_start) from reporting.monthly t where site=$1 and month_start between $2 and $3),
 'archive',(select jsonb_agg(t order by day) from reporting.daily t where site=$1 and day between $2 and $3),
 'exclusions',(select jsonb_object_agg(reason,n) from (select reason,sum(n) n from traffic.exclusions where site=$1 and day between $2 and $3 group by reason)t),
 'outcomes',(select jsonb_agg(t) from (select label,currency,count(*) total,sum(amount) amount,count(*)filter(where view_id is null) unlinked from goals.outcomes where site=$1 and at>=lo and at<hi group by 1,2)t),
 'zone',zone,'start',d1,'end',d2-1,'now',now(),'prior',prior,'priorEnd',prior_end,
 'dimensions',coalesce((select jsonb_agg(t order by name,value) from custom_counts t),'[]'),
 'changes',coalesce((select jsonb_agg(m) from movers m),'[]'),
 'priorArchive',(select jsonb_agg(jsonb_build_object('day',day,'views',totals->'views')) from reporting.daily
 where site=$1 and filters='{}'::jsonb and day between prior and prior_end),'conflicts',(select count(*) from pages where source->>'conflict'='true')
) from dates
