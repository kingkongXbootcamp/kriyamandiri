import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient as createSupabaseServiceClient } from '@supabase/supabase-js';
import { Calculator, CheckCircle2, Clock, ExternalLink, ShieldCheck, ShoppingBag, Store, Wallet } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { formatRupiah } from '@/lib/cart-utils';
import { isAdminSessionUnlocked } from '@/lib/admin-auth';
import AdminPasswordGate, { AdminLockButton } from '@/components/AdminPasswordGate';

export const metadata = {
  title: 'Pendapatan Komisi Platform | Admin KRIYAMANDIRI',
  description: 'Dashboard admin eksklusif untuk memantau total pendapatan komisi pengiriman KRIYAMANDIRI.',
};

export const dynamic = 'force-dynamic';

interface RevenueOrderItem {
  revenueId: string;
  orderId: string;
  orderCode: string;
  storeName: string;
  storeSlug: string;
  buyerName: string;
  subtotalAmount: number;
  shippingCost: number;
  totalAmount: number;
  commissionAmount: number;
  status: string;
  createdAt: string;
}

interface RawPlatformRevenueRow {
  id: string;
  order_id: string;
  amount: number | string;
  created_at: string;
  orders:
    | {
        id: string;
        order_code: string;
        buyer_name: string;
        subtotal_amount: number | string;
        shipping_cost: number | string;
        total_amount: number | string;
        status: string;
        created_at: string;
        stores: { name: string; slug: string } | Array<{ name: string; slug: string }> | null;
      }
    | Array<{
        id: string;
        order_code: string;
        buyer_name: string;
        subtotal_amount: number | string;
        shipping_cost: number | string;
        total_amount: number | string;
        status: string;
        created_at: string;
        stores: { name: string; slug: string } | Array<{ name: string; slug: string }> | null;
      }>
    | null;
}

const ORDER_STATUS_STYLES: Record<string, { label: string; badgeClass: string }> = {
  pending: {
    label: 'Pending',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
  },
  confirmed: {
    label: 'Dikonfirmasi',
    badgeClass: 'bg-blue-100 text-blue-800 border-blue-200',
  },
  ready_to_ship: {
    label: 'Siap Kirim',
    badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  },
  shipped: {
    label: 'Dikirim',
    badgeClass: 'bg-purple-100 text-purple-800 border-purple-200',
  },
  delivered: {
    label: 'Selesai',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
  cancelled: {
    label: 'Dibatalkan',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
  },
};

function normalizeRevenueRows(rawRows: RawPlatformRevenueRow[]): RevenueOrderItem[] {
  const result: RevenueOrderItem[] = [];

  for (const row of rawRows) {
    const orderObj = Array.isArray(row.orders) ? row.orders[0] : row.orders;
    if (!orderObj) continue;

    const storeObj = Array.isArray(orderObj.stores) ? orderObj.stores[0] : orderObj.stores;

    result.push({
      revenueId: row.id,
      orderId: orderObj.id || row.order_id,
      orderCode: orderObj.order_code,
      storeName: storeObj?.name || 'Toko UMKM',
      storeSlug: storeObj?.slug || '',
      buyerName: orderObj.buyer_name || '-',
      subtotalAmount: Number(orderObj.subtotal_amount) || 0,
      shippingCost: Number(orderObj.shipping_cost) || 0,
      totalAmount: Number(orderObj.total_amount) || 0,
      commissionAmount: Number(row.amount) || 0,
      status: orderObj.status || 'pending',
      createdAt: orderObj.created_at || row.created_at,
    });
  }

  return result;
}

async function fetchPlatformRevenueRecords(): Promise<RevenueOrderItem[]> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  const client =
    supabaseUrl && serviceRoleKey
      ? createSupabaseServiceClient(supabaseUrl, serviceRoleKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        })
      : await createClient();

  const { data, error } = await client
    .from('platform_revenue')
    .select(
      `
      id,
      order_id,
      amount,
      created_at,
      orders!inner (
        id,
        order_code,
        buyer_name,
        subtotal_amount,
        shipping_cost,
        total_amount,
        status,
        created_at,
        stores (
          name,
          slug
        )
      )
    `,
    )
    .order('created_at', { ascending: false })
    .limit(200);

  if (error) {
    console.error('[ADMIN_REVENUE_QUERY_ERROR]', {
      code: error.code,
      message: error.message,
      details: error.details,
    });
    return [];
  }

  return normalizeRevenueRows((data || []) as unknown as RawPlatformRevenueRow[]);
}

function formatDateTimeWIB(isoString: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(isoString));
  } catch {
    return isoString;
  }
}

export default async function AdminRevenuePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login?redirectTo=/admin/revenue');
  }

  // Lapis 1: Validasi email admin sesuai process.env.ADMIN_EMAIL
  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const currentUserEmail = user.email?.trim().toLowerCase();

  if (!adminEmail || currentUserEmail !== adminEmail) {
    redirect('/dashboard');
  }

  // Lapis 2: Validasi sesi password admin (process.env.ADMIN_PASSWORD)
  const unlocked = await isAdminSessionUnlocked(user.id);
  if (!unlocked) {
    return <AdminPasswordGate adminEmail={user.email || adminEmail} />;
  }

  const revenueRecords = await fetchPlatformRevenueRecords();

  const validRecords = revenueRecords.filter((item) => item.status !== 'cancelled');
  const completedRecords = validRecords.filter((item) => item.status === 'delivered');
  const activeProcessRecords = validRecords.filter((item) => item.status !== 'delivered');

  const totalCommissionRevenue = validRecords.reduce((sum, item) => sum + item.commissionAmount, 0);
  const totalOrderCount = validRecords.length;
  const averageCommissionPerOrder = totalOrderCount > 0 ? Math.round(totalCommissionRevenue / totalOrderCount) : 0;

  const realizedCommission = completedRecords.reduce((sum, item) => sum + item.commissionAmount, 0);
  const pendingCommission = activeProcessRecords.reduce((sum, item) => sum + item.commissionAmount, 0);

  return (
    <div className='min-h-screen bg-slate-50'>
      {/* Header Minimalis Khusus Admin */}
      <header className='sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur'>
        <div className='mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6'>
          <div className='flex items-center gap-2.5'>
            <div className='flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-extrabold text-emerald-800'>
              <ShieldCheck className='h-3.5 w-3.5 text-emerald-700' />
              <span>Admin Panel • Kingkong Bootcamp</span>
            </div>
          </div>

          <div className='flex items-center gap-2'>
            <Link
              href='/'
              className='hidden sm:inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100'
            >
              <span>Katalog Publik</span>
              <ExternalLink className='h-3 w-3' />
            </Link>
            <AdminLockButton />
          </div>
        </div>
      </header>

      <main className='mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6'>
        {/* Judul Halaman */}
        <div>
          <h1 className='text-xl font-extrabold text-slate-900 sm:text-2xl'>Laporan Pendapatan Komisi Platform</h1>
          <p className='mt-1 text-xs text-slate-500 sm:text-sm'>
            Rekapitulasi komisi pengiriman KRIYAMANDIRI dari tabel <code className='rounded bg-slate-200/70 px-1.5 py-0.5 font-mono text-[11px] text-slate-800'>platform_revenue</code> yang terhubung
            dengan transaksi pesanan UMKM.
          </p>
        </div>

        {/* ================= BAGIAN 1: RINGKASAN PENDAPATAN KOMISI ================= */}
        <section aria-label='Ringkasan Pendapatan Komisi' className='grid grid-cols-1 gap-4 md:grid-cols-3'>
          {/* Kartu 1: Total Pendapatan Komisi */}
          <div className='rounded-2xl bg-gradient-to-br from-emerald-700 via-emerald-600 to-teal-600 p-5 text-white shadow-md'>
            <div className='flex items-start justify-between gap-3'>
              <div>
                <p className='text-xs font-bold uppercase tracking-wider text-emerald-100'>Total Pendapatan Komisi</p>
                <p className='mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl'>{formatRupiah(totalCommissionRevenue)}</p>
              </div>
              <div className='flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/20 bg-white/15'>
                <Wallet className='h-5 w-5 text-white' />
              </div>
            </div>

            <div className='mt-4 grid grid-cols-2 gap-2 border-t border-white/20 pt-3 text-[11px] text-emerald-50'>
              <div className='flex items-center gap-1.5'>
                <CheckCircle2 className='h-3.5 w-3.5 shrink-0 text-emerald-200' />
                <span>
                  Selesai: <strong>{formatRupiah(realizedCommission)}</strong>
                </span>
              </div>
              <div className='flex items-center gap-1.5'>
                <Clock className='h-3.5 w-3.5 shrink-0 text-amber-200' />
                <span>
                  Proses: <strong>{formatRupiah(pendingCommission)}</strong>
                </span>
              </div>
            </div>
          </div>

          {/* Kartu 2: Jumlah Pesanan */}
          <div className='flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs'>
            <div className='flex items-start justify-between gap-3'>
              <div>
                <p className='text-xs font-bold uppercase tracking-wider text-slate-500'>Jumlah Pesanan</p>
                <p className='mt-2 text-2xl font-extrabold text-slate-900 sm:text-3xl'>
                  {totalOrderCount} <span className='text-sm font-bold text-slate-500'>Pesanan</span>
                </p>
              </div>
              <div className='flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-blue-600'>
                <ShoppingBag className='h-5 w-5' />
              </div>
            </div>

            <p className='mt-4 border-t border-slate-100 pt-3 text-[11px] text-slate-500'>
              <strong>{completedRecords.length}</strong> pesanan terkirim • <strong>{activeProcessRecords.length}</strong> dalam proses
            </p>
          </div>

          {/* Kartu 3: Rata-rata Komisi per Pesanan */}
          <div className='flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs'>
            <div className='flex items-start justify-between gap-3'>
              <div>
                <p className='text-xs font-bold uppercase tracking-wider text-slate-500'>Rata-Rata Komisi / Pesanan</p>
                <p className='mt-2 text-2xl font-extrabold text-slate-900 sm:text-3xl'>{formatRupiah(averageCommissionPerOrder)}</p>
              </div>
              <div className='flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-50 text-amber-600'>
                <Calculator className='h-5 w-5' />
              </div>
            </div>

            <p className='mt-4 border-t border-slate-100 pt-3 text-[11px] text-slate-500'>Dihitung dari total komisi dibagi jumlah pesanan aktif</p>
          </div>
        </section>

        {/* ================= BAGIAN 2: TABEL DAFTAR PESANAN TERBARU & KOMISI ================= */}
        <section aria-label='Daftar Pesanan Terbaru dan Komisi' className='overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs'>
          <div className='flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-4 sm:px-6'>
            <div>
              <h2 className='text-sm font-extrabold text-slate-900 sm:text-base'>Daftar Pesanan Terbaru & Komisi Dihasilkan</h2>
              <p className='mt-0.5 text-xs text-slate-500'>
                Data gabungan tabel <span className='font-semibold text-slate-700'>orders</span> dan <span className='font-semibold text-slate-700'>platform_revenue</span>.
              </p>
            </div>
            <span className='rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700'>{revenueRecords.length} Transaksi</span>
          </div>

          {revenueRecords.length === 0 ? (
            <div className='p-10 text-center'>
              <p className='text-sm font-bold text-slate-800'>Belum ada catatan pendapatan komisi</p>
              <p className='mt-1 text-xs text-slate-500'>Setiap pesanan baru yang dibuat di halaman checkout akan otomatis tercatat di tabel platform_revenue.</p>
            </div>
          ) : (
            <div className='overflow-x-auto'>
              <table className='w-full border-collapse text-left text-xs'>
                <thead>
                  <tr className='border-b border-slate-200 bg-slate-50/80 text-slate-600'>
                    <th className='px-4 py-3 font-bold'>Kode Pesanan</th>
                    <th className='px-4 py-3 font-bold'>Toko UMKM</th>
                    <th className='px-4 py-3 font-bold'>Pembeli</th>
                    <th className='px-4 py-3 font-bold'>Status</th>
                    <th className='px-4 py-3 text-right font-bold'>Subtotal + Ongkir</th>
                    <th className='px-4 py-3 text-right font-bold'>Total Bayar</th>
                    <th className='px-4 py-3 text-right font-bold'>Komisi Platform</th>
                  </tr>
                </thead>
                <tbody className='divide-y divide-slate-100'>
                  {revenueRecords.map((item) => {
                    const statusBadge = ORDER_STATUS_STYLES[item.status] || {
                      label: item.status,
                      badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
                    };
                    const isCancelled = item.status === 'cancelled';

                    return (
                      <tr key={item.revenueId} className='transition hover:bg-slate-50/90'>
                        <td className='px-4 py-3.5 align-top'>
                          <span className='block font-mono font-extrabold text-slate-900'>{item.orderCode}</span>
                          <span className='mt-0.5 block text-[11px] text-slate-400'>{formatDateTimeWIB(item.createdAt)}</span>
                        </td>

                        <td className='px-4 py-3.5 align-top'>
                          <div className='flex items-center gap-1.5 font-bold text-slate-900'>
                            <Store className='h-3.5 w-3.5 shrink-0 text-emerald-600' />
                            <span>{item.storeName}</span>
                          </div>
                          {item.storeSlug && (
                            <Link href={`/${item.storeSlug}`} className='mt-0.5 inline-block text-[11px] text-emerald-700 hover:underline'>
                              /{item.storeSlug}
                            </Link>
                          )}
                        </td>

                        <td className='px-4 py-3.5 align-top font-semibold text-slate-800'>{item.buyerName}</td>

                        <td className='px-4 py-3.5 align-top'>
                          <span className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold ${statusBadge.className}`}>{statusBadge.label}</span>
                        </td>

                        <td className='px-4 py-3.5 text-right align-top text-slate-700'>
                          <span className='block font-semibold'>{formatRupiah(item.subtotalAmount + item.shippingCost)}</span>
                          <span className='block text-[10px] text-slate-400'>Ongkir: {formatRupiah(item.shippingCost)}</span>
                        </td>

                        <td className='px-4 py-3.5 text-right align-top font-bold text-slate-900'>{formatRupiah(item.totalAmount)}</td>

                        <td className={`px-4 py-3.5 text-right align-top font-extrabold ${isCancelled ? 'text-slate-400 line-through' : 'text-emerald-700'}`}>{formatRupiah(item.commissionAmount)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
