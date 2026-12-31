, conversions as (
 select view_id,count(*) events from hits where name=$7 and visit is not null group by view_id
), grouped as (
 select coalesce(nullif(case $8::text
   when 'page' then p.page when 'landing' then p.landing
   when 'device' then tech->>'device' when 'country' then tech->>'country'
   else coalesce(p.attrs->>$8,entry->>$8) end,''),'Unknown') label,
   count(distinct p.visit) sessions,count(distinct p.browser) browsers,
   count(distinct p.visit) filter(where c.events>0) converted,
   coalesce(sum(c.events),0) events
 from pages p left join conversions c on c.view_id=p.id
 where p.visit is not null and ($8 not like 'custom:%' or p.attrs ? $8) group by 1 order by converted desc,events desc,sessions desc,label limit 200
)
select coalesce(jsonb_agg(g),'[]') from grouped g
