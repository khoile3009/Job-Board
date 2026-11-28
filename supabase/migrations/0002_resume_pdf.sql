-- Resume as PDF, stored privately, with a parse cache keyed by content hash.
--
-- Flow:
--   1. User uploads a PDF on /profile. The app stores it at resumes/<user_id>/resume.pdf
--      and writes resume_path, resume_sha256, resume_uploaded_at.
--   2. A Claude session (scripts/resume-cache.mjs pending) downloads PDFs whose
--      resume_sha256 differs from resume_parsed_sha256, reads them, and saves the
--      text (scripts/resume-cache.mjs save). Same hash = never parsed again.
--   3. Consumers use profiles.resume (manual text) if set, else resume_text.

-- Storage bucket: private, PDF only, 5 MB.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('resumes', 'resumes', false, 5242880, array['application/pdf'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Each user can only touch files in their own folder (<user_id>/...).
create policy "resumes: owner reads"
  on storage.objects for select to authenticated
  using (bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "resumes: owner inserts"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "resumes: owner updates"
  on storage.objects for update to authenticated
  using (bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "resumes: owner deletes"
  on storage.objects for delete to authenticated
  using (bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text);

-- Profile columns.
alter table public.profiles
  add column resume_path text,
  add column resume_filename text,
  add column resume_sha256 text check (resume_sha256 ~ '^[0-9a-f]{64}$'),
  add column resume_uploaded_at timestamptz,
  -- Parse cache. Written only by the service role (Claude session / daily job).
  add column resume_text text,
  add column resume_parsed_sha256 text,
  add column resume_parsed_at timestamptz;

-- Users may set the upload fields, not the parse cache.
grant update (resume_path, resume_filename, resume_sha256, resume_uploaded_at)
  on public.profiles to authenticated;

-- When the file changes (or is removed), drop the stale parse. A BEFORE trigger
-- can set columns the user has no grant on, so the cache never outlives its file.
create or replace function public.clear_stale_resume_parse()
returns trigger
language plpgsql
as $$
begin
  if new.resume_sha256 is distinct from old.resume_sha256 then
    new.resume_text := null;
    new.resume_parsed_sha256 := null;
    new.resume_parsed_at := null;
  end if;
  return new;
end;
$$;

create trigger profiles_clear_stale_resume_parse
  before update of resume_sha256 on public.profiles
  for each row execute function public.clear_stale_resume_parse();
