create table if not exists public.wird_reader_progress (
    user_id uuid primary key references auth.users (id) on delete cascade,
    bookmarks jsonb not null default '[]'::jsonb
        check (jsonb_typeof(bookmarks) = 'array'),
    last_read jsonb
        check (last_read is null or jsonb_typeof(last_read) = 'object'),
    updated_at timestamptz not null default now()
);

alter table public.wird_reader_progress enable row level security;

revoke all on public.wird_reader_progress from anon;
grant select, insert, update on public.wird_reader_progress to authenticated;

drop policy if exists "Users can read their own Quran progress"
    on public.wird_reader_progress;
create policy "Users can read their own Quran progress"
    on public.wird_reader_progress for select
    to authenticated
    using ((select auth.uid()) = user_id);

drop policy if exists "Users can create their own Quran progress"
    on public.wird_reader_progress;
create policy "Users can create their own Quran progress"
    on public.wird_reader_progress for insert
    to authenticated
    with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own Quran progress"
    on public.wird_reader_progress;
create policy "Users can update their own Quran progress"
    on public.wird_reader_progress for update
    to authenticated
    using ((select auth.uid()) = user_id)
    with check ((select auth.uid()) = user_id);

create or replace function public.wird_set_progress_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    new.updated_at = now();
    return new;
end;
$$;

drop trigger if exists wird_reader_progress_updated_at
    on public.wird_reader_progress;
create trigger wird_reader_progress_updated_at
    before update on public.wird_reader_progress
    for each row
    execute function public.wird_set_progress_updated_at();
