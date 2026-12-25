-- ============================================================================
-- 河北大学 · 七一路校区 3D 校园漫游 — Supabase 留言板建表 + RLS + 防刷 + Realtime
-- 使用方法：打开 Supabase Dashboard -> SQL Editor -> New query -> 粘贴全部内容并点击 Run
-- ============================================================================

-- 1. 创建留言主表 messages
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  building_id text not null check (building_id in ('library', 'd1_teaching', 'south_gate', 'gym', 'kunyu_lake')),
  nickname text not null check (char_length(btrim(nickname)) between 1 and 20),
  content text not null check (char_length(btrim(content)) between 1 and 100),
  likes integer not null default 0 check (likes >= 0),
  created_at timestamptz not null default now()
);

-- 按建筑 + 时间倒序查询索引
create index if not exists idx_messages_building_created
  on public.messages (building_id, created_at desc);

-- 2. 服务端同 IP 防刷日志表（匿名用户不可读取，仅触发器内部写入）
create table if not exists public.message_rate_limits (
  id bigserial primary key,
  client_ip text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_rate_limits_ip_time
  on public.message_rate_limits (client_ip, created_at desc);

alter table public.message_rate_limits enable row level security;
-- 不为 message_rate_limits 创建任何 anon 策略，彻底对外隐藏 IP 记录

-- 3. 同 IP 每分钟最多 3 条留言触发器（SECURITY DEFINER）
create or replace function public.enforce_message_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_headers jsonb;
  v_ip text;
  v_recent_count integer;
begin
  -- 强制初始化 likes = 0，防止伪造初始点赞数
  new.likes := 0;
  new.nickname := btrim(new.nickname);
  new.content := btrim(new.content);

  begin
    v_headers := coalesce(current_setting('request.headers', true), '{}')::jsonb;
  exception when others then
    v_headers := '{}'::jsonb;
  end;

  v_ip := coalesce(
    nullif(trim(split_part(coalesce(v_headers->>'cf-connecting-ip', ''), ',', 1)), ''),
    nullif(trim(split_part(coalesce(v_headers->>'x-forwarded-for', ''), ',', 1)), ''),
    nullif(trim(coalesce(v_headers->>'x-real-ip', '')), ''),
    'unknown'
  );

  -- 顺手清理超过 10 分钟的旧限流记录，保持表体积极小
  delete from public.message_rate_limits
  where created_at < now() - interval '10 minutes';

  select count(*) into v_recent_count
  from public.message_rate_limits
  where client_ip = v_ip
    and created_at >= now() - interval '1 minute';

  if v_recent_count >= 3 then
    raise exception 'RATE_LIMIT: 发言太快啦，同一IP每分钟最多发送3条留言'
      using errcode = 'P0001';
  end if;

  insert into public.message_rate_limits (client_ip) values (v_ip);
  return new;
end;
$$;

drop trigger if exists trg_messages_rate_limit on public.messages;
create trigger trg_messages_rate_limit
  before insert on public.messages
  for each row
  execute function public.enforce_message_rate_limit();

-- 4. 禁止修改留言内容 / 昵称 / 建筑 / 时间，只允许 likes 递增 1
create or replace function public.protect_message_update()
returns trigger
language plpgsql
as $$
begin
  if new.id <> old.id
     or new.building_id <> old.building_id
     or new.nickname <> old.nickname
     or new.content <> old.content
     or new.created_at <> old.created_at then
    raise exception 'FORBIDDEN: 禁止修改留言内容或基础信息，仅允许点赞';
  end if;

  if new.likes <> old.likes + 1 then
    raise exception 'FORBIDDEN: 每次点赞只能 +1';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_messages_protect_update on public.messages;
create trigger trg_messages_protect_update
  before update on public.messages
  for each row
  execute function public.protect_message_update();

-- 5. 开启 messages 表 RLS 策略：允许匿名读、匿名发、匿名点赞（更新 likes），禁止删除与篡改内容
alter table public.messages enable row level security;

drop policy if exists "anon_read_messages" on public.messages;
create policy "anon_read_messages"
  on public.messages
  for select
  to anon, authenticated
  using (true);

drop policy if exists "anon_insert_messages" on public.messages;
create policy "anon_insert_messages"
  on public.messages
  for insert
  to anon, authenticated
  with check (
    char_length(btrim(nickname)) between 1 and 20
    and char_length(btrim(content)) between 1 and 100
    and likes = 0
  );

drop policy if exists "anon_like_messages" on public.messages;
create policy "anon_like_messages"
  on public.messages
  for update
  to anon, authenticated
  using (true)
  with check (likes >= 0);

-- 注意：故意不创建 DELETE 策略，匿名用户与前端永远无法删除留言！

-- 6. 开启 Supabase Realtime 实时订阅（新留言与点赞自动实时推送到所有在线游客）
alter table public.messages replica identity full;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;
