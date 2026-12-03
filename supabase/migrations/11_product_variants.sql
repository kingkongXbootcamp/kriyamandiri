-- ============================================================================
-- Migration: Fitur Varian Produk (product_variants)
-- File: supabase/migrations/11_product_variants.sql
-- ============================================================================

-- 1. Pastikan kolom default pada tabel products tersedia (fallback produk tanpa varian)
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS weight_grams INTEGER NOT NULL DEFAULT 250,
  ADD COLUMN IF NOT EXISTS stock_quantity INTEGER NOT NULL DEFAULT 0;

-- 2. Buat tabel product_variants
CREATE TABLE IF NOT EXISTS public.product_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  name VARCHAR(100) NOT NULL,
  price NUMERIC(12, 2) NOT NULL CHECK (price >= 0),
  weight_grams INTEGER NOT NULL DEFAULT 250 CHECK (weight_grams > 0),
  stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_product_variants_product_id
  ON public.product_variants (product_id);

CREATE INDEX IF NOT EXISTS idx_product_variants_active
  ON public.product_variants (product_id, is_active);

-- 3. Opsional: Kolom referensi varian pada item pesanan & riwayat stok
ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS variant_id UUID NULL REFERENCES public.product_variants(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS variant_name TEXT NULL;

ALTER TABLE public.transaction_items
  ADD COLUMN IF NOT EXISTS variant_id UUID NULL REFERENCES public.product_variants(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS variant_name TEXT NULL;

ALTER TABLE public.stock_movements
  ADD COLUMN IF NOT EXISTS variant_id UUID NULL REFERENCES public.product_variants(id) ON DELETE SET NULL;

-- 4. Aktifkan Row Level Security (RLS) pada product_variants
ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;

-- 4A. Publik dapat melihat varian yang aktif dari produk yang aktif
DROP POLICY IF EXISTS "Public can view active product variants" ON public.product_variants;
CREATE POLICY "Public can view active product variants"
  ON public.product_variants
  FOR SELECT
  USING (
    is_active = true
    AND product_id IN (
      SELECT id FROM public.products WHERE is_active = true
    )
  );

-- 4B. Penjual dapat melihat seluruh varian produk milik tokonya sendiri
DROP POLICY IF EXISTS "Sellers can view own product variants" ON public.product_variants;
CREATE POLICY "Sellers can view own product variants"
  ON public.product_variants
  FOR SELECT
  TO authenticated
  USING (
    product_id IN (
      SELECT p.id
      FROM public.products p
      JOIN public.stores s ON s.id = p.store_id
      WHERE s.user_id = auth.uid()
    )
  );

-- 4C. Penjual dapat menambah varian pada produk milik tokonya sendiri
DROP POLICY IF EXISTS "Sellers can insert own product variants" ON public.product_variants;
CREATE POLICY "Sellers can insert own product variants"
  ON public.product_variants
  FOR INSERT
  TO authenticated
  WITH CHECK (
    product_id IN (
      SELECT p.id
      FROM public.products p
      JOIN public.stores s ON s.id = p.store_id
      WHERE s.user_id = auth.uid()
    )
  );

-- 4D. Penjual dapat mengubah varian pada produk milik tokonya sendiri
DROP POLICY IF EXISTS "Sellers can update own product variants" ON public.product_variants;
CREATE POLICY "Sellers can update own product variants"
  ON public.product_variants
  FOR UPDATE
  TO authenticated
  USING (
    product_id IN (
      SELECT p.id
      FROM public.products p
      JOIN public.stores s ON s.id = p.store_id
      WHERE s.user_id = auth.uid()
    )
  )
  WITH CHECK (
    product_id IN (
      SELECT p.id
      FROM public.products p
      JOIN public.stores s ON s.id = p.store_id
      WHERE s.user_id = auth.uid()
    )
  );

-- 4E. Penjual dapat menghapus varian pada produk milik tokonya sendiri
DROP POLICY IF EXISTS "Sellers can delete own product variants" ON public.product_variants;
CREATE POLICY "Sellers can delete own product variants"
  ON public.product_variants
  FOR DELETE
  TO authenticated
  USING (
    product_id IN (
      SELECT p.id
      FROM public.products p
      JOIN public.stores s ON s.id = p.store_id
      WHERE s.user_id = auth.uid()
    )
  );