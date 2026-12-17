-- Use packet metadata only. Stop at the first missing sequence or End, just
-- like the frame decoder. Each rrweb player displays at least one second.
select jsonb_agg(jsonb_build_object(
  'page',p.page,'id',p.id,'at',p.at,'tab',p.tab,'parent',p.parent,
  'available',clip.duration is not null,'duration',clip.duration,'complete',clip.complete
) order by p.at,p.id)
from replay.segments p
cross join lateral (
  select case when count(*) filter(where contiguous)>0
              then greatest(1000,max(duration) filter(where contiguous)) end duration,
         coalesce(bool_and(contiguous) and bool_or(final),false) complete
  from (
    select duration,final,seq=row_number() over w - 1 and count(*) filter(where final) over
      (order by seq rows between unbounded preceding and 1 preceding)=0 as contiguous
    from (
      select seq,duration,final from replay.chunks where not $2 and site=p.site and view_id=p.id
      union all
      select seq,duration,final from replay.parts where $2 and site=p.site and view_id=p.id
    ) packets
    where not p.withdrawn and p.at>now()-interval '7 days'
    window w as (order by seq)
  ) ordered
) clip
where p.site=$1 and p.standalone=$2 and p.grouping_key=$3
