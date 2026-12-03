-- ============================================================================
-- Migration: Kolom Aset Toko & Bucket Storage 'store-assets'
-- File: supabase/migrations/10_store_assets_storage.sql
-- ============================================================================

-- 1. Pastikan kolom logo_url, qris_url, dan info bank tersedia di tabel stores
ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS logo_url TEXT NULL,
  ADD COLUMN IF NOT EXISTS bank_name VARCHAR(60) NULL,
  ADD COLUMN IF NOT EXISTS bank_account_number VARCHAR(40) NULL,
  ADD COLUMN IF NOT EXISTS bank_account_name VARCHAR(100) NULL,
  ADD COLUMN IF NOT EXISTS qris_url TEXT NULL;

-- 2. Buat bucket publik 'store-assets' (batas ukuran file 2 MB, khusus gambar)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'store-assets',
  'store-assets',
  true,
  2097152,
  ARRAY['image/webp', 'image/jpeg', 'image/png', 'image/jpg']
)
ON CONFLICT (id) DO UPDATE
SET
  public = true,
  file_size_limit = 2097152,
  allowed_mime_types = ARRAY['image/webp', 'image/jpeg', 'image/png', 'image/jpg'];

-- 3. Policy Storage: Siapa saja (pembeli & WhatsApp) bisa melihat logo & QRIS
DROP POLICY IF EXISTS "Public can view store assets" ON storage.objects;
CREATE POLICY "Public can view store assets"
  ON storage.objects
  FOR SELECT
  USING (bucket_id = 'store-assets');

-- 4. Policy Storage: Penjual hanya bisa upload ke folder user_id miliknya sendiri
DROP POLICY IF EXISTS "Sellers can upload own store assets" ON storage.objects;
CREATE POLICY "Sellers can upload own store assets"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'store-assets'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- 5. Policy Storage: Penjual hanya bisa memperbarui file di folder miliknya
DROP POLICY IF EXISTS "Sellers can update own store assets" ON storage.objects;
CREATE POLICY "Sellers can update own store assets"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'store-assets'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- 6. Policy Storage: Penjual hanya bisa menghapus file di folder miliknya
DROP POLICY IF EXISTS "Sellers can delete own store assets" ON storage.objects;
CREATE POLICY "Sellers can delete own store assets"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'store-assets'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );