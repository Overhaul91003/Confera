alter table users add column email_verified_at timestamptz;

-- One-time links sent by email.
create table email_tokens (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  purpose text not null check (purpose in ('verify', 'reset')),
  expires_at timestamptz not null
);
create index email_tokens_user_idx on email_tokens(user_id);

-- When on, guests wait until the host lets them in.
alter table meetings add column approval boolean not null default false;

create table join_requests (
  id uuid primary key,
  meeting_id uuid not null references meetings(id) on delete cascade,
  name text not null,
  key_hash text not null unique,
  status text not null default 'waiting' check (status in ('waiting', 'admitted', 'denied')),
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now()
);
create index join_requests_meeting_idx on join_requests(meeting_id, created_at);
