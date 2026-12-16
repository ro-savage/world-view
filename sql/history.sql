select coalesce(jsonb_agg(t),'[]') from (
 select p.id,p.visit,p.started,p.last_seen,p.at,p.repeat_visit,p.original,p.first_seen,p.tab,p.parent,p.page,p.route,p.source,p.tech,p.active,p.selected,p.nav,
 (select count(*) from traffic.visits v where v.site=p.site and v.browser=p.browser) visits,
 (select jsonb_agg(jsonb_build_object('at',e.at,'kind',kind,'label',label) order by e.at) from reporting.facts e where e.site=p.site and e.view_id=p.id and kind<>'page') events,
 (select jsonb_agg(g.name) from reporting.hits g where g.site=p.site and g.view_id=p.id) goals,
 (select jsonb_object_agg(metric,val) from traffic.metrics m where m.site=p.site and m.view_id=p.id) metrics,
 exists(select from replay.chunks c where c.site=p.site and c.view_id=p.id and seq=0 and created>now()-interval '7 days') recording
 from reporting.pages p where site=$1 and browser=$2 and at>now()-interval '90 days'
 order by started desc,p.at,id limit 60 offset $3
)t
