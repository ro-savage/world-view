begin;
select pg_advisory_xact_lock(928321);
create temporary table new_sites on commit drop as
 with added as (
 insert into core.sites(site,zone,config)
 select s,'Pacific/Auckland',jsonb_build_object('host',case when s='events' then '127.0.0.1' else 'localhost' end,
 'enabled',true,'recognize',true,'release','v2.8','replay',s='events','turbo',s='events',
 'rate',0,'routes','{"/":0,"/lab/":100,"/lab/detail/":100,"/lab/private/":100,"/lab/other/":0,"/events/:id":0,"/recent":0,"/about":0}'::jsonb,
 'deny',array['/lab/private'],'codes',array['city','tickets','calendar','newsletter','email','december','signup','cpc','google','tech-week','auckland','meetup','paid','download','linkedin'],
 'domains',array['google.com','google.co.nz','bing.com','linkedin.com','chatgpt.com','claude.ai','perplexity.ai','gemini.google.com','copilot.microsoft.com','facebook.com','github.com','meetup.com'],
 'classes',array['hero','eyebrow','cards','row','logo','chip','date','tag','chosen','nav','muted','filters','action','card','content','place'],
 'words',array['Tech Events','New Zealand','Upcoming events','All cities','Auckland','Wellington','Christchurch','View event','Get tickets','Back to events','Dev meetup','Rust & friends','Design systems','Data breakfast','AI meetup','Product night','Open source','Cloud summit','December','DEC','17','18','19','20','21','22','23','24','Community','Technology','Search','Add to calendar','Find your next meetup.'],
 'css',$css$*{box-sizing:border-box}body{font:15px system-ui;margin:0;color:#182a38;background:#f3f6fa}main{max-width:760px;margin:auto;padding:24px}nav{display:flex;justify-content:space-between;align-items:center;font-weight:700}.hero{padding:22px 0}h1{font-size:32px;letter-spacing:-1px;margin:8px 0}.eyebrow,.tag{color:#087669;font-weight:600}.filters{display:flex;gap:6px;flex-wrap:wrap;margin:12px 0}button,.action,input{padding:10px 14px;border-radius:10px;border:1px solid #c8d1dd;background:white;color:#142a37;cursor:pointer}.chosen,.action{background:#006960;color:white}.card{display:flex;align-items:center;gap:18px;padding:20px 14px;background:white;border:1px solid #dee5eb;border-radius:14px;margin:10px 0}.date{padding:9px;background:#e5f4f2;border-radius:9px;text-align:center;font-weight:bold;color:#006960}.place{font-size:13px;color:#687586}.content{flex:1}a{color:inherit;text-decoration:none}strong{display:block;margin-bottom:4px}small{display:block}input{width:100%}$css$)
 from unnest(array['events','journal']) s on conflict do nothing returning *)
 select * from added;
insert into reporting.titles(site,host,labels)
 select site,config->>'host',jsonb_build_object('/','Events home','/lab/','Upcoming events','/lab/detail/','Dev meetup','/events/301','Design systems') from new_sites;
insert into core.policies select site,version,config,now() from new_sites;
insert into goals.rules
 select site,name,1,kind,label,unit,engaged,now()-interval '91 days','owner',true from new_sites cross join (values
 ('Events list','page','/','session',false),('City filter','click','city','session',true),
 ('Event detail','page','/events/:id','session',false),('Ticket interest','outbound','tickets','event',true),
 ('Calendar saves','click','calendar','event',true),('Confirmed signup','confirmed','signup','event',true)) g(name,kind,label,unit,engaged);
insert into reporting.saved select site,'funnel','Event discovery','{"steps":["Events list","City filter","Event detail","Ticket interest"],"minutes":30}'::jsonb from new_sites;
insert into reporting.saved select site,'segment','Mobile search','{"channel":"Organic search","device":"Mobile"}'::jsonb from new_sites;
insert into reporting.saved select site,'note','December campaign',jsonb_build_object('day',(now() at time zone zone)::date-4) from new_sites;
select setseed(.42);
create temporary table sim on commit drop as
 with days as(select site,i,zone,(now() at time zone zone)::date-i as day from new_sites cross join generate_series(0,64)i),
 counts as(select *,round((case when site='journal' then 33 else 186 end)*(1+0.14*cos(i*.41)+0.21*random())*
 (case when extract(dow from day) in (0,6) then .67 else 1 end)*(case when i<7 then 1.17 else 1 end))::int n from days),
 base as materialized(select *,row_number() over(partition by site order by day,j)::int idx,
 (day+interval '1 hour'*(case when i=0 then random()*extract(hour from now() at time zone zone) else 6+random()*17 end)) at time zone zone started,
 random() r,random() device,random() city,1+floor(power(random(),1.65)*5)::int len,gen_random_uuid() visit,gen_random_uuid() tab
 from counts cross join lateral generate_series(1,n)j),
 tags as(select *,md5(site||'-'||(case when idx%4=0 then idx-137 else idx end)::text)::uuid browser,
 case when r<.39 then 'Organic search' when r<.61 then 'Direct / unknown' when r<.74 then 'Social' when r<.85 then 'Email' when r<.93 then 'Paid search' when r<.97 then 'AI assistants' else 'Referral' end channel,
 case when device<.55 then 'Mobile' when device<.94 then 'Desktop' else 'Tablet' end dev from base)
 select *,jsonb_build_object('channel',channel,'source',case channel when 'Organic search' then 'google.com' when 'Email' then 'newsletter' when 'Social' then 'linkedin.com' when 'Paid search' then 'google' when 'Referral' then 'github.com' when 'AI assistants' then 'chatgpt.com' else '' end,
 'domain',case channel when 'Organic search' then 'google.com' when 'Social' then 'linkedin.com' when 'Referral' then 'github.com' when 'AI assistants' then 'chatgpt.com' else '' end,
 'campaign',case channel when 'Paid search' then '2103' when 'Email' then 'december' when 'Social' then 'tech-week' else '' end,'medium',case channel when 'Paid search' then 'cpc' when 'Email' then 'email' else '' end) src,
 jsonb_build_object('device',dev,'browser',case when device<.32 then 'Safari' when device<.84 then 'Chrome' when device<.92 then 'Firefox' else 'Edge' end,
 'release',case when i<9 then 'v2.8' else 'v2.7' end,'os',case when device<.32 then 'iPhone' when device<.55 then 'Android' when device<.77 then 'Mac OS' else 'Windows' end,'language','en',
 'country',case when city<.78 then 'NZ' when city<.88 then 'AU' when city<.94 then 'US' when city<.98 then 'GB' else 'SG' end,
 'city',case when city<.38 then 'Auckland' when city<.6 then 'Wellington' when city<.78 then 'Christchurch' when city<.88 then 'Sydney' when city<.94 then 'Seattle' when city<.98 then 'London' else 'Singapore' end) tech
 from tags where started<now()-interval '5 minutes';
insert into core.browsers select distinct on(site,browser) site,browser,md5(browser::text),started,max(started) over(partition by site,browser),src from sim order by site,browser,started;
insert into traffic.visits select site,visit,browser,started,started+interval '44 seconds'*len, row_number() over(partition by site,browser order by started)>1 from sim;
insert into traffic.views(site,id,visit,at,received,tab,parent,route,page,nav,source,tech,active,version)
 select site,md5(visit::text||k)::uuid,visit,started+interval '44 seconds'*(k-1),started+interval '44 seconds'*(k-1),tab,
 case when k>1 then md5(visit::text||(k-1))::uuid end,route,case when route='/events/:id' then '/events/'||(301+idx%12) else route end,
 case when k=1 then 'document' else 'route' end,case when k=1 then src else '{"channel":"Direct / unknown"}'::jsonb end,tech,round(random()*40+3),1
 from sim cross join lateral generate_series(1,len)k cross join lateral(select case when k=1 and idx%10<6 then '/' when k=1 and idx%10=6 or k=3 then '/recent' when k=4 then '/about' else '/events/:id' end route)t;
insert into traffic.events
 select site,gen_random_uuid(),id,at+interval '1 second'*sec,kind,label from traffic.views join new_sites using(site)
 cross join lateral (values('scroll','50',5,.58),('scroll','75',8,.4),('click','city',11,case when route='/' then .56 else 0 end),
 ('impression','tickets',6,case when route='/events/:id' then 1 else 0 end),
 ('outbound','tickets',20,case when route='/events/:id' then .27 else 0 end),
 ('click','calendar',18,case when route='/events/:id' then .12 else 0 end)) e(kind,label,sec,chance) where random()<chance;
insert into goals.outcomes select site,md5(id::text),id,at+interval '25 seconds','signup',null,null from traffic.views join new_sites using(site) where route='/events/:id' and random()<.055;
insert into traffic.metrics select site,id,metric,base*(.42+power(random(),2)*1.65)*(case when tech->>'device'='Mobile' then 1.22 else 1 end),1
 from traffic.views join new_sites using(site) cross join (values('TTFB',320),('LCP',1570),('INP',152),('CLS',.056),('FCP',950),('Load',1950),('Route',362)) t(metric,base)
 where (nav='document')=(metric<>'Route') and (metric<>'INP' or random()<.65);
insert into marketing.facts
 select site,'search','demo',current_date-i,level,label,'','America/Los_Angeles','',round(n*(.72+random()*.4)),n*14,null,case when level not like 'ai%' then 3+random()*9 end
 from new_sites cross join generate_series(1,60)i cross join (values('total','All results',89),('query','tech events nz',32),('query','auckland tech meetups',18),('query','developer conference',9),('page','/',52),('page','/recent',28),('ai','Generative results',14),('ai-page','/',10))r(level,label,n);
insert into marketing.facts select site,'ads','demo',current_date-i,'campaign','Auckland search','2103',zone,'NZD',14+i%7,307+i,2000000*(14+i%7),null from new_sites cross join generate_series(1,60)i;
insert into marketing.runs select distinct site,provider,account,day,true,now() from marketing.facts join new_sites using(site);
-- One genuine recording of the public test fixture, captured by scripts/record-fixture.mjs.
insert into core.browsers select site,md5('demo-browser')::uuid,'fixture',now()-interval '15 minutes',now()-interval '14 minutes','{"channel":"Email","source":"newsletter"}' from new_sites where site='events';
insert into traffic.visits select site,md5('demo-session')::uuid,md5('demo-browser')::uuid,now()-interval '15 minutes',now()-interval '14 minutes',false from new_sites where site='events';
insert into traffic.views(site,id,visit,at,received,tab,route,page,nav,source,tech,active,version,selected,eligible)
select site,md5('demo-recording')::uuid,md5('demo-session')::uuid,now()-interval '15 minutes',now()-interval '15 minutes',gen_random_uuid(),'/lab/','/lab/','document','{"channel":"Email","source":"newsletter","campaign":"december"}','{"browser":"Chrome","device":"Mobile","country":"NZ","release":"v2.8"}',3,1,true,true from new_sites where site='events';
insert into traffic.events select site,gen_random_uuid(),md5('demo-recording')::uuid,now()-interval '15 minutes'+interval '1 second','click','city' from new_sites where site='events';
commit;
analyze traffic.views;
analyze traffic.events;
analyze traffic.visits;
analyze traffic.metrics;
analyze goals.outcomes;
analyze goals.rules;
analyze core.browsers;
