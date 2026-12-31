with recursive cfg as (
 select site,zone,config->'dimensions' definitions,$2::date d1,($3::date+1) d2,$4::jsonb filters from core.sites where site=$1
), dates as (
 select *,d1::timestamp at time zone zone lo,d2::timestamp at time zone zone hi,
 $5::date prior,$6::date prior_end from cfg
), periods as (
 select 1 period,lo first_at,hi until_at from dates
 union all
 select 0,prior::timestamp at time zone zone,
 case when hi>now() and d2-1=(now() at time zone zone)::date
 then (prior_end+(now() at time zone zone)::time) at time zone zone
 else (prior_end+1)::timestamp at time zone zone end
 from dates where prior is not null
), candidates as materialized (
 select p.*,period current_period,
 (p.at at time zone d.zone)::date as day,
 -- Entry source comes from the visit, even when the filter matches a later page.
 first_value(page) over w landing, first_value(source) over w entry,
 last_value(page) over w exit_page,
 lead(id) over tabwin following, lead(parent) over tabwin next_parent, lead(page) over tabwin next_page,
 lag(page) over tabwin previous_page, lag(id) over tabwin previous_id,
 count(*) over(partition by period,coalesce(visit,id)) view_count
 from reporting.pages p join dates d using(site)
 join periods t on p.at>=t.first_at and p.at<t.until_at
 where p.at>now()-interval '90 days'
 window w as(partition by period,coalesce(visit,id) order by p.at,id rows between unbounded preceding and unbounded following),
 tabwin as(partition by period,coalesce(visit,id),tab order by p.at,id)
), matched as materialized (
 select distinct coalesce(visit,id) ref,current_period from candidates c cross join dates d
 where not exists(
 select from jsonb_each_text(d.filters) f where f.key not like 'custom:%' and f.key not like 'browser:%' and
 (case f.key
 when 'landing' then c.landing=f.value when 'exit' then c.exit_page=f.value
 when 'page' then c.page=f.value when 'route' then c.route=f.value
 when 'return' then (case when c.repeat_visit then 'Returning' else 'New' end)=f.value
 when 'original' then c.original->>'channel'=f.value
 when 'goal' then exists(select from reporting.hits g where g.site=c.site and g.view_id=c.id and g.name=f.value)
 when 'slow' then exists(select from traffic.metrics m where m.site=c.site and m.view_id=c.id and m.metric=f.value and m.val>case metric when 'LCP' then 2500 when 'INP' then 200 when 'CLS' then 0.1 else 1000 end)
 when 'recorded' then exists(select from traffic.views v join replay.chunks x on x.site=v.site and x.view_id=v.id and x.seq=0
   where v.site=c.site and v.visit=c.visit and not v.withdrawn and v.at>now()-interval '7 days' and v.at>=d.lo and v.at<d.hi)
 when 'action' then exists(select from traffic.events e where e.site=c.site and e.view_id=c.id and e.kind||' · '||e.label=f.value)
 when 'without' then c.entry->>'channel'<>f.value
 when 'next' then (case when c.next_parent=c.id then c.next_page else 'No linked page' end)=f.value
 else coalesce(nullif(c.entry->>f.key,''),c.tech->>f.key,'Unknown')=f.value end) is not true)
), selections as (
 select m.ref,m.current_period,x.name,x.value,
 first_value(x.value) over(partition by m.current_period,v.browser,x.name order by x.at desc,x.seq desc,x.visit) latest
 from dates d join traffic.dimensions x on x.site=d.site
 join traffic.visits v on v.site=x.site and v.visit=x.visit
 join matched m on m.ref=x.visit
 where (d.definitions->x.name->'values') ? x.value
), attributes as (
 select ref,current_period,jsonb_object_agg('custom:'||name,value)||jsonb_object_agg('browser:'||name,latest) attrs
 from selections group by 1,2
), filtered as materialized (
 select c.*,a.attrs from candidates c join matched m on m.ref=coalesce(c.visit,c.id) and m.current_period=c.current_period
 left join attributes a on a.ref=m.ref and a.current_period=m.current_period
 where not exists(select from jsonb_each_text($4) f where (f.key like 'custom:%' or f.key like 'browser:%')
 and (a.attrs->>f.key) is distinct from f.value)
), pages as materialized(select * from filtered where current_period=1),
hits as materialized (
 select h.*,p.browser,p.visit,p.current_period,p.entry,p.original from reporting.hits h join filtered p on p.site=h.site and p.id=h.view_id
), visits as materialized(
 select current_period,visit,browser,min(at) at,min(day) as day, min(landing) landing,min(exit_page) exit_page,
 bool_or(repeat_visit) repeat_visit,sum(active) active,count(*) views, max(extract(epoch from last_seen-started)) duration,
 max(view_count)=1 and visit not in(select g.visit from hits g where g.visit is not null and g.engaged) bounce
 from filtered p where visit is not null group by 1,2,3
)
