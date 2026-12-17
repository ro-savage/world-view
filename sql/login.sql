-- Dashboard identities are global and never share identifiers with measured visitors.
create table if not exists core.users(
 id uuid primary key,
 email text not null unique check (email=lower(btrim(email))),
 role text not null check(role in ('admin','user')),
 google_sub text unique,
 invited_at timestamptz not null default now(),
 last_login timestamptz
);
create table if not exists core.dashboard_sessions(
 digest text primary key,
 user_id uuid not null references core.users on delete cascade,
 expires timestamptz not null
);
create index if not exists dashboard_users on core.dashboard_sessions(user_id);
create index if not exists dashboard_expiry on core.dashboard_sessions(expires);
create table if not exists core.login_attempts(
 digest text primary key,
 browser_digest text not null,
 nonce text not null,
 expires timestamptz not null
);
create index if not exists login_expiry on core.login_attempts(expires);

-- One short-lived consent attempt per dashboard session, separate from sign-in.
create table if not exists core.search_attempts(
 session_hash text primary key references core.dashboard_sessions(digest) on delete cascade,
 site text not null references core.sites, state_hash text unique, verifier_hash text not null,
 expires timestamptz not null, properties text[], sealed bytea
);
create table if not exists marketing.search_connections(
 site text primary key references core.sites, id uuid not null unique,
 account text not null, sealed bytea not null, generative boolean not null,
 queries boolean not null
);
