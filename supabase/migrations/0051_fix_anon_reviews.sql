-- ===========================================================================
-- NetLodge — Migration 0051: Fix anon access to published reviews + notification delivery
-- ===========================================================================

-- Allow anon to read published reviews (public property reviews)
grant select on public.reviews to anon;
grant select on public.review_responses to anon;

create policy reviews_select_published_anon on public.reviews
  for select to anon
  using (status = 'published');

create policy review_responses_select_published_anon on public.review_responses
  for select to anon
  using (
    exists (select 1 from public.reviews r where r.id = review_responses.review_id and r.status = 'published')
  );
