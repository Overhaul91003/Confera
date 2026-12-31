create table users (
  id uuid primary key,
  email text not null unique,
  name text not null,
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table sessions (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null
);
create index sessions_user_idx on sessions(user_id);

create table meetings (
  id uuid primary key,
  code text not null unique,
  title text not null,
  owner_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  ended_at timestamptz
);
create index meetings_owner_idx on meetings(owner_id, created_at desc);

-- One row per join. The id doubles as the LiveKit identity.
create table participants (
  id uuid primary key,
  meeting_id uuid not null references meetings(id) on delete cascade,
  user_id uuid references users(id) on delete set null,
  name text not null,
  role text not null check (role in ('host', 'guest')),
  key_hash text not null unique,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  joined_at timestamptz,
  left_at timestamptz
);
create index participants_meeting_idx on participants(meeting_id);
create index participants_user_idx on participants(user_id);

create table messages (
  id uuid primary key,
  meeting_id uuid not null references meetings(id) on delete cascade,
  participant_id uuid not null references participants(id) on delete cascade,
  sender_name text not null,
  body text not null,
  created_at timestamptz not null default now()
);
create index messages_meeting_idx on messages(meeting_id, created_at desc);

create table recordings (
  id uuid primary key,
  meeting_id uuid not null references meetings(id) on delete cascade,
  egress_id text unique,
  status text not null check (status in ('starting', 'active', 'stopping', 'ready', 'failed')),
  file_key text not null,
  created_at timestamptz not null default now(),
  duration_ms bigint,
  size_bytes bigint
);
-- The database, not application code, guarantees one running recording per meeting.
create unique index recordings_one_open_idx on recordings(meeting_id)
  where status in ('starting', 'active', 'stopping');
