import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { BarChart3, Calculator, ClipboardList, ExternalLink, Package, Plus, Settings, ShoppingBag, Store } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import StoreProfileForm from '@/components/StoreProfileForm';

export const metadata = {
  title: 'Dashboard Toko | KRIYAMANDIRI',
  description: 'Kelola produk, pesanan masuk, dan profil toko UMKM Anda.',
};

export const dynamic = 'force-dynamic';

export default async function SellerDashboardPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login?redirectTo=/dashboard');
  }

  // Jika akun yang login adalah Admin platform, langsung arahkan ke /admin/revenue
  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const currentUserEmail = user.email?.trim().toLowerCase();

  if (adminEmail && currentUserEmail === adminEmail) {
    redirect('/admin/revenue');
  }

  // Ambil data toko milik penjual yang sedang login
  const { data: store } = await supabase.from('stores').select('id, name, slug, description, whatsapp_number, city, origin_postal_code, logo_url').eq('user_id', user.id).maybeSingle();

  // Jika pengguna baru menekan "Buka Toko" dan belum punya toko, tampilkan form pendaftaran toko
  if (!store) {
    return <StoreProfileForm initialData={null} />;
  }

  // Ambil ringkasan jumlah produk & pesanan masuk secara paralel
  const [productsRes, ordersRes] = await Promise.all([
    supabase.from('products').select('id, is_available').eq('store_id', store.id).eq('is_active', true),
    supabase.from('orders').select('id, status').eq('store_id', store.id),
  ]);

  const activeProducts = productsRes.data || [];
  const availableProductsCount = activeProducts.filter((p) => p.is_available).length;

  const allOrders = ordersRes.data || [];
  const pendingOrdersCount = allOrders.filter((o) => o.status === 'pending').length;

  return (
    <div className='space-y-5'>
      {/* Header Identitas Toko */}
      <section className='rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs'>
        <div className='flex flex-wrap items-start justify-between gap-3'>
          <div className='flex items-center gap-3'>
            <div className='flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-700'>
              <Store className='h-6 w-6' />
            </div>
            <div>
              <h1 className='text-lg font-extrabold text-slate-900 sm:text-xl'>{store.name}</h1>
              <p className='text-xs text-slate-500'>
                {store.city}
                {store.origin_postal_code ? ` (${store.origin_postal_code})` : ''} • /{store.slug}
              </p>
            </div>
          </div>

          <Link
            href={`/${store.slug}`}
            target='_blank'
            className='inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-extrabold text-emerald-800 transition hover:bg-emerald-100'
          >
            <span>Lihat Katalog Toko</span>
            <ExternalLink className='h-3.5 w-3.5' />
          </Link>
        </div>
      </section>

      {/* Ringkasan Statistik Produk & Pesanan */}
      <section className='grid grid-cols-2 gap-3.5'>
        <div className='rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs'>
          <div className='flex items-center justify-between text-slate-500'>
            <span className='text-xs font-bold'>Produk Aktif</span>
            <Package className='h-4 w-4 text-emerald-600' />
          </div>
          <p className='mt-2 text-2xl font-extrabold text-slate-900'>{activeProducts.length}</p>
          <p className='mt-0.5 text-[11px] text-slate-500'>{availableProductsCount} tersedia untuk dipesan</p>
        </div>

        <div className='rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs'>
          <div className='flex items-center justify-between text-slate-500'>
            <span className='text-xs font-bold'>Pesanan Masuk</span>
            <ShoppingBag className='h-4 w-4 text-amber-600' />
          </div>
          <p className='mt-2 text-2xl font-extrabold text-slate-900'>{allOrders.length}</p>
          <p className='mt-0.5 text-[11px] font-semibold text-amber-700'>{pendingOrdersCount} menunggu konfirmasi</p>
        </div>
      </section>

      {/* Menu Cepat Penjual */}
      <section className='grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3'>
        <Link
          href='/dashboard/pos'
          className='flex items-center justify-between rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 shadow-2xs transition hover:border-emerald-400 hover:bg-emerald-50'
        >
          <div className='flex items-center gap-3'>
            <div className='flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white'>
              <Calculator className='h-5 w-5' />
            </div>
            <div>
              <p className='text-sm font-extrabold text-slate-900'>Buka Kasir</p>
              <p className='text-xs text-slate-600'>POS offline & sinkron stok</p>
            </div>
          </div>
        </Link>

        <Link
          href='/dashboard/reports'
          className='flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs transition hover:border-emerald-300 hover:bg-emerald-50/30'
        >
          <div className='flex items-center gap-3'>
            <div className='flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700'>
              <BarChart3 className='h-5 w-5' />
            </div>
            <div>
              <p className='text-sm font-extrabold text-slate-900'>Lihat Laporan</p>
              <p className='text-xs text-slate-500'>Omzet gabungan & stok menipis</p>
            </div>
          </div>
        </Link>

        <Link
          href='/dashboard/products/new'
          className='flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs transition hover:border-emerald-300 hover:bg-emerald-50/30'
        >
          <div className='flex items-center gap-3'>
            <div className='flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700'>
              <Plus className='h-5 w-5' />
            </div>
            <div>
              <p className='text-sm font-extrabold text-slate-900'>Tambah Produk Baru</p>
              <p className='text-xs text-slate-500'>Upload foto & atur harga</p>
            </div>
          </div>
        </Link>

        <Link
          href='/dashboard/orders'
          className='flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs transition hover:border-emerald-300 hover:bg-emerald-50/30'
        >
          <div className='flex items-center gap-3'>
            <div className='flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700'>
              <ClipboardList className='h-5 w-5' />
            </div>
            <div>
              <p className='text-sm font-extrabold text-slate-900'>Kelola Pesanan</p>
              <p className='text-xs text-slate-500'>Panggil kurir & cetak resi</p>
            </div>
          </div>
        </Link>

        <Link
          href='/dashboard/products'
          className='flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs transition hover:border-emerald-300 hover:bg-emerald-50/30'
        >
          <div className='flex items-center gap-3'>
            <div className='flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700'>
              <Package className='h-5 w-5' />
            </div>
            <div>
              <p className='text-sm font-extrabold text-slate-900'>Daftar Produk</p>
              <p className='text-xs text-slate-500'>Ubah stok, harga, atau hapus</p>
            </div>
          </div>
        </Link>

        <Link
          href='/dashboard/profile'
          className='flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs transition hover:border-emerald-300 hover:bg-emerald-50/30'
        >
          <div className='flex items-center gap-3'>
            <div className='flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700'>
              <Settings className='h-5 w-5' />
            </div>
            <div>
              <p className='text-sm font-extrabold text-slate-900'>Pengaturan Profil Toko</p>
              <p className='text-xs text-slate-500'>WhatsApp, alamat & kode pos</p>
            </div>
          </div>
        </Link>
      </section>
    </div>
  );
}
