select coalesce(jsonb_agg(t),'[]') from (
 select v.*,p.entry,p.tech,p.original,p.first_seen,p.id,
 (select array_agg(distinct name) from hits h where h.visit=v.visit) goals,
 (select w.id from pages w join replay.chunks c on c.site=w.site and c.view_id=w.id and seq=0 where w.visit=v.visit and not w.withdrawn and w.at>now()-interval '7 days' order by w.at limit 1) recording
 from visits v cross join lateral(select * from pages p where p.visit=v.visit order by p.at limit 1)p
 where v.current_period=1 and ($8::int is null or
   (select reporting.depth(coalesce(array_agg(name order by at),array[]::text[]),array_agg(at order by at),$9::text[],$10)
    from hits where visit=v.visit and name=any($9::text[]))=$8)
 order by v.at desc,v.visit limit 30 offset $7
)t
