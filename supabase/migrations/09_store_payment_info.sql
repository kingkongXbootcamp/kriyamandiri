-- ============================================================================
-- Migration: Informasi Pembayaran Penjual (Bank & QRIS) pada Tabel stores
-- File: supabase/migrations/09_store_payment_info.sql
-- ============================================================================

ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS bank_name VARCHAR(60) NULL,
  ADD COLUMN IF NOT EXISTS bank_account_number VARCHAR(40) NULL,
  ADD COLUMN IF NOT EXISTS bank_account_name VARCHAR(100) NULL,
  ADD COLUMN IF NOT EXISTS qris_url TEXT NULL;