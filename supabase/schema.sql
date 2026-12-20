-- Folio Supabase Schema (Auth + Saved Library + Friend Requests + Follows + Real-Time Chat)
-- Run once in: https://supabase.com/dashboard/project/oytmimfmqyzwnehtsvwj/sql/new

-- 1. Public @handle reader profiles (zero email PII exposed)
create table if not exists public.profiles (
  uid uuid primary key references auth.users(id) on delete cascade,
  handle text unique not null check (handle ~ '^[a-z0-9_.]{3,24}$'),
  display_name text not null check (char_length(display_name) between 1 and 60),
  bio text not null default '' check (char_length(bio) <= 160),
  avatar_color text not null default '#111111' check (char_length(avatar_color) between 1 and 24),
  avatar_url text not null default '' check (char_length(avatar_url) <= 600),
  pronouns text not null default '' check (char_length(pronouns) <= 32),
  gender text not null default '' check (char_length(gender) <= 32),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_profiles_handle on public.profiles (handle);

alter table public.profiles enable row level security;

drop policy if exists "profiles_select_authenticated" on public.profiles;
create policy "profiles_select_authenticated"
  on public.profiles for select
  to authenticated
  using (true);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  to authenticated
  with check (auth.uid() = uid);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using (auth.uid() = uid)
  with check (auth.uid() = uid);

-- 2. Saved Wikipedia articles per user
create table if not exists public.saved_articles (
  uid uuid not null references auth.users(id) on delete cascade,
  article_id text not null check (char_length(article_id) between 1 and 128),
  title text not null check (char_length(title) between 1 and 300),
  language text not null default 'en' check (char_length(language) between 2 and 12),
  description text not null default '' check (char_length(description) <= 400),
  extract text not null default '' check (char_length(extract) <= 600),
  thumbnail text not null default '' check (char_length(thumbnail) <= 500),
  saved_at timestamptz not null default now(),
  primary key (uid, article_id)
);

create index if not exists idx_saved_articles_uid_saved_at on public.saved_articles (uid, saved_at desc);

alter table public.saved_articles enable row level security;

drop policy if exists "saved_articles_owner_all" on public.saved_articles;
create policy "saved_articles_owner_all"
  on public.saved_articles for all
  to authenticated
  using (auth.uid() = uid)
  with check (auth.uid() = uid);

-- 3. Friend requests
create table if not exists public.friend_requests (
  request_id text primary key check (request_id = from_uid::text || '_' || to_uid::text),
  from_uid uuid not null references auth.users(id) on delete cascade,
  to_uid uuid not null references auth.users(id) on delete cascade,
  from_handle text not null check (from_handle ~ '^[a-z0-9_.]{3,24}$'),
  to_handle text not null check (to_handle ~ '^[a-z0-9_.]{3,24}$'),
  from_display_name text not null check (char_length(from_display_name) between 1 and 60),
  to_display_name text not null check (char_length(to_display_name) between 1 and 60),
  from_avatar_color text not null default '#111111',
  to_avatar_color text not null default '#27272A',
  status text not null check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (from_uid <> to_uid)
);

create index if not exists idx_friend_requests_to on public.friend_requests (to_uid, status);
create index if not exists idx_friend_requests_from on public.friend_requests (from_uid, status);

alter table public.friend_requests enable row level security;

drop policy if exists "friend_requests_select_participant" on public.friend_requests;
create policy "friend_requests_select_participant"
  on public.friend_requests for select
  to authenticated
  using (auth.uid() = from_uid or auth.uid() = to_uid);

drop policy if exists "friend_requests_insert_sender" on public.friend_requests;
create policy "friend_requests_insert_sender"
  on public.friend_requests for insert
  to authenticated
  with check (auth.uid() = from_uid and status = 'pending');

drop policy if exists "friend_requests_update_participant" on public.friend_requests;
create policy "friend_requests_update_participant"
  on public.friend_requests for update
  to authenticated
  using (auth.uid() = to_uid or auth.uid() = from_uid)
  with check (
    (auth.uid() = to_uid and status in ('accepted', 'declined')) or
    (auth.uid() = from_uid and status = 'pending')
  );

drop policy if exists "friend_requests_delete_participant" on public.friend_requests;
create policy "friend_requests_delete_participant"
  on public.friend_requests for delete
  to authenticated
  using (auth.uid() = from_uid or auth.uid() = to_uid);

-- 4. Followers / Following edges
create table if not exists public.follows (
  follow_id text primary key check (follow_id = follower_uid::text || '_' || following_uid::text),
  follower_uid uuid not null references auth.users(id) on delete cascade,
  following_uid uuid not null references auth.users(id) on delete cascade,
  follower_handle text not null check (follower_handle ~ '^[a-z0-9_.]{3,24}$'),
  following_handle text not null check (following_handle ~ '^[a-z0-9_.]{3,24}$'),
  follower_display_name text not null check (char_length(follower_display_name) between 1 and 60),
  following_display_name text not null check (char_length(following_display_name) between 1 and 60),
  follower_avatar_color text not null default '#111111',
  following_avatar_color text not null default '#27272A',
  created_at timestamptz not null default now(),
  check (follower_uid <> following_uid)
);

create index if not exists idx_follows_follower on public.follows (follower_uid);
create index if not exists idx_follows_following on public.follows (following_uid);

alter table public.follows enable row level security;

drop policy if exists "follows_select_participant" on public.follows;
create policy "follows_select_participant"
  on public.follows for select
  to authenticated
  using (auth.uid() = follower_uid or auth.uid() = following_uid);

drop policy if exists "follows_insert_authorized" on public.follows;
create policy "follows_insert_authorized"
  on public.follows for insert
  to authenticated
  with check (
    auth.uid() = follower_uid or
    (
      auth.uid() = following_uid and
      exists (
        select 1 from public.friend_requests fr
        where fr.from_uid = follower_uid
          and fr.to_uid = auth.uid()
          and fr.status = 'accepted'
      )
    )
  );

drop policy if exists "follows_delete_participant" on public.follows;
create policy "follows_delete_participant"
  on public.follows for delete
  to authenticated
  using (auth.uid() = follower_uid or auth.uid() = following_uid);

-- 5. 1:1 Direct Message & Saved Notes chat threads
create table if not exists public.chats (
  chat_id text primary key check (chat_id = uid_a::text || '_' || uid_b::text),
  uid_a uuid not null references auth.users(id) on delete cascade,
  uid_b uuid not null references auth.users(id) on delete cascade,
  handle_a text not null check (handle_a ~ '^[a-z0-9_.]{3,24}$'),
  handle_b text not null check (handle_b ~ '^[a-z0-9_.]{3,24}$'),
  display_name_a text not null check (char_length(display_name_a) between 1 and 60),
  display_name_b text not null check (char_length(display_name_b) between 1 and 60),
  avatar_color_a text not null default '#111111',
  avatar_color_b text not null default '#27272A',
  last_message_text text not null default '' check (char_length(last_message_text) <= 500),
  last_message_kind text not null default 'text' check (last_message_kind in ('text', 'article')),
  last_sender_uid uuid not null,
  last_message_at timestamptz not null default now(),
  unread_by_uid text not null default '',
  unread_count int not null default 0 check (unread_count between 0 and 10000),
  created_at timestamptz not null default now(),
  check (uid_a <= uid_b)
);

create index if not exists idx_chats_uid_a on public.chats (uid_a);
create index if not exists idx_chats_uid_b on public.chats (uid_b);

alter table public.chats enable row level security;

drop policy if exists "chats_select_participant" on public.chats;
create policy "chats_select_participant"
  on public.chats for select
  to authenticated
  using (auth.uid() = uid_a or auth.uid() = uid_b);

drop policy if exists "chats_insert_participant" on public.chats;
create policy "chats_insert_participant"
  on public.chats for insert
  to authenticated
  with check (
    (auth.uid() = uid_a or auth.uid() = uid_b) and
    last_sender_uid = auth.uid()
  );

drop policy if exists "chats_update_participant" on public.chats;
create policy "chats_update_participant"
  on public.chats for update
  to authenticated
  using (auth.uid() = uid_a or auth.uid() = uid_b)
  with check (auth.uid() = uid_a or auth.uid() = uid_b);

-- 6. Chat messages & shared Wikipedia article cards
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  chat_id text not null references public.chats(chat_id) on delete cascade,
  sender_uid uuid not null references auth.users(id) on delete cascade,
  sender_handle text not null check (sender_handle ~ '^[a-z0-9_.]{3,24}$'),
  kind text not null check (kind in ('text', 'article')),
  text text not null default '' check (char_length(text) <= 2000),
  article_title text not null default '' check (char_length(article_title) <= 300),
  article_lang text not null default '' check (char_length(article_lang) <= 12),
  article_description text not null default '' check (char_length(article_description) <= 400),
  article_extract text not null default '' check (char_length(article_extract) <= 600),
  article_thumbnail text not null default '' check (char_length(article_thumbnail) <= 500),
  created_at timestamptz not null default now(),
  check ((kind = 'article' and char_length(article_title) >= 1) or (kind = 'text' and char_length(text) >= 1))
);

create index if not exists idx_messages_chat_created on public.messages (chat_id, created_at desc);

alter table public.messages enable row level security;

drop policy if exists "messages_select_participant" on public.messages;
create policy "messages_select_participant"
  on public.messages for select
  to authenticated
  using (
    exists (
      select 1 from public.chats c
      where c.chat_id = messages.chat_id
        and (c.uid_a = auth.uid() or c.uid_b = auth.uid())
    )
  );

drop policy if exists "messages_insert_participant" on public.messages;
create policy "messages_insert_participant"
  on public.messages for insert
  to authenticated
  with check (
    auth.uid() = sender_uid and
    exists (
      select 1 from public.chats c
      where c.chat_id = messages.chat_id
        and (c.uid_a = auth.uid() or c.uid_b = auth.uid())
    )
  );

drop policy if exists "messages_delete_sender" on public.messages;
create policy "messages_delete_sender"
  on public.messages for delete
  to authenticated
  using (auth.uid() = sender_uid);

-- 7. Message reactions (Instagram-style hold-to-react emojis)
create table if not exists public.message_reactions (
  chat_id text not null references public.chats(chat_id) on delete cascade,
  message_id text not null,
  uid uuid not null references auth.users(id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 16),
  updated_at timestamptz not null default now(),
  primary key (chat_id, message_id, uid)
);

create index if not exists idx_message_reactions_chat on public.message_reactions (chat_id);

alter table public.message_reactions enable row level security;

drop policy if exists "message_reactions_select_participant" on public.message_reactions;
create policy "message_reactions_select_participant"
  on public.message_reactions for select
  to authenticated
  using (
    exists (
      select 1 from public.chats c
      where c.chat_id = message_reactions.chat_id
        and (c.uid_a = auth.uid() or c.uid_b = auth.uid())
    )
  );

drop policy if exists "message_reactions_upsert_participant" on public.message_reactions;
create policy "message_reactions_upsert_participant"
  on public.message_reactions for all
  to authenticated
  using (
    auth.uid() = uid and
    exists (
      select 1 from public.chats c
      where c.chat_id = message_reactions.chat_id
        and (c.uid_a = auth.uid() or c.uid_b = auth.uid())
    )
  )
  with check (
    auth.uid() = uid and
    exists (
      select 1 from public.chats c
      where c.chat_id = message_reactions.chat_id
        and (c.uid_a = auth.uid() or c.uid_b = auth.uid())
    )
  );

-- 8. Realtime publication & full replica identity for live updates
alter table public.saved_articles replica identity full;
alter table public.friend_requests replica identity full;
alter table public.follows replica identity full;
alter table public.chats replica identity full;
alter table public.messages replica identity full;
alter table public.message_reactions replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'saved_articles'
  ) then
    alter publication supabase_realtime add table public.saved_articles;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'friend_requests'
  ) then
    alter publication supabase_realtime add table public.friend_requests;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'follows'
  ) then
    alter publication supabase_realtime add table public.follows;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chats'
  ) then
    alter publication supabase_realtime add table public.chats;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'message_reactions'
  ) then
    alter publication supabase_realtime add table public.message_reactions;
  end if;
end $$;

-- 9. Optional public storage bucket for chat images & videos
insert into storage.buckets (id, name, public)
values ('chat-media', 'chat-media', true)
on conflict (id) do nothing;

drop policy if exists "chat_media_read_public" on storage.objects;
create policy "chat_media_read_public"
  on storage.objects for select
  to public
  using (bucket_id = 'chat-media');

drop policy if exists "chat_media_upload_authenticated" on storage.objects;
create policy "chat_media_upload_authenticated"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'chat-media' and (
      ((storage.foldername(name))[1] in ('avatars', 'reader-profiles', 'stories') and (storage.foldername(name))[2] = auth.uid()::text)
      or ((storage.foldername(name))[1] = 'profile-meta' and name = 'profile-meta/' || auth.uid()::text || '.json')
      or ((storage.foldername(name))[1] = 'last-active' and name = 'last-active/' || auth.uid()::text || '.json')
      or (
        (storage.foldername(name))[1] = 'handle-login' and exists (
          select 1 from public.profiles p
          where p.uid = auth.uid() and name = 'handle-login/' || p.handle || '.json'
        )
      )
      or (
        (storage.foldername(name))[1] = 'chat-read'
        and name = 'chat-read/' || (storage.foldername(name))[2] || '/' || auth.uid()::text || '.json'
        and exists (
          select 1 from public.chats c
          where c.chat_id = (storage.foldername(name))[2]
            and (c.uid_a = auth.uid() or c.uid_b = auth.uid())
        )
      )
      or (
        (storage.foldername(name))[1] = 'chat-deletes'
        and (
          (storage.foldername(name))[3] = 'me_' || auth.uid()::text
          or (storage.foldername(name))[3] = 'everyone'
        )
        and exists (
          select 1 from public.chats c
          where c.chat_id = (storage.foldername(name))[2]
            and (c.uid_a = auth.uid() or c.uid_b = auth.uid())
        )
      )
      or exists (
        select 1 from public.chats c
        where c.chat_id = (storage.foldername(name))[1]
          and (c.uid_a = auth.uid() or c.uid_b = auth.uid())
      )
      or ((storage.foldername(name))[1] in ('stories-feed', 'stories-deleted', 'stories-activity'))
    )
  );

drop policy if exists "chat_media_update_authenticated" on storage.objects;
create policy "chat_media_update_authenticated"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'chat-media' and (
      owner = auth.uid()
      or ((storage.foldername(name))[1] in ('avatars', 'reader-profiles', 'stories') and (storage.foldername(name))[2] = auth.uid()::text)
      or ((storage.foldername(name))[1] = 'profile-meta' and name = 'profile-meta/' || auth.uid()::text || '.json')
      or ((storage.foldername(name))[1] = 'last-active' and name = 'last-active/' || auth.uid()::text || '.json')
      or (
        (storage.foldername(name))[1] = 'handle-login' and exists (
          select 1 from public.profiles p
          where p.uid = auth.uid() and name = 'handle-login/' || p.handle || '.json'
        )
      )
      or (
        (storage.foldername(name))[1] = 'chat-read'
        and name = 'chat-read/' || (storage.foldername(name))[2] || '/' || auth.uid()::text || '.json'
      )
    )
  )
  with check (
    bucket_id = 'chat-media' and (
      ((storage.foldername(name))[1] in ('avatars', 'reader-profiles', 'stories') and (storage.foldername(name))[2] = auth.uid()::text)
      or ((storage.foldername(name))[1] = 'profile-meta' and name = 'profile-meta/' || auth.uid()::text || '.json')
      or ((storage.foldername(name))[1] = 'last-active' and name = 'last-active/' || auth.uid()::text || '.json')
      or (
        (storage.foldername(name))[1] = 'handle-login' and exists (
          select 1 from public.profiles p
          where p.uid = auth.uid() and name = 'handle-login/' || p.handle || '.json'
        )
      )
      or (
        (storage.foldername(name))[1] = 'chat-read'
        and name = 'chat-read/' || (storage.foldername(name))[2] || '/' || auth.uid()::text || '.json'
        and exists (
          select 1 from public.chats c
          where c.chat_id = (storage.foldername(name))[2]
            and (c.uid_a = auth.uid() or c.uid_b = auth.uid())
        )
      )
      or exists (
        select 1 from public.chats c
        where c.chat_id = (storage.foldername(name))[1]
          and (c.uid_a = auth.uid() or c.uid_b = auth.uid())
      )
      or (owner = auth.uid() and (storage.foldername(name))[1] in ('stories-feed', 'stories-deleted', 'stories-activity'))
    )
  );

drop policy if exists "chat_media_delete_authenticated" on storage.objects;
create policy "chat_media_delete_authenticated"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'chat-media' and (
      owner = auth.uid()
      or ((storage.foldername(name))[1] in ('avatars', 'reader-profiles', 'stories') and (storage.foldername(name))[2] = auth.uid()::text)
      or ((storage.foldername(name))[1] = 'profile-meta' and name = 'profile-meta/' || auth.uid()::text || '.json')
      or ((storage.foldername(name))[1] = 'last-active' and name = 'last-active/' || auth.uid()::text || '.json')
    )
  );

-- 10. Persistent story views & likes (only creator & viewer can read; viewer writes own row)
create table if not exists public.story_activity (
  story_id text not null check (char_length(story_id) between 1 and 128),
  author_uid uuid not null references auth.users(id) on delete cascade,
  viewer_uid uuid not null references auth.users(id) on delete cascade,
  viewer_handle text not null check (viewer_handle ~ '^[a-z0-9_.]{3,24}$'),
  viewer_display_name text not null check (char_length(viewer_display_name) between 1 and 60),
  viewer_avatar_color text not null default '#111111' check (char_length(viewer_avatar_color) between 1 and 24),
  viewed_at timestamptz not null default now(),
  liked boolean not null default false,
  liked_at timestamptz,
  primary key (story_id, viewer_uid),
  check (author_uid <> viewer_uid)
);

create index if not exists idx_story_activity_author_story
  on public.story_activity (author_uid, story_id);

alter table public.story_activity enable row level security;

drop policy if exists "story_activity_select_participant" on public.story_activity;
create policy "story_activity_select_participant"
  on public.story_activity for select
  to authenticated
  using (auth.uid() = author_uid or auth.uid() = viewer_uid);

drop policy if exists "story_activity_insert_viewer" on public.story_activity;
create policy "story_activity_insert_viewer"
  on public.story_activity for insert
  to authenticated
  with check (auth.uid() = viewer_uid and auth.uid() <> author_uid);

drop policy if exists "story_activity_update_viewer" on public.story_activity;
create policy "story_activity_update_viewer"
  on public.story_activity for update
  to authenticated
  using (auth.uid() = viewer_uid)
  with check (auth.uid() = viewer_uid and auth.uid() <> author_uid);

alter table public.story_activity replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'story_activity'
  ) then
    alter publication supabase_realtime add table public.story_activity;
  end if;
end $$;

-- 11. Persistent per-user and for-everyone message deletions
create table if not exists public.message_deletions (
  chat_id text not null references public.chats(chat_id) on delete cascade,
  message_id text not null,
  uid uuid not null references auth.users(id) on delete cascade,
  scope text not null check (scope in ('me', 'everyone')),
  created_at timestamptz not null default now(),
  primary key (chat_id, message_id, uid, scope)
);

create index if not exists idx_message_deletions_chat on public.message_deletions (chat_id);

alter table public.message_deletions enable row level security;

drop policy if exists "message_deletions_select_participant" on public.message_deletions;
create policy "message_deletions_select_participant"
  on public.message_deletions for select
  to authenticated
  using (
    (scope = 'everyone' or auth.uid() = uid) and
    exists (
      select 1 from public.chats c
      where c.chat_id = message_deletions.chat_id
        and (c.uid_a = auth.uid() or c.uid_b = auth.uid())
    )
  );

drop policy if exists "message_deletions_insert_participant" on public.message_deletions;
create policy "message_deletions_insert_participant"
  on public.message_deletions for all
  to authenticated
  using (
    auth.uid() = uid and
    exists (
      select 1 from public.chats c
      where c.chat_id = message_deletions.chat_id
        and (c.uid_a = auth.uid() or c.uid_b = auth.uid())
    )
  )
  with check (
    auth.uid() = uid and
    exists (
      select 1 from public.chats c
      where c.chat_id = message_deletions.chat_id
        and (c.uid_a = auth.uid() or c.uid_b = auth.uid())
    ) and (
      scope = 'me' or exists (
        select 1 from public.messages m
        where m.id::text = message_deletions.message_id
          and m.chat_id = message_deletions.chat_id
          and m.sender_uid = auth.uid()
      )
    )
  );

alter table public.message_deletions replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'message_deletions'
  ) then
    alter publication supabase_realtime add table public.message_deletions;
  end if;
end $$;

-- =============================================================================
-- WHATSAPP-STYLE GROUP CHATS (Target relational schema for groups feature)
-- Note: The live client works immediately via immutable append-only logs in
-- chat-media/stories-feed/groups/* with zero manual migration required.
-- =============================================================================

create table if not exists public.groups (
  group_id text primary key,
  name text not null check (char_length(name) between 1 and 80),
  bio text not null default '' check (char_length(bio) <= 300),
  avatar_url text not null default '',
  avatar_color text not null default '#111111',
  owner_uid uuid not null references auth.users (id) on delete cascade,
  send_permission text not null default 'everyone' check (send_permission in ('everyone', 'admins')),
  last_message_text text not null default '',
  last_message_at bigint not null default 0,
  created_at bigint not null default (extract(epoch from now()) * 1000)::bigint,
  updated_at bigint not null default (extract(epoch from now()) * 1000)::bigint
);

create table if not exists public.group_members (
  group_id text not null references public.groups (group_id) on delete cascade,
  uid uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  joined_at bigint not null default (extract(epoch from now()) * 1000)::bigint,
  primary key (group_id, uid)
);

create table if not exists public.group_messages (
  id text primary key,
  group_id text not null references public.groups (group_id) on delete cascade,
  sender_uid uuid not null references auth.users (id) on delete cascade,
  sender_handle text not null default '',
  sender_display_name text not null default '',
  sender_avatar_color text not null default '#111111',
  sender_avatar_url text not null default '',
  kind text not null default 'text' check (kind in ('text', 'article', 'system')),
  text text not null default '',
  article_title text not null default '',
  article_lang text not null default '',
  article_description text not null default '',
  article_extract text not null default '',
  article_thumbnail text not null default '',
  created_at bigint not null default (extract(epoch from now()) * 1000)::bigint
);

alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_messages enable row level security;

create policy "groups_select_members"
  on public.groups for select
  to authenticated
  using (
    exists (
      select 1 from public.group_members gm
      where gm.group_id = groups.group_id and gm.uid = auth.uid()
    )
  );

create policy "groups_insert_owner"
  on public.groups for insert
  to authenticated
  with check (owner_uid = auth.uid());

create policy "groups_update_admins"
  on public.groups for update
  to authenticated
  using (
    exists (
      select 1 from public.group_members gm
      where gm.group_id = groups.group_id
        and gm.uid = auth.uid()
        and gm.role in ('owner', 'admin')
    )
  );

create policy "group_members_select_members"
  on public.group_members for select
  to authenticated
  using (
    exists (
      select 1 from public.group_members self_gm
      where self_gm.group_id = group_members.group_id and self_gm.uid = auth.uid()
    )
  );

create policy "group_members_insert_admins"
  on public.group_members for insert
  to authenticated
  with check (
    (uid = auth.uid() and role = 'owner') or exists (
      select 1 from public.group_members self_gm
      where self_gm.group_id = group_members.group_id
        and self_gm.uid = auth.uid()
        and self_gm.role in ('owner', 'admin')
    )
  );

create policy "group_members_update_owner_only"
  on public.group_members for update
  to authenticated
  using (
    exists (
      select 1 from public.groups g
      where g.group_id = group_members.group_id and g.owner_uid = auth.uid()
    )
  )
  with check (role in ('admin', 'member'));

create policy "group_members_delete_self_or_admin"
  on public.group_members for delete
  to authenticated
  using (
    uid = auth.uid() or exists (
      select 1 from public.group_members self_gm
      where self_gm.group_id = group_members.group_id
        and self_gm.uid = auth.uid()
        and (
          self_gm.role = 'owner' or
          (self_gm.role = 'admin' and group_members.role = 'member')
        )
    )
  );

create policy "group_messages_select_members"
  on public.group_messages for select
  to authenticated
  using (
    exists (
      select 1 from public.group_members gm
      where gm.group_id = group_messages.group_id and gm.uid = auth.uid()
    )
  );

create policy "group_messages_insert_permitted"
  on public.group_messages for insert
  to authenticated
  with check (
    sender_uid = auth.uid() and exists (
      select 1
      from public.groups g
      join public.group_members gm
        on gm.group_id = g.group_id and gm.uid = auth.uid()
      where g.group_id = group_messages.group_id
        and (
          g.send_permission = 'everyone' or gm.role in ('owner', 'admin')
        )
    )
  );

alter table public.groups replica identity full;
alter table public.group_members replica identity full;
alter table public.group_messages replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'groups'
  ) then
    alter publication supabase_realtime add table public.groups;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'group_members'
  ) then
    alter publication supabase_realtime add table public.group_members;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'group_messages'
  ) then
    alter publication supabase_realtime add table public.group_messages;
  end if;
end $$;



