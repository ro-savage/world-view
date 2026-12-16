select coalesce(jsonb_agg(t),'[]') from (
 select v.*,p.entry,p.tech,p.original,p.first_seen,p.id,
 (select array_agg(distinct name) from hits h where h.visit=v.visit) goals,
 (select w.id from pages w join replay.chunks c on c.site=w.site and c.view_id=w.id and seq=0 where w.visit=v.visit order by w.at limit 1) recording
 from visits v cross join lateral(select * from pages p where p.visit=v.visit order by p.at limit 1)p
 where v.current_period=1 order by v.at desc,v.visit limit 30 offset $5
)t
