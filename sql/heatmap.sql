, eligible as materialized (
 select id,at from pages where visit is not null and page=$7 and tech->>'device'=$8 and not withdrawn
), snapshots as (
 select e.* from eligible e where e.at>now()-interval '7 days'
 and exists(select from replay.chunks c where c.site=$1 and c.view_id=e.id and c.seq=0)
 order by e.at desc,e.id limit 100
), sizes as (
 select s.at,s.id,c.seq,sum(octet_length(c.payload)) over (order by s.at desc,s.id,c.seq) bytes
 from snapshots s join replay.chunks c on c.site=$1 and c.view_id=s.id
), packets as (
 select s.at,s.id,s.seq,c.payload,c.final from sizes s join replay.chunks c on c.site=$1 and c.view_id=s.id and c.seq=s.seq
 where s.bytes<=8000000 order by s.at desc,s.id,s.seq limit 1500
), depth as (
 select e.id,coalesce(max(case t.label when '100' then 100 when '75' then 75 when '50' then 50 when '25' then 25 end),0) reached
 from eligible e left join traffic.events t on t.site=$1 and t.view_id=e.id and t.kind='scroll' group by e.id
)
select null::uuid,null::int,null::bytea,null::boolean,
 jsonb_build_object('views',count(*),'depth',array[count(*) filter(where reached>=25),count(*) filter(where reached>=50),
 count(*) filter(where reached>=75),count(*) filter(where reached>=100)]) from depth
union all
(select id,seq,payload,final,null::jsonb from packets order by at desc,id,seq)
