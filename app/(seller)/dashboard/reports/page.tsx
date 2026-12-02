import React from 'react';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getSalesReport } from '@/actions/reports';
import ReportClient from '@/components/ReportClient';

export const metadata = {
  title: 'Laporan Penjualan & Stok | KRIYAMANDIRI',
  description: 'Analisis omzet gabungan kasir POS dan katalog online, produk terlaris, serta peringatan stok menipis.',
};

export const dynamic = 'force-dynamic';

function getDefault7DaysWibRange(): { startDate: string; endDate: string } {
  const wibOffsetMs = 7 * 60 * 60 * 1000;
  const nowWib = new Date(Date.now() + wibOffsetMs);
  const endDateKey = nowWib.toISOString().slice(0, 10);

  const startWib = new Date(nowWib.getTime() - 6 * 24 * 60 * 60 * 1000);
  const startDateKey = startWib.toISOString().slice(0, 10);

  return {
    startDate: `${startDateKey}T00:00:00+07:00`,
    endDate: `${endDateKey}T23:59:59.999+07:00`,
  };
}

export default async function SellerReportsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login?redirectTo=/dashboard/reports');
  }

  const { data: store } = await supabase.from('stores').select('id, name, slug').eq('user_id', user.id).maybeSingle();

  if (!store) {
    redirect('/dashboard');
  }

  const { startDate, endDate } = getDefault7DaysWibRange();
  const initialReport = await getSalesReport(store.id, startDate, endDate);

  return <ReportClient storeId={store.id} storeName={store.name} initialReport={initialReport} />;
}
