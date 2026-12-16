-- No traffic facts or browser history are created by replay-only installations.
create table if not exists replay.standalone(
 site text, id uuid, version int not null, digest text not null,
 tab uuid not null, parent uuid, at timestamptz not null, page text not null,
 withdrawn bool not null default false, primary key(site,id),
 foreign key(site,version) references core.policies
);
create index if not exists replay_session on replay.standalone(site,digest,at);
create index if not exists standalone_date on replay.standalone(site,at);
create table if not exists replay.parts(
 site text,view_id uuid,seq int,payload bytea not null,duration int not null,final bool not null,
 primary key(site,view_id,seq),foreign key(site,view_id) references replay.standalone on delete cascade
);
create or replace view replay.segments as
 select site,id,version,tab,parent,at,page,withdrawn,visit::text as grouping_key,false as standalone from traffic.views
 union all
 select site,id,version,tab,parent,at,page,withdrawn,digest,true from replay.standalone;
create or replace view replay.payloads as
 select site,view_id,seq,payload,false as standalone from replay.chunks
 union all select site,view_id,seq,payload,true from replay.parts;
-- Protect against in-flight chunks arriving after a withdrawal.
create table if not exists replay.revoked(
 site text references core.sites, digest text, at timestamptz default now(), primary key(site,digest)
);
