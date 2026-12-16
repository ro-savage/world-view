with segments as (
 select r.id,r.digest,r.at,r.page,max(p.duration) duration,sum(octet_length(p.payload)) bytes,
 bool_or(p.final) and max(p.seq)+1=count(*) complete
 from replay.standalone r join core.sites s using(site)
 join replay.parts p on p.site=r.site and p.view_id=r.id
 where r.site=$1 and not r.withdrawn and r.at>now()-interval '7 days'
 and r.at>=$2::date::timestamp at time zone s.zone and r.at<($3::date+1)::timestamp at time zone s.zone
 group by r.site,r.id having min(p.seq)=0
), recordings as (
 select (array_agg(id order by at))[1] recording,min(at) at,
 (array_agg(page order by at))[1] page,count(*) segments,sum(duration) duration,
 sum(bytes) bytes,bool_and(complete) complete
 from segments group by digest order by min(at) desc limit 30 offset $4
)
select coalesce(jsonb_agg(t order by at desc),'[]') from recordings t
