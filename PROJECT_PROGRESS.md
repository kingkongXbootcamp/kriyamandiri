# PROJECT_PROGRESS.md - KRIYAMANDIRI

## Fase 1: MVP Katalog Instan & WhatsApp (Selesai)

- [x] Setup proyek Next.js 15 App Router, TypeScript, Tailwind CSS, dan Supabase
- [x] Autentikasi penjual (Login, Register, Middleware proteksi dashboard, Logout)
- [x] Profil toko (`stores`), validasi slug unik, kode pos toko, dan validasi nomor WhatsApp
- [x] Dashboard penjual mobile-first dengan statistik produk riil
- [x] Manajemen produk (Tambah 3 langkah, Edit, Hapus dengan konfirmasi, Toggle Tersedia/Habis)
- [x] Upload foto kamera/galeri HP dengan kompresi WebP otomatis & pembersihan foto lama di Supabase Storage
- [x] Halaman depan katalog lintas toko (`app/page.tsx`) & halaman katalog per toko (`/[slug]`) dengan Modal Detail Produk
- [x] Keranjang belanja satu toko per sesi dengan validasi stok/harga di server
- [x] Halaman checkout dan formulir data pengiriman pembeli (termasuk kode pos 5 digit)

## Fase 2: Logistik Biteship & Monetisasi Komisi (Selesai)

- [x] **Fase 2.1 – Langkah 1:** Riset & perbandingan API logistik (Biteship vs Shipper) — Dipilih: **Biteship**
- [x] **Fase 2.1 – Langkah 2:** Skema database logistik (`06_fase2_logistics_schema.sql`: perluasan `stores` & `products`, tabel `orders`, `order_items`, `shipments`, dan RLS)
- [x] **Fase 2.1 – Langkah 3:** Layanan klien API Biteship (`types/shipping.ts`, `lib/biteship.ts`, `actions/shipping.ts`) untuk pencarian area, geocoding koordinat, dan cek tarif ongkir reguler & instan
- [x] **Fase 2.1 – Langkah 4:** UI pilihan kurir `ShippingSelector.tsx` (pengelompokan kurir Instan & Reguler) dan integrasi ke `CheckoutClient.tsx`
- [x] **Fase 2.1 – Langkah 5:** Penyimpanan pesanan ke database (`orders`, `order_items`, `shipments`) via `actions/orders.ts` dan pengiriman ringkasan ke WhatsApp penjual
- [x] **Fase 2.1 – Langkah 6:** Dashboard Manajemen Pesanan Penjual (`app/(seller)/dashboard/orders/page.tsx`, `OrderListClient.tsx`, `requestPickup`, `trackShipment`, dan `updateOrderStatus`)
- [x] **Fase 2.2 – Prompt 7:** Sistem Komisi Pengiriman & Monetisasi (`07_fase2_platform_commission.sql` dengan `orders.platform_fee`, `shipments.platform_commission`, tabel audit `platform_revenue`, perhitungan komisi flat Rp 1.000/pesanan di `actions/orders.ts`, dan dashboard admin `app/(admin)/dashboard/revenue/page.tsx`)

## Tahap Selanjutnya (Opsional / Pengembangan Lanjutan)

- [ ] Webhook otomatis Biteship (`POST /api/webhooks/biteship`) untuk pembaruan status resi real-time tanpa klik manual
- [ ] Halaman publik Cek Resi pembeli (`/tracking`) menggunakan RPC `get_public_shipment_tracking`
