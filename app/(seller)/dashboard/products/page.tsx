import React from 'react';
import { notFound, redirect } from 'next/navigation';
import { getAuthenticatedSellerStore, getOwnedProductById } from '@/actions/product';
import ProductForm from '@/components/ProductForm';

export const dynamic = 'force-dynamic';

interface EditProductPageProps {
  params: Promise<{
    id: string;
  }>;
}

export default async function EditProductPage({ params }: EditProductPageProps) {
  const { id } = await params;

  let userId = '';
  try {
    const { user, store } = await getAuthenticatedSellerStore();
    if (!store) {
      redirect('/dashboard');
    }
    userId = user.id;
  } catch {
    redirect(`/login?redirectTo=/dashboard/products/${id}/edit`);
  }

  const product = await getOwnedProductById(id);
  if (!product) {
    notFound();
  }

  return <ProductForm userId={userId} initialData={product} />;
}
