-- Study Buddy Supabase Schema
-- Run this in your Supabase Dashboard -> SQL Editor when you are ready to persist profiles & chat history.

create extension if not exists pgcrypto;

-- 1. Student Study Profile (Class, Medium, Syllabus)
create table if not exists public.student_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  student_class text not null default 'Class 9',
  medium text not null default 'English Medium',
  syllabus text not null default 'CBSE/NCERT',
  updated_at timestamptz not null default now()
);

alter table public.student_profiles enable row level security;

create policy "Students can view own profile"
  on public.student_profiles
  for select
  using (auth.uid() = user_id);

create policy "Students can insert own profile"
  on public.student_profiles
  for insert
  with check (auth.uid() = user_id);

create policy "Students can update own profile"
  on public.student_profiles
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 2. Homework Chat Messages & Feedback
create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'model')),
  content text not null,
  has_image boolean not null default false,
  rating text check (rating in ('like', 'dislike')),
  student_class text,
  medium text,
  syllabus text,
  created_at timestamptz not null default now()
);

create index if not exists idx_chat_messages_user_created
  on public.chat_messages (user_id, created_at asc);

alter table public.chat_messages enable row level security;

create policy "Students can view own messages"
  on public.chat_messages
  for select
  using (auth.uid() = user_id);

create policy "Students can insert own messages"
  on public.chat_messages
  for insert
  with check (auth.uid() = user_id);

create policy "Students can update own messages"
  on public.chat_messages
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Students can delete own messages"
  on public.chat_messages
  for delete
  using (auth.uid() = user_id);
