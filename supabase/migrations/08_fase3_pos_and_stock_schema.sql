-- ============================================================================
-- FASE 3 (Step 1): Skema Database Modul Kasir POS & Sinkronisasi Stok
-- File: supabase/migrations/08_fase3_pos_and_stock_schema.sql
-- ============================================================================

-- 1. Tambahkan kolom stock_quantity pada tabel products
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS stock_quantity INTEGER NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'products_stock_quantity_non_negative'
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_stock_quantity_non_negative
      CHECK (stock_quantity >= 0);
  END IF;
END $$;

-- 2. Buat tabel transactions (Header Transaksi Kasir POS)
CREATE TABLE IF NOT EXISTS public.transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  total_amount INTEGER NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  payment_method TEXT NOT NULL DEFAULT 'cash'
    CHECK (payment_method IN ('cash', 'qris', 'transfer', 'other')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_transactions_store_id_created_at
  ON public.transactions (store_id, created_at DESC);

-- 3. Buat tabel transaction_items (Detail Item per Transaksi POS)
CREATE TABLE IF NOT EXISTS public.transaction_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id UUID NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL,
  unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  subtotal INTEGER NOT NULL CHECK (subtotal >= 0)
);

CREATE INDEX IF NOT EXISTS idx_transaction_items_transaction_id
  ON public.transaction_items (transaction_id);

CREATE INDEX IF NOT EXISTS idx_transaction_items_product_id
  ON public.transaction_items (product_id);

-- 4. Buat tabel stock_movements (Riwayat Pergerakan Stok Masuk/Keluar)
CREATE TABLE IF NOT EXISTS public.stock_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('in', 'out')),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  reference_id UUID NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_stock_movements_store_id_created_at
  ON public.stock_movements (store_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_stock_movements_product_id_created_at
  ON public.stock_movements (product_id, created_at DESC);

-- 5. Aktifkan Row Level Security (RLS)
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transaction_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;

-- 5A. Policies untuk tabel transactions (Penjual hanya akses tokonya sendiri)
DROP POLICY IF EXISTS "Sellers can view own store transactions" ON public.transactions;
CREATE POLICY "Sellers can view own store transactions"
  ON public.transactions
  FOR SELECT
  USING (
    store_id IN (
      SELECT id FROM public.stores WHERE user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Sellers can insert own store transactions" ON public.transactions;
CREATE POLICY "Sellers can insert own store transactions"
  ON public.transactions
  FOR INSERT
  WITH CHECK (
    store_id IN (
      SELECT id FROM public.stores WHERE user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Sellers can update own store transactions" ON public.transactions;
CREATE POLICY "Sellers can update own store transactions"
  ON public.transactions
  FOR UPDATE
  USING (
    store_id IN (
      SELECT id FROM public.stores WHERE user_id = auth.uid()
    )
  )
  WITH CHECK (
    store_id IN (
      SELECT id FROM public.stores WHERE user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Sellers can delete own store transactions" ON public.transactions;
CREATE POLICY "Sellers can delete own store transactions"
  ON public.transactions
  FOR DELETE
  USING (
    store_id IN (
      SELECT id FROM public.stores WHERE user_id = auth.uid()
    )
  );

-- 5B. Policies untuk tabel transaction_items (Berdasarkan kepemilikan transactions -> stores)
DROP POLICY IF EXISTS "Sellers can view own store transaction items" ON public.transaction_items;
CREATE POLICY "Sellers can view own store transaction items"
  ON public.transaction_items
  FOR SELECT
  USING (
    transaction_id IN (
      SELECT t.id
      FROM public.transactions t
      JOIN public.stores s ON s.id = t.store_id
      WHERE s.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Sellers can insert own store transaction items" ON public.transaction_items;
CREATE POLICY "Sellers can insert own store transaction items"
  ON public.transaction_items
  FOR INSERT
  WITH CHECK (
    transaction_id IN (
      SELECT t.id
      FROM public.transactions t
      JOIN public.stores s ON s.id = t.store_id
      WHERE s.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Sellers can update own store transaction items" ON public.transaction_items;
CREATE POLICY "Sellers can update own store transaction items"
  ON public.transaction_items
  FOR UPDATE
  USING (
    transaction_id IN (
      SELECT t.id
      FROM public.transactions t
      JOIN public.stores s ON s.id = t.store_id
      WHERE s.user_id = auth.uid()
    )
  )
  WITH CHECK (
    transaction_id IN (
      SELECT t.id
      FROM public.transactions t
      JOIN public.stores s ON s.id = t.store_id
      WHERE s.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Sellers can delete own store transaction items" ON public.transaction_items;
CREATE POLICY "Sellers can delete own store transaction items"
  ON public.transaction_items
  FOR DELETE
  USING (
    transaction_id IN (
      SELECT t.id
      FROM public.transactions t
      JOIN public.stores s ON s.id = t.store_id
      WHERE s.user_id = auth.uid()
    )
  );

-- 5C. Policies untuk tabel stock_movements (Penjual hanya akses riwayat stok tokonya sendiri)
DROP POLICY IF EXISTS "Sellers can view own store stock movements" ON public.stock_movements;
CREATE POLICY "Sellers can view own store stock movements"
  ON public.stock_movements
  FOR SELECT
  USING (
    store_id IN (
      SELECT id FROM public.stores WHERE user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Sellers can insert own store stock movements" ON public.stock_movements;
CREATE POLICY "Sellers can insert own store stock movements"
  ON public.stock_movements
  FOR INSERT
  WITH CHECK (
    store_id IN (
      SELECT id FROM public.stores WHERE user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Sellers can update own store stock movements" ON public.stock_movements;
CREATE POLICY "Sellers can update own store stock movements"
  ON public.stock_movements
  FOR UPDATE
  USING (
    store_id IN (
      SELECT id FROM public.stores WHERE user_id = auth.uid()
    )
  )
  WITH CHECK (
    store_id IN (
      SELECT id FROM public.stores WHERE user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Sellers can delete own store stock movements" ON public.stock_movements;
CREATE POLICY "Sellers can delete own store stock movements"
  ON public.stock_movements
  FOR DELETE
  USING (
    store_id IN (
      SELECT id FROM public.stores WHERE user_id = auth.uid()
    )
  );