# PROJECT PROGRESS — KRIYAMANDIRI

## Status Fase Pengembangan

### Fase 1: Katalog Digital & Checkout WhatsApp — [SELESAI]

- [x] Inisialisasi proyek Next.js 15, Supabase Auth, dan skema dasar (`stores`, `products`, `categories`).
- [x] Halaman beranda pencarian produk lintas toko (`app/(main)/page.tsx`) dan halaman toko (`app/(main)/[slug]/page.tsx`).
- [x] Keranjang belanja interaktif (`CartDrawer`), modal detail produk (`ProductDetailModal`), dan generator pesan pesanan WhatsApp.

### Fase 2: Logistik Biteship & Monetisasi Platform — [SELESAI]

- [x] Integrasi kalkulasi ongkos kirim real-time dan pemesanan kurir via Biteship API (`lib/biteship.ts`, `actions/shipping.ts`).
- [x] Pencatatan pesanan (`orders`, `order_items`, `shipments`) dan komisi platform flat Rp 1.000 (`platform_revenue`).
- [x] Isolasi penuh Route Groups (`(main)`, `(seller)`, `(admin)`, `(auth)`), middleware proteksi admin, dan gerbang `AdminPasswordGate` di `/admin/revenue`.

### Fase 3: Retensi (Modul Kasir POS, Sinkronisasi Stok & Laporan) — [SELESAI]

- [x] **Step 1 — Skema Database POS & Stok (`08_fase3_pos_and_stock_schema.sql`):** Penambahan `products.stock_quantity`, tabel `transactions`, `transaction_items`, `stock_movements`, serta kebijakan RLS per toko.
- [x] **Step 2 — Logika Sinkronisasi Stok (`actions/stock.ts`, `actions/orders.ts`, `actions/pos.ts`):** Implementasi `reduceStock`, `addStock`, `getLowStockProducts`, dan pemotongan stok otomatis baik dari pesanan online maupun transaksi kasir offline.
- [x] **Step 3 — UI Dashboard Kasir POS (`app/(seller)/dashboard/pos/page.tsx`, `components/POSClient.tsx`):** Antarmuka kasir _mobile-first_, keranjang interaktif, pilihan pembayaran (`Cash`, `QRIS`, `Transfer`), kalkulator kembalian, dan struk transaksi.
- [x] **Step 4 — Laporan Penjualan & Stok (`actions/reports.ts`, `app/(seller)/dashboard/reports/page.tsx`, `components/ReportClient.tsx`):** Laporan omzet gabungan (POS + Online), filter periode (`Hari Ini`, `7 Hari`, `30 Hari`), grafik tren harian, Top 5 produk terlaris, dan daftar restok (`stok < 5`).
- [x] **Navigasi & Shortcut Penjual:** Penambahan menu **Kasir** dan **Laporan** di `SellerNavigation.tsx` serta tombol cepat di `app/(seller)/dashboard/page.tsx`.

### Penyempurnaan Pembayaran Langsung Penjual (Direct Payment Info) — [SELESAI]

- [x] **Migration (`09_store_payment_info.sql`):** Penambahan kolom `bank_name`, `bank_account_number`, `bank_account_name`, dan `qris_url` pada tabel `stores`.
- [x] **Profil Toko & WhatsApp Generator (`StoreProfileForm.tsx`, `actions/store.ts`, `lib/whatsapp-generator.ts`):** Form pengaturan rekening bank/QRIS penjual dan pencantuman otomatis pada template pesan WhatsApp pembeli.
