begin;
select pg_advisory_xact_lock(928319);
create schema if not exists core;
create schema if not exists traffic;
create schema if not exists goals;
create schema if not exists replay;
create schema if not exists marketing;
create schema if not exists reporting;
create table if not exists core.environment(singleton boolean primary key check(singleton),demo boolean not null);
create table if not exists core.sites(
 site text primary key, zone text not null, config jsonb not null, version int not null default 1,
 created timestamptz not null default now());
create table if not exists reporting.titles(
 site text primary key references core.sites,host text not null,labels jsonb not null,updated timestamptz not null default now());
create table if not exists core.policies(
 site text references core.sites, version int, config jsonb not null, changed timestamptz default now(),
 primary key(site,version));
create table if not exists core.grants(
 site text references core.sites, digest text not null, actor text not null, role text not null,
 primary key(site,actor),unique(site,digest));
create table if not exists core.audit(site text, actor text, action text, subject text, at timestamptz default now());
create index if not exists audit_site on core.audit(site,at desc);
create table if not exists core.browsers(
 site text references core.sites, browser uuid, digest text not null, first_seen timestamptz not null,
 last_seen timestamptz not null, original jsonb not null, primary key(site,browser),unique(site,digest));
create table if not exists traffic.visits(
 site text, visit uuid, browser uuid not null, started timestamptz not null, last_seen timestamptz not null, repeat_visit boolean not null,
 primary key(site,visit), foreign key(site,browser) references core.browsers on delete cascade);
alter table traffic.visits add column if not exists sample smallint;
create index if not exists visits_recent on traffic.visits(site,browser,started desc);
create index if not exists visits_started on traffic.visits(site,started);
create table if not exists traffic.dimensions(
 site text,visit uuid,name text,value text not null,at timestamptz not null,seq int not null,
 primary key(site,visit,name), foreign key(site,visit) references traffic.visits on delete cascade
);
create table if not exists traffic.views(
 site text references core.sites, id uuid, visit uuid, at timestamptz not null, received timestamptz not null default now(),
 tab uuid, parent uuid, route text not null, page text not null, nav text not null, source jsonb not null,
 tech jsonb not null, active int not null default 0, version int not null, selected boolean not null default false, eligible boolean not null default false, withdrawn boolean not null default false,
 primary key(site,id),foreign key(site,visit) references traffic.visits on delete cascade);
create index if not exists views_dates on traffic.views(site,at desc);
create index if not exists views_visit on traffic.views(site,visit,at);
create table if not exists traffic.events(
 site text, id uuid, view_id uuid not null, at timestamptz not null, kind text not null, label text not null,
 primary key(site,id),foreign key(site,view_id) references traffic.views on delete cascade);
create index if not exists events_view on traffic.events(site,view_id,at);
create table if not exists traffic.metrics(
 site text, view_id uuid, metric text, val double precision not null, seq int not null,
 primary key(site,view_id,metric),foreign key(site,view_id) references traffic.views on delete cascade);
create table if not exists traffic.exclusions(site text,day date,reason text,n int default 1,primary key(site,day,reason));
create table if not exists goals.rules(
 site text references core.sites, name text, version int, kind text not null, label text not null, unit text not null,
 engaged boolean not null default false, effective timestamptz default now(), owner_id text, enabled bool not null default true,
 primary key(site,name,version));
create table if not exists goals.outcomes(
 site text, key text, view_id uuid, at timestamptz not null default now(),label text not null, amount bigint, currency text,
 primary key(site,key),foreign key(site,view_id) references traffic.views on delete cascade);
create index if not exists outcome_view on goals.outcomes(site,view_id);
create index if not exists outcome_date on goals.outcomes(site,at);
create table if not exists replay.chunks(
 site text, view_id uuid, seq int, payload bytea not null, duration int not null, final boolean not null,
 created timestamptz not null default now(), primary key(site,view_id,seq),
 foreign key(site,view_id) references traffic.views on delete cascade);
create index if not exists replay_expiry on replay.chunks(created);
create table if not exists reporting.saved(site text references core.sites,kind text,name text,data jsonb,primary key(site,kind,name));
create index if not exists latest_view on traffic.views(site,received desc);
create index if not exists visit_live on traffic.visits(site,last_seen);
create index if not exists hit_dates on traffic.events(site,at);
create table if not exists reporting.monthly(site text,month_start date,totals jsonb,primary key(site,month_start));
create table if not exists reporting.daily(site text, day date, totals jsonb, primary key(site,day));
create table if not exists marketing.facts(
 site text references core.sites, provider text, account text, day date, level text, label text, campaign text default '',
 zone text not null,currency text not null default '',clicks bigint not null, impressions bigint not null,cost bigint,position float8,
 primary key(site,provider,account,day,level,label,campaign));
create table if not exists marketing.runs(site text,provider text,account text,day date,ok boolean,at timestamptz default now(), primary key(site,provider,account,day));
create or replace view reporting.pages as
 select p.*,s.browser,s.started,s.last_seen,s.repeat_visit,b.original,b.first_seen
 from traffic.views p left join traffic.visits s using(site,visit) left join core.browsers b using(site,browser);
create or replace view reporting.facts as
 select site,id view_id,at,'page'::text kind,route label,null::bigint amount,null::text currency from traffic.views
 union all select site,view_id,at,kind,label,null,null from traffic.events
 union all select site,view_id,at,'confirmed',label,amount,currency from goals.outcomes;
create or replace function reporting.is_click(text) returns boolean language sql immutable parallel safe as $$
 select $1 in ('click','outbound','download')
$$;
create or replace view reporting.hits as
 select f.*,r.name,r.version rule,r.unit,r.engaged from reporting.facts f join goals.rules r
 on f.site=r.site and (r.kind=f.kind or (r.kind='any-click' and reporting.is_click(f.kind)))
 and (r.label=f.label or r.label='*') and r.enabled and f.at>=r.effective
 where not exists(select from goals.rules newer where newer.site=r.site and newer.name=r.name and newer.version>r.version and newer.effective<=f.at);
create or replace function reporting.depth(labels text[],times timestamptz[],steps text[],minutes float8) returns int language plpgsql immutable as $$
declare n int=0; origin timestamptz; prev timestamptz;
begin
 for i in 1..cardinality(labels) loop
 if labels[i]=steps[n+1] and (prev is null or times[i]>prev) then
 if n=0 then origin=times[i]; end if;
 if times[i]-origin>minutes*interval '1 minute' then exit; end if;
 n=n+1; prev=times[i];
 end if;
 end loop;
 return n;
end $$;
commit;
