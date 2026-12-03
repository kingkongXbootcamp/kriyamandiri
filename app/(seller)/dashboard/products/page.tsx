import React from 'react';
import { redirect } from 'next/navigation';
import { getAuthenticatedSellerStore, getSellerProducts } from '@/actions/product';
import ProductListClient from '@/components/ProductListClient';

export const metadata = {
  title: 'Daftar Produk | KRIYAMANDIRI',
  description: 'Kelola daftar produk, varian, harga, dan stok toko UMKM Anda.',
};

export const dynamic = 'force-dynamic';

export default async function SellerProductsPage() {
  try {
    const { store } = await getAuthenticatedSellerStore();
    if (!store) {
      redirect('/dashboard');
    }
  } catch {
    redirect('/login?redirectTo=/dashboard/products');
  }

  const products = await getSellerProducts();

  return <ProductListClient initialProducts={products} />;
}
