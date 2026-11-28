-- ============================================================================
-- BookBridge Library Management System — Supabase PostgreSQL Schema & RLS
-- ============================================================================
-- Run this script inside the Supabase SQL Editor to provision all tables,
-- indexes, constraints, Row Level Security (RLS) policies, atomic transaction
-- functions, and initial sample catalog records.

create extension if not exists "pgcrypto";

-- 1. PROFILES (extends auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null,
  role text not null default 'student' check (role in ('admin', 'librarian', 'student')),
  student_id text unique,
  department text not null default 'General Studies',
  college_name text not null default 'Central University',
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_profiles_role on public.profiles(role);
create index if not exists idx_profiles_student_id on public.profiles(student_id);

-- 2. CATEGORIES
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  slug text not null unique,
  description text not null default '',
  is_sample boolean not null default false,
  created_at timestamptz not null default now()
);

-- 3. BOOKS
create table if not exists public.books (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  author text not null,
  isbn text not null unique,
  category_id uuid references public.categories(id) on delete set null,
  description text not null default '',
  cover_url text not null default '',
  shelf_location text not null default 'Stack A-1',
  published_year integer check (published_year >= 1400 and published_year <= 2100),
  total_copies integer not null default 1 check (total_copies >= 0),
  available_copies integer not null default 1 check (available_copies >= 0 and available_copies <= total_copies),
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_books_category_id on public.books(category_id);
create index if not exists idx_books_title on public.books using gin (to_tsvector('english', title || ' ' || author));

-- 4. BORROW REQUESTS
create table if not exists public.borrow_requests (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'cancelled')),
  notes text not null default '',
  requested_at timestamptz not null default now(),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz
);

create index if not exists idx_borrow_requests_user on public.borrow_requests(user_id, status);
create index if not exists idx_borrow_requests_book on public.borrow_requests(book_id, status);

-- 5. BORROW RECORDS (Circulation Ledger)
create table if not exists public.borrow_records (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid references public.borrow_requests(id) on delete set null,
  issued_by uuid references public.profiles(id) on delete set null,
  issued_at timestamptz not null default now(),
  due_date timestamptz not null,
  returned_at timestamptz,
  status text not null default 'issued' check (status in ('issued', 'returned', 'overdue')),
  is_sample boolean not null default false
);

create index if not exists idx_borrow_records_user on public.borrow_records(user_id, status);
create index if not exists idx_borrow_records_book on public.borrow_records(book_id, status);
create index if not exists idx_borrow_records_due_date on public.borrow_records(due_date) where status = 'issued';

-- 6. ACTIVITY LOGS
create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  summary text not null,
  is_sample boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_activity_logs_created_at on public.activity_logs(created_at desc);

-- ============================================================================
-- Helper Function: Role Check for RLS
-- ============================================================================
create or replace function public.is_staff()
returns boolean
language sql
security definer
stable
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role in ('admin', 'librarian')
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
security definer
stable
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

-- ============================================================================
-- Row Level Security (RLS) Policies
-- ============================================================================
alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.books enable row level security;
alter table public.borrow_requests enable row level security;
alter table public.borrow_records enable row level security;
alter table public.activity_logs enable row level security;

-- Profiles: users read/update own profile; staff read all; admins update roles
create policy "Profiles read own or staff" on public.profiles
  for select using (auth.uid() = id or public.is_staff());
create policy "Profiles update own" on public.profiles
  for update using (auth.uid() = id)
  with check (auth.uid() = id and role = (select role from public.profiles where id = auth.uid()));
create policy "Profiles admin manage all" on public.profiles
  for all using (public.is_admin());

-- Categories & Books: publicly readable; staff/admin manage
create policy "Categories public read" on public.categories for select using (true);
create policy "Categories admin write" on public.categories for all using (public.is_admin());

create policy "Books public read" on public.books for select using (true);
create policy "Books staff write" on public.books for all using (public.is_staff());

-- Borrow Requests: students see/create/cancel own; staff manage all
create policy "Requests read own or staff" on public.borrow_requests
  for select using (auth.uid() = user_id or public.is_staff());
create policy "Requests student insert" on public.borrow_requests
  for insert with check (auth.uid() = user_id);
create policy "Requests student cancel own" on public.borrow_requests
  for update using (auth.uid() = user_id and status = 'pending')
  with check (status = 'cancelled');
create policy "Requests staff manage" on public.borrow_requests
  for all using (public.is_staff());

-- Borrow Records: students read own; staff manage all
create policy "Records read own or staff" on public.borrow_records
  for select using (auth.uid() = user_id or public.is_staff());
create policy "Records staff manage" on public.borrow_records
  for all using (public.is_staff());

-- Activity Logs: staff read only
create policy "Activity logs staff read" on public.activity_logs
  for select using (public.is_staff());

-- ============================================================================
-- Atomic PL/pgSQL Transaction Functions (Prevents Double-Borrowing Race)
-- ============================================================================
create or replace function public.approve_and_issue_book(
  p_request_id uuid,
  p_staff_id uuid,
  p_due_days integer default 14
)
returns uuid
language plpgsql
security definer
as $$
declare
  v_req public.borrow_requests%rowtype;
  v_book public.books%rowtype;
  v_record_id uuid;
begin
  if not exists (select 1 from public.profiles where id = p_staff_id and role in ('admin', 'librarian')) then
    raise exception 'Unauthorized: staff privileges required';
  end if;

  select * into v_req from public.borrow_requests where id = p_request_id for update;
  if not found or v_req.status <> 'pending' then
    raise exception 'Borrow request is not pending';
  end if;

  select * into v_book from public.books where id = v_req.book_id for update;
  if not found or v_book.available_copies < 1 then
    raise exception 'No available copies remaining for this book';
  end if;

  update public.books
  set available_copies = available_copies - 1, updated_at = now()
  where id = v_book.id;

  update public.borrow_requests
  set status = 'approved', reviewed_by = p_staff_id, reviewed_at = now()
  where id = v_req.id;

  insert into public.borrow_records (book_id, user_id, request_id, issued_by, due_date, status)
  values (v_req.book_id, v_req.user_id, v_req.id, p_staff_id, now() + make_interval(days => p_due_days), 'issued')
  returning id into v_record_id;

  insert into public.activity_logs (actor_id, action, entity_type, entity_id, summary)
  values (p_staff_id, 'issue_book', 'borrow_record', v_record_id, 'Approved request and issued "' || v_book.title || '"');

  return v_record_id;
end;
$$;

create or replace function public.return_book_record(
  p_record_id uuid,
  p_staff_id uuid
)
returns void
language plpgsql
security definer
as $$
declare
  v_rec public.borrow_records%rowtype;
begin
  if not exists (select 1 from public.profiles where id = p_staff_id and role in ('admin', 'librarian')) then
    raise exception 'Unauthorized: staff privileges required';
  end if;

  select * into v_rec from public.borrow_records where id = p_record_id for update;
  if not found or v_rec.status = 'returned' then
    raise exception 'Record already returned or not found';
  end if;

  update public.borrow_records
  set status = 'returned', returned_at = now()
  where id = v_rec.id;

  update public.books
  set available_copies = least(total_copies, available_copies + 1), updated_at = now()
  where id = v_rec.book_id;

  -- Smart Waiting List: promote earliest waiting reservation to ready_for_pickup (48h hold)
  update public.book_reservations
  set status = 'ready_for_pickup',
      ready_at = now(),
      expires_at = now() + interval '48 hours'
  where id = (
    select id from public.book_reservations
    where book_id = v_rec.book_id and status = 'waiting'
    order by reserved_at asc
    limit 1
  );

  insert into public.activity_logs (actor_id, action, entity_type, entity_id, summary)
  values (p_staff_id, 'return_book', 'borrow_record', v_rec.id, 'Accepted book return for record ' || v_rec.id);
end;
$$;

-- ============================================================================
-- 7. READING PROGRESS TRACKER
-- ============================================================================
alter table public.books add column if not exists total_pages integer not null default 320 check (total_pages >= 1);

create table if not exists public.reading_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  book_id uuid not null references public.books(id) on delete cascade,
  current_page integer not null default 0 check (current_page >= 0),
  total_pages integer not null default 320 check (total_pages >= 1),
  status text not null default 'reading' check (status in ('not_started', 'reading', 'completed')),
  notes text not null default '',
  started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (user_id, book_id)
);

create index if not exists idx_reading_progress_user on public.reading_progress(user_id);

-- ============================================================================
-- 8. SMART BOOK RESERVATION & WAITING LIST
-- ============================================================================
create table if not exists public.book_reservations (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'waiting' check (status in ('waiting', 'ready_for_pickup', 'fulfilled', 'cancelled', 'expired')),
  queue_position integer not null default 1,
  reserved_at timestamptz not null default now(),
  ready_at timestamptz,
  expires_at timestamptz,
  fulfilled_at timestamptz
);

create index if not exists idx_book_reservations_queue on public.book_reservations(book_id, status, reserved_at);
create index if not exists idx_book_reservations_user on public.book_reservations(user_id, status);

-- ============================================================================
-- 9. READING ACHIEVEMENTS & BADGES
-- ============================================================================
create table if not exists public.achievements (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  title text not null,
  description text not null,
  icon_name text not null default 'award',
  metric_label text not null default 'Progress',
  target_value integer not null default 1
);

create table if not exists public.user_achievements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  achievement_id uuid not null references public.achievements(id) on delete cascade,
  unlocked_at timestamptz not null default now(),
  unique (user_id, achievement_id)
);

alter table public.reading_progress enable row level security;
alter table public.book_reservations enable row level security;
alter table public.achievements enable row level security;
alter table public.user_achievements enable row level security;

create policy "Reading progress own" on public.reading_progress
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Reservations read own or staff" on public.book_reservations
  for select using (auth.uid() = user_id or public.is_staff());
create policy "Reservations student insert" on public.book_reservations
  for insert with check (auth.uid() = user_id);
create policy "Reservations student cancel" on public.book_reservations
  for update using (auth.uid() = user_id and status in ('waiting', 'ready_for_pickup'))
  with check (status = 'cancelled');
create policy "Reservations staff manage" on public.book_reservations
  for all using (public.is_staff());

create policy "Achievements public read" on public.achievements for select using (true);
create policy "User achievements read own or staff" on public.user_achievements
  for select using (auth.uid() = user_id or public.is_staff());

