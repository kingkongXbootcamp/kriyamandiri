import React from 'react';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import POSClient, { PosProductItem } from '@/components/POSClient';

export const metadata = {
  title: 'Kasir POS | KRIYAMANDIRI',
  description: 'Modul kasir point-of-sale untuk transaksi toko offline dengan sinkronisasi stok otomatis.',
};

export const dynamic = 'force-dynamic';

export default async function SellerPosPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login?redirectTo=/dashboard/pos');
  }

  // Ambil data toko milik penjual yang sedang login
  const { data: store } = await supabase.from('stores').select('id, name, slug, city').eq('user_id', user.id).maybeSingle();

  if (!store) {
    redirect('/dashboard');
  }

  // Ambil seluruh produk aktif toko beserta stok terkini
  const { data: rawProducts } = await supabase
    .from('products')
    .select('id, name, price, stock_quantity, is_active, is_available, image_url')
    .eq('store_id', store.id)
    .eq('is_active', true)
    .order('name', { ascending: true });

  const products: PosProductItem[] = (rawProducts || []).map((item) => ({
    id: item.id,
    name: item.name,
    price: Math.max(0, Number(item.price) || 0),
    stock_quantity: Math.max(0, Number(item.stock_quantity) || 0),
    is_available: Boolean(item.is_available),
    image_url: item.image_url || null,
  }));

  return (
    <POSClient
      store={{
        id: store.id,
        name: store.name,
        slug: store.slug,
        city: store.city || '',
      }}
      products={products}
    />
  );
}
