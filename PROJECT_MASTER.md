# PROJECT_MASTER.md - KRIYAMANDIRI

## 1. Gambaran Umum Proyek

**KRIYAMANDIRI** adalah platform katalog online _mobile-first_ untuk UMKM Indonesia yang menghubungkan etalase produk instan dengan pemesanan langsung ke WhatsApp penjual, serta dilengkapi integrasi agregator logistik **Biteship** (kurir instan dan reguler) dan model monetisasi komisi pengiriman per paket.

## 2. Stack Teknologi

- **Frontend & Full-stack Framework:** Next.js 15 (App Router), React, TypeScript
- **Styling:** Tailwind CSS (Mobile-First UI)
- **Backend, Database, Auth & Storage:** Supabase (PostgreSQL, Row Level Security, Supabase Auth, Supabase Storage)
- **Agregator Logistik (Fase 2):** Biteship REST API (`maps/areas`, `rates/couriers`, `orders`, `trackings`)
- **Hosting & Deployment:** Vercel

## 3. Arsitektur & Alur Sistem

1. **Fase 1 – Akuisisi & Katalog WhatsApp (Selesai):**
   - Penjual mendaftarkan profil toko (`/[slug]`), kode pos titik penjemputan, dan mengunggah produk maksimal 3 langkah dengan kompresi WebP otomatis.
   - Pembeli membuka beranda lintas toko (`/`) maupun katalog per toko (`/[slug]`) tanpa login, mencari produk, melihat detail produk via modal, dan menambah ke keranjang sesi (1 toko per sesi).
2. **Fase 2 – Logistik Biteship & Monetisasi Komisi (Selesai):**
   - Pembeli mengisi alamat lengkap dan kode pos (5 digit) di halaman checkout (`/[slug]/checkout`), lalu memilih layanan kurir **Instan** (GoSend, GrabExpress, Lalamove, Borzo, Maxim) maupun **Reguler** (JNE, J&T, SiCepat, AnterAja, ID Express, Ninja, Pos) secara real-time.
   - Server Action `createOrder` menyimpan pesanan ke `orders`, snapshot item ke `order_items`, detail kurir ke `shipments`, dan catatan audit komisi ke `platform_revenue`, dengan perhitungan komisi platform flat **Rp 1.000** per pesanan sebelum membuka tautan WhatsApp penjual.
   - Penjual mengelola pesanan masuk, memanggil kurir (`requestPickup`), melacak status (`trackShipment`), dan mencetak resi di `/dashboard/orders`.
   - Administrator platform memantau total pendapatan komisi dari `orders.platform_fee` dan `shipments.platform_commission` melalui `/dashboard/revenue`.

## 4. Struktur Folder Proyek

```text
kriyamandiri/
├── docs/
│   ├── PROJECT_MASTER.md
│   ├── PROJECT_PROGRESS.md
│   └── DATABASE_SCHEMA.md
├── supabase/
│   └── migrations/
│       ├── 01_init_stores.sql
│       ├── 02_init_products.sql
│       ├── 03_products_policies.sql
│       ├── 04_storage_delete_policy.sql
│       ├── 05_public_catalog_rls.sql
│       ├── 06_fase2_logistics_schema.sql
│       └── 07_fase2_platform_commission.sql
├── app/
│   ├── page.tsx
│   ├── middleware.ts
│   ├── (auth)/
│   │   ├── login/page.tsx
│   │   └── register/page.tsx
│   ├── (seller)/
│   │   └── dashboard/
│   │       ├── layout.tsx
│   │       ├── page.tsx
│   │       ├── profile/page.tsx
│   │       ├── orders/page.tsx
│   │       └── products/
│   │           ├── page.tsx
│   │           ├── new/page.tsx
│   │           └── [id]/edit/page.tsx
│   ├── (admin)/
│   │   └── dashboard/
│   │       └── revenue/page.tsx
│   └── [slug]/
│       ├── page.tsx
│       ├── not-found.tsx
│       └── checkout/page.tsx
├── actions/
│   ├── auth.ts
│   ├── store.ts
│   ├── dashboard.ts
│   ├── product.ts
│   ├── cart.ts
│   ├── shipping.ts
│   └── orders.ts
├── components/
│   ├── SellerNavigation.tsx
│   ├── SellerDashboard.tsx
│   ├── StoreProfileForm.tsx
│   ├── ProductImageUploader.tsx
│   ├── ProductForm.tsx
│   ├── ProductListClient.tsx
│   ├── PublicCatalogClient.tsx
│   ├── ProductDetailModal.tsx
│   ├── CartDrawer.tsx
│   ├── ShippingSelector.tsx
│   ├── CheckoutClient.tsx
│   └── OrderListClient.tsx
├── lib/
│   ├── supabase/
│   ├── validators.ts
│   ├── product-validators.ts
│   ├── image-compressor.ts
│   ├── public-catalog.ts
│   ├── cart-utils.ts
│   ├── checkout-validators.ts
│   └── biteship.ts
└── types/
    ├── index.ts
    ├── cart.ts
    ├── checkout.ts
    └── shipping.ts
```
