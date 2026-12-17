with data as (
 select provider,account,zone,currency,level,label,campaign,sum(clicks) clicks,sum(impressions) impressions,
 sum(cost) cost,sum(position*impressions)/nullif(sum(impressions),0) as position,count(distinct day) days,max(day) latest
 from marketing.facts where site=$1 and day between $2 and $3
 and (provider<>'search' or not exists(select from marketing.search_connections c where c.site=$1 and c.account<>marketing.facts.account)) group by 1,2,3,4,5,6,7
), spend as (select *,count(*) over(partition by campaign) copies from data where provider='ads' and level='campaign'),
 -- Attribution is on touch date, one row per durable outcome. Ambiguous campaigns receive no credit.
 outcomes as (
 select o.*,t.at touch,t.source->>'campaign' campaign from goals.outcomes o
 join reporting.pages p on p.site=o.site and p.id=o.view_id
 cross join lateral(select at,source from reporting.pages v where v.site=o.site and v.browser=p.browser
 and v.at between o.at-interval '30 days' and o.at and v.source->>'channel'<>'Direct / unknown' order by at desc limit 1)t
 where o.site=$1 and t.source->>'channel'='Paid search' and o.at between ($2::date-2)::timestamp and ($3::date+32)::timestamp
), paid as (
 select s.*,u.sessions,x.outcomes,x.revenue from spend s
 left join lateral(select count(distinct visit) sessions from traffic.views v where site=$1 and v.source->>'campaign'=s.campaign and v.source->>'channel'='Paid search' and v.at>=$2::timestamp at time zone s.zone and v.at<($3::date+1)::timestamp at time zone s.zone)u on copies=1
 left join lateral(select count(*) filter(where label=$4) outcomes,sum(amount) filter(where currency=s.currency) revenue
 from outcomes o where o.campaign=s.campaign and (touch at time zone s.zone)::date between $2 and $3)x on copies=1
), runs as (
 select provider,account,max(at) filter(where ok) refreshed,count(*) filter(where not ok) failures,count(*) filter(where ok) days from marketing.runs
 where site=$1 and day between $2 and $3 group by 1,2
)
select jsonb_build_object('facts',(select jsonb_agg(t order by clicks desc) from data t),
 'paid',(select jsonb_agg(t order by cost desc) from paid t),'runs',(select jsonb_agg(t) from runs t),
 'outcomes',(select jsonb_agg(distinct label) from goals.outcomes where site=$1),
 'sales',(select jsonb_object_agg(currency,amount) from (select currency,sum(amount) amount from goals.outcomes join core.sites using(site) where site=$1 and currency is not null and (at at time zone zone)::date between $2 and $3 group by currency)t))
