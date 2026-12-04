-- Migration 0011: Provision product-media Storage bucket with authenticated read metadata and backend-only writes
--
-- Security model:
-- 1. Bucket `product-media` is public (`public = true`, 5 MiB limit, JPEG/PNG/WebP) so storefronts
--    and browsers load images directly via /storage/v1/object/public/product-media/... without auth.
-- 2. Direct `anon` SELECT/list access on `storage.objects` is NOT granted, preventing anonymous bucket scraping.
-- 3. Authenticated `SELECT` on `storage.objects` is scoped strictly to `stores/{storeId}/products/{productId}/...`
--    for active store members (`owner`, `manager`, `staff`) or active `super_admin` users.
-- 4. Direct authenticated `INSERT`, `UPDATE`, and `DELETE` policies on `storage.objects` are intentionally omitted
--    (and dropped if previously created). All uploads go through NestJS `POST /stores/:storeId/products/:productId/media/upload-url`
--    (enforcing JwtAuthGuard -> StoreMemberGuard -> PermissionsGuard(`catalog:write`)) which issues a single-path
--    signed upload URL via the server-side admin client, and all deletions go through `DELETE .../media/:mediaId`.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'product-media',
  'product-media',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- NOTE: RLS is enabled by default on storage.objects; do not run ALTER TABLE storage.objects here.

-- Ensure no legacy public listing or direct client write policies remain on product-media objects
drop policy if exists product_media_bucket_select_public on storage.objects;
drop policy if exists product_media_bucket_insert_member on storage.objects;
drop policy if exists product_media_bucket_update_member on storage.objects;
drop policy if exists product_media_bucket_delete_member on storage.objects;

-- Restrict authenticated object SELECT/list metadata to active members of the owning store or platform admins
drop policy if exists product_media_bucket_select_member on storage.objects;
create policy product_media_bucket_select_member on storage.objects
  for select to authenticated
  using (
    bucket_id = 'product-media'
    and case
      when split_part(name, '/', 1) = 'stores'
        and split_part(name, '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
        and split_part(name, '/', 3) = 'products'
        and split_part(name, '/', 4) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
        and split_part(name, '/', 5) <> ''
      then (
        (select private.is_store_member((split_part(name, '/', 2))::uuid, array['owner', 'manager', 'staff']::public.store_role[]))
        or (select private.is_platform_admin())
      )
      else false
    end
  );
