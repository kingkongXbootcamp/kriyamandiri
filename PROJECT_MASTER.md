# PROJECT MASTER — KRIYAMANDIRI

## 1. Ringkasan Platform

**KRIYAMANDIRI** adalah platform digitalisasi operasional dan katalog toko _mobile-first_ untuk UMKM Indonesia yang menggabungkan:

1. **Katalog Toko Online & Checkout WhatsApp** (publik tanpa login pembeli, dengan pencantuman informasi rekening bank/QRIS penjual langsung di pesan WhatsApp).
2. **Integrasi Logistik & Pengiriman** via Biteship API (cek ongkir otomatis, pickup kurir, pelacakan resi, dan monetisasi komisi platform flat Rp 1.000/pesanan).
3. **Modul Kasir POS Offline & Sinkronisasi Stok Real-Time** (transaksi tunai/QRIS/transfer di toko fisik yang otomatis memotong stok katalog online).
4. **Laporan Penjualan & Peringatan Stok** (rekap omzet gabungan POS + Online, produk terlaris, dan peringatan stok menipis).
5. **Admin Panel Platform Terisolasi** (laporan komisi platform eksklusif dengan autentikasi berlapis).

---

## 2. Arsitektur Teknologi & Struktur Route Group (Next.js 15 App Router)

- **Framework:** Next.js 15 (App Router, Server Components, Server Actions)
- **Database & Auth:** Supabase (PostgreSQL, Row Level Security / RLS, Supabase Auth, Supabase Storage)
- **Logistik:** Biteship REST API (`lib/biteship.ts`)
- **Styling:** Tailwind CSS (Mobile-first UI)
- **Deployment:** Vercel

### Isolasi Struktur Routing (`app/`)

- `middleware.ts` & `lib/supabase/middleware.ts`: Proteksi rute `/dashboard/*` (wajib login penjual) dan `/admin/*` (wajib cocok dengan `ADMIN_EMAIL`, redirect ke `/dashboard` jika bukan admin).
- `app/(main)/`: **Dunia Publik** — Landing page lintas toko (`/`), katalog toko (`/[slug]`), dan checkout (`/[slug]/checkout`) tanpa tautan admin.
- `app/(seller)/dashboard/`: **Dunia Penjual UMKM** — Ringkasan toko (`/dashboard`), kasir POS (`/dashboard/pos`), laporan penjualan & stok (`/dashboard/reports`), manajemen produk (`/dashboard/products`), pesanan masuk & kurir (`/dashboard/orders`), dan profil toko (`/dashboard/profile`).
- `app/(admin)/admin/`: **Dunia Admin Platform** — Dashboard pendapatan komisi (`/admin/revenue`) dengan proteksi berlapis (`ADMIN_EMAIL` + `AdminPasswordGate` via `ADMIN_PASSWORD` dan cookie terisolasi `path: '/admin'`).
- `app/(auth)/`: Halaman masuk (`/login`) dan pendaftaran penjual (`/register`).

---

## 3. Skema Database Utama (`supabase/migrations/`)

1. `stores`: Profil toko UMKM (`id`, `user_id`, `name`, `slug`, `whatsapp_number`, `city`, `origin_postal_code`, `logo_url`, `bank_name`, `bank_account_number`, `bank_account_name`, `qris_url`, `is_active`).
2. `products`: Katalog produk (`id`, `store_id`, `category_id`, `name`, `price`, `weight_grams`, `stock_quantity`, `is_available`, `is_active`, `image_url`).
3. `orders` & `order_items`: Pesanan katalog online beserta ongkos kirim, `platform_fee` (Rp 1.000), dan snapshot item.
4. `shipments`: Data kurir Biteship (`courier_company`, `courier_type`, `waybill_id`, `platform_commission`, `shipment_status`).
5. `platform_revenue`: Catatan audit pendapatan komisi platform per pesanan.
6. `transactions` & `transaction_items`: Transaksi kasir POS offline (`total_amount`, `payment_method`: `cash` | `qris` | `transfer` | `other`).
7. `stock_movements`: Buku besar mutasi stok masuk/keluar (`product_id`, `store_id`, `movement_type`: `in` | `out`, `quantity`, `reference_id`).
