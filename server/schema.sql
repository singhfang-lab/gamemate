create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  lang text not null default 'en',
  tester boolean not null default false,
  adult_at timestamptz not null, terms_at timestamptz not null, terms_version text not null,
  created_at timestamptz not null default now()
);
create table if not exists codes (
  email text primary key, hash text not null, tries int not null default 0,
  sent_at timestamptz not null default now(), expires_at timestamptz not null
);
create table if not exists logins (
  hash text primary key, user_id uuid not null references users on delete cascade,
  created_at timestamptz not null default now(), expires_at timestamptz not null
);
create index if not exists logins_user on logins (user_id);
-- 领过试用的邮箱只留下不可逆的指纹：删号重注册不能反复领
create table if not exists trials (hash text primary key, at timestamptz not null default now());
create table if not exists limits (key text not null, slot bigint not null, n int not null, primary key (key, slot));

-- 时长：每一笔来源一行，用的时候先用快过期的
create table if not exists grants (
  id bigserial primary key, user_id uuid not null references users on delete cascade,
  source text not null, ref text not null unique,
  seconds int not null check (seconds > 0), left_seconds int not null check (left_seconds >= 0),
  created_at timestamptz not null default now(), expires_at timestamptz
);
create index if not exists grants_user on grants (user_id) where left_seconds > 0;
-- 流水：每次加时长一行；同一局的扣减合并在一行
create table if not exists ledger (
  id bigserial primary key, user_id uuid not null references users on delete cascade,
  grant_id bigint references grants on delete cascade, play_id uuid, seconds int not null, reason text not null,
  at timestamptz not null default now()
);
create index if not exists ledger_user on ledger (user_id, at desc);

create table if not exists plays (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references users on delete cascade,
  state text not null default 'opening' check (state in ('opening','live','ended')),
  call_id text, old_calls text[] not null default '{}', game text,
  created_at timestamptz not null default now(), started_at timestamptz, last_beat timestamptz not null default now(), charged_at timestamptz,
  ended_at timestamptz, reason text, seconds int not null default 0, renewed_at timestamptz
);
create unique index if not exists plays_one on plays (user_id) where state <> 'ended';
create index if not exists plays_open on plays (last_beat) where state <> 'ended';
-- 还没确认挂断的 Google 通话，一直重试到成功
create table if not exists hangups (call_id text primary key, tries int not null default 0, next_at timestamptz not null default now(), created_at timestamptz not null default now(), error text);

-- 成本与用户脱钩：删号后只剩金额，不剩人
create table if not exists costs (
  id bigserial primary key, play_id uuid, kind text not null, model text not null, micros bigint not null,
  tokens jsonb not null default '{}', reported boolean not null default false, at timestamptz not null default now()
);
create index if not exists costs_at on costs (at);
create index if not exists costs_play on costs (play_id);

create table if not exists orders (
  id uuid primary key default gen_random_uuid(), user_id uuid references users on delete set null,
  product text not null, cents int not null, currency text not null, seconds int not null,
  state text not null default 'pending' check (state in ('pending','paid','failed','refunded')),
  provider text not null, provider_ref text, created_at timestamptz not null default now(), paid_at timestamptz
);
create table if not exists subs (
  user_id uuid primary key references users on delete cascade, product text not null, provider text not null, provider_ref text not null unique,
  state text not null check (state in ('active','ended')), period_end timestamptz not null, cancel boolean not null default false
);
create table if not exists events (id text primary key, provider text not null, type text not null, at timestamptz not null default now());

create table if not exists lines (
  id bigserial primary key, user_id uuid not null references users on delete cascade, play_id uuid, role text not null check (role in ('user','ai','look')),
  text text not null, kept boolean not null default false, at timestamptz not null default now()
);
create index if not exists lines_user on lines (user_id, id desc);
create table if not exists bonds (user_id uuid primary key references users on delete cascade, data jsonb not null, version int not null default 0, at timestamptz not null default now());
create table if not exists progress (user_id uuid references users on delete cascade, game text, chapter int, mission text, at timestamptz not null default now(), primary key (user_id, game));
create table if not exists reports (id bigserial primary key, user_id uuid references users on delete set null, text text not null, state text not null default 'open', at timestamptz not null default now());
