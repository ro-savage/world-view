with recursive cfg as (
 select site,zone,$2::date d1,($3::date+1) d2,$4::jsonb filters from core.sites where site=$1
), dates as (
 select *,d1::timestamp at time zone zone lo,d2::timestamp at time zone zone hi,
 (d1-(d2-d1))::timestamp at time zone zone prior from cfg
), candidates as materialized (
 select p.*,case when p.at>=d.lo then 1 else 0 end current_period,
 (p.at at time zone d.zone)::date as day,
 -- Entry source comes from the visit, even when the filter matches a later page.
 first_value(page) over w landing, first_value(source) over w entry,
 last_value(page) over w exit_page,
 lead(id) over tabwin following, lead(parent) over tabwin next_parent, lead(page) over tabwin next_page,
 lag(page) over tabwin previous_page, lag(id) over tabwin previous_id,
 count(*) over(partition by coalesce(visit,id)) view_count
 from reporting.pages p join dates d using(site)
 where p.at>=d.prior and p.at<d.hi and p.at>now()-interval '90 days'
 and (p.at>=lo or d.hi<=now() or (p.at at time zone d.zone)<(now() at time zone d.zone)-(d.d2-d.d1)*interval '1 day')
 window w as(partition by coalesce(visit,id) order by p.at,id rows between unbounded preceding and unbounded following),
 tabwin as(partition by coalesce(visit,id),tab order by p.at,id)
), matched as materialized (
 select distinct coalesce(visit,id) ref,current_period from candidates c cross join dates d
 where not exists(
 select from jsonb_each_text(d.filters) f where
 (case f.key
 when 'landing' then c.landing=f.value when 'exit' then c.exit_page=f.value
 when 'page' then c.page=f.value when 'route' then c.route=f.value
 when 'return' then (case when c.repeat_visit then 'Returning' else 'New' end)=f.value
 when 'original' then c.original->>'channel'=f.value
 when 'goal' then exists(select from reporting.hits g where g.site=c.site and g.view_id=c.id and g.name=f.value)
 when 'slow' then exists(select from traffic.metrics m where m.site=c.site and m.view_id=c.id and m.metric=f.value and m.val>case metric when 'LCP' then 2500 when 'INP' then 200 when 'CLS' then 0.1 else 1000 end)
 when 'recorded' then exists(select from replay.chunks x where x.site=c.site and x.view_id=c.id and seq=0)
 when 'action' then exists(select from traffic.events e where e.site=c.site and e.view_id=c.id and e.kind||' · '||e.label=f.value)
 when 'without' then c.entry->>'channel'<>f.value
 when 'next' then (case when c.next_parent=c.id then c.next_page else 'No linked page' end)=f.value
 else coalesce(nullif(c.entry->>f.key,''),c.tech->>f.key,'Unknown')=f.value end) is not true)
), filtered as materialized (
 select c.* from candidates c join matched m on m.ref=coalesce(c.visit,c.id) and m.current_period=c.current_period
), pages as materialized(select * from filtered where current_period=1),
hits as materialized (
 select h.*,p.browser,p.visit,p.current_period,p.entry,p.original from reporting.hits h join filtered p on p.site=h.site and p.id=h.view_id
), visits as materialized(
 select current_period,visit,browser,min(at) at,min(day) as day, min(landing) landing,min(exit_page) exit_page,
 bool_or(repeat_visit) repeat_visit,sum(active) active,count(*) views, max(extract(epoch from last_seen-started)) duration,
 max(view_count)=1 and visit not in(select g.visit from hits g where g.visit is not null and g.engaged) bounce
 from filtered p where visit is not null group by 1,2,3
)
