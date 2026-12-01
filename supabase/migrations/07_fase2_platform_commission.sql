-- ============================================================================
-- MIGRASI FASE 2.2 (PROMPT 7.1): SISTEM KOMISI PENGIRIMAN & PENDAPATAN PLATFORM
-- File: supabase/migrations/07_fase2_platform_commission.sql
-- ============================================================================

-- 1. Tambahkan kolom platform_fee (NUMERIC(12,0) DEFAULT 0) di tabel public.orders
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS platform_fee NUMERIC(12, 0) NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'orders_platform_fee_non_negative'
  ) THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_platform_fee_non_negative CHECK (platform_fee >= 0);
  END IF;
END $$;

-- 2. Tambahkan kolom platform_commission (NUMERIC(12,0) DEFAULT 0) di tabel public.shipments
ALTER TABLE public.shipments
  ADD COLUMN IF NOT EXISTS platform_commission NUMERIC(12, 0) NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'shipments_platform_commission_non_negative'
  ) THEN
    ALTER TABLE public.shipments
      ADD CONSTRAINT shipments_platform_commission_non_negative CHECK (platform_commission >= 0);
  END IF;
END $$;

-- 3. Buat tabel public.platform_revenue untuk pencatatan & audit pendapatan platform
CREATE TABLE IF NOT EXISTS public.platform_revenue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
  amount NUMERIC(12, 0) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_platform_revenue_order_id
  ON public.platform_revenue(order_id);

CREATE INDEX IF NOT EXISTS idx_platform_revenue_created_at
  ON public.platform_revenue(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_status_created
  ON public.orders(status, created_at DESC);

-- 4. Hak Akses & Row Level Security (RLS) untuk tabel public.platform_revenue
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT INSERT ON TABLE public.platform_revenue TO anon, authenticated;
GRANT SELECT ON TABLE public.platform_revenue TO authenticated;

ALTER TABLE public.platform_revenue ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Publik dapat mencatat komisi pesanan baru" ON public.platform_revenue;
CREATE POLICY "Publik dapat mencatat komisi pesanan baru"
ON public.platform_revenue
FOR INSERT
TO anon, authenticated
WITH CHECK (
  order_id IS NOT NULL
  AND amount >= 0
);

DROP POLICY IF EXISTS "Pengguna terautentikasi dapat melihat audit komisi" ON public.platform_revenue;
CREATE POLICY "Pengguna terautentikasi dapat melihat audit komisi"
ON public.platform_revenue
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.orders
    JOIN public.stores ON stores.id = orders.store_id
    WHERE orders.id = platform_revenue.order_id
    AND stores.user_id = auth.uid()
  )
);

-- 5. Hapus fungsi RPC versi lama sebelum membuat ulang dengan susunan kolom baru
DROP FUNCTION IF EXISTS public.get_platform_revenue_report();

-- 6. Fungsi RPC Agregasi Pendapatan Komisi Platform (SUM orders.platform_fee & shipments.platform_commission)
CREATE OR REPLACE FUNCTION public.get_platform_revenue_report()
RETURNS TABLE (
  order_id UUID,
  order_code VARCHAR,
  store_id UUID,
  store_name VARCHAR,
  store_slug VARCHAR,
  buyer_name VARCHAR,
  courier_name VARCHAR,
  subtotal_amount NUMERIC,
  shipping_cost NUMERIC,
  order_platform_fee NUMERIC,
  shipment_platform_commission NUMERIC,
  audit_revenue_amount NUMERIC,
  total_amount NUMERIC,
  status VARCHAR,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Akses ditolak. Silakan login terlebih dahulu.';
  END IF;

  RETURN QUERY
  SELECT
    o.id AS order_id,
    o.order_code,
    o.store_id,
    st.name AS store_name,
    st.slug AS store_slug,
    o.buyer_name,
    COALESCE(sh.courier_name, '-'::VARCHAR) AS courier_name,
    o.subtotal_amount,
    o.shipping_cost,
    COALESCE(o.platform_fee, 0) AS order_platform_fee,
    COALESCE(sh.platform_commission, 0) AS shipment_platform_commission,
    COALESCE(pr.amount, 0) AS audit_revenue_amount,
    o.total_amount,
    o.status,
    o.created_at
  FROM public.orders o
  JOIN public.stores st ON st.id = o.store_id
  LEFT JOIN public.shipments sh ON sh.order_id = o.id
  LEFT JOIN public.platform_revenue pr ON pr.order_id = o.id
  ORDER BY o.created_at DESC
  LIMIT 250;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_platform_revenue_report() TO authenticated;