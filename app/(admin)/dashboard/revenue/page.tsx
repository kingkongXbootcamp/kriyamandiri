import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient as createSupabaseServiceClient } from '@supabase/supabase-js';
import { ArrowLeft, BadgeCheck, Calculator, CheckCircle2, Clock, ShoppingBag, Store, Wallet } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { formatRupiah } from '@/lib/cart-utils';

export const metadata = {
  title: 'Pendapatan Komisi Platform | Admin KRIYAMANDIRI',
  description: 'Laporan total pendapatan komisi pengiriman platform KRIYAMANDIRI dari orders dan shipments.',
};

export const dynamic = 'force-dynamic';

interface RevenueReportRow {
  order_id: string;
  order_code: string;
  store_id: string;
  store_name: string;
  store_slug: string;
  buyer_name: string;
  courier_name: string;
  subtotal_amount: number;
  shipping_cost: number;
  order_platform_fee: number;
  shipment_platform_commission: number;
  audit_revenue_amount: number;
  total_amount: number;
  status: string;
  created_at: string;
}

interface RawOrderJoinRow {
  id: string;
  order_code: string;
  store_id: string;
  buyer_name: string;
  subtotal_amount: number | string;
  shipping_cost: number | string;
  platform_fee: number | string | null;
  total_amount: number | string;
  status: string;
  created_at: string;
  stores: { name: string; slug: string } | Array<{ name: string; slug: string }> | null;
  shipments:
    | { courier_name: string; platform_commission?: number | string | null }
    | Array<{
        courier_name: string;
        platform_commission?: number | string | null;
      }>
    | null;
  platform_revenue?: { amount?: number | string | null } | Array<{ amount?: number | string | null }> | null;
}

const STATUS_BADGE_MAP: Record<string, { label: string; className: string }> = {
  pending: {
    label: 'Pending',
    className: 'bg-amber-100 text-amber-800 border-amber-200',
  },
  confirmed: {
    label: 'Dikonfirmasi',
    className: 'bg-blue-100 text-blue-800 border-blue-200',
  },
  ready_to_ship: {
    label: 'Siap Kirim',
    className: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  },
  shipped: {
    label: 'Dikirim',
    className: 'bg-purple-100 text-purple-800 border-purple-200',
  },
  delivered: {
    label: 'Selesai',
    className: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
  cancelled: {
    label: 'Dibatalkan',
    className: 'bg-rose-100 text-rose-800 border-rose-200',
  },
};

function isAuthorizedAdmin(email?: string | null): boolean {
  const adminEmailsRaw = process.env.ADMIN_EMAILS?.trim();
  if (!adminEmailsRaw) {
    return true;
  }
  if (!email) return false;

  const allowedEmails = new Set(
    adminEmailsRaw
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean),
  );
  return allowedEmails.has(email.toLowerCase());
}

function normalizeRawOrderRow(row: RawOrderJoinRow): RevenueReportRow {
  const storeObj = Array.isArray(row.stores) ? row.stores[0] : row.stores;
  const shipmentObj = Array.isArray(row.shipments) ? row.shipments[0] : row.shipments;
  const revenueObj = Array.isArray(row.platform_revenue) ? row.platform_revenue[0] : row.platform_revenue;

  const orderFee = Number(row.platform_fee) || 0;
  const shipmentCommission = Number(shipmentObj?.platform_commission) || 0;
  const auditAmount = Number(revenueObj?.amount) || 0;

  return {
    order_id: row.id,
    order_code: row.order_code,
    store_id: row.store_id,
    store_name: storeObj?.name || 'Toko UMKM',
    store_slug: storeObj?.slug || '',
    buyer_name: row.buyer_name || '-',
    courier_name: shipmentObj?.courier_name || '-',
    subtotal_amount: Number(row.subtotal_amount) || 0,
    shipping_cost: Number(row.shipping_cost) || 0,
    order_platform_fee: orderFee,
    shipment_platform_commission: shipmentCommission,
    audit_revenue_amount: auditAmount,
    total_amount: Number(row.total_amount) || 0,
    status: row.status,
    created_at: row.created_at,
  };
}

async function getPlatformRevenueData(): Promise<{
  rows: RevenueReportRow[];
  sourceLabel: string;
}> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  // 1. Query langsung lintas seluruh toko via Service Role Key (jika tersedia di environment server)
  if (supabaseUrl && serviceRoleKey) {
    const adminClient = createSupabaseServiceClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data, error } = await adminClient
      .from('orders')
      .select(
        `
        id,
        order_code,
        store_id,
        buyer_name,
        subtotal_amount,
        shipping_cost,
        platform_fee,
        total_amount,
        status,
        created_at,
        stores ( name, slug ),
        shipments ( courier_name, platform_commission ),
        platform_revenue ( amount )
      `,
      )
      .order('created_at', { ascending: false })
      .limit(250);

    if (!error && Array.isArray(data)) {
      return {
        rows: (data as unknown as RawOrderJoinRow[]).map(normalizeRawOrderRow),
        sourceLabel: 'Semua Toko (Admin Global)',
      };
    }
  }

  // 2. Jalur kedua: RPC get_platform_revenue_report() dari migrasi SQL 07
  const serverSupabase = await createClient();
  const { data: rpcRows, error: rpcError } = await serverSupabase.rpc('get_platform_revenue_report');

  if (!rpcError && Array.isArray(rpcRows)) {
    const normalized = (rpcRows as RevenueReportRow[]).map((row) => ({
      ...row,
      subtotal_amount: Number(row.subtotal_amount) || 0,
      shipping_cost: Number(row.shipping_cost) || 0,
      order_platform_fee: Number(row.order_platform_fee) || 0,
      shipment_platform_commission: Number(row.shipment_platform_commission) || 0,
      audit_revenue_amount: Number(row.audit_revenue_amount) || 0,
      total_amount: Number(row.total_amount) || 0,
    }));

    return {
      rows: normalized,
      sourceLabel: 'Semua Toko (RPC Report)',
    };
  }

  // 3. Fallback: query RLS berdasarkan akun yang sedang login
  const { data: fallbackRows } = await serverSupabase
    .from('orders')
    .select(
      `
      id,
      order_code,
      store_id,
      buyer_name,
      subtotal_amount,
      shipping_cost,
      platform_fee,
      total_amount,
      status,
      created_at,
      stores ( name, slug ),
      shipments ( courier_name, platform_commission )
    `,
    )
    .order('created_at', { ascending: false })
    .limit(250);

  return {
    rows: ((fallbackRows || []) as unknown as RawOrderJoinRow[]).map(normalizeRawOrderRow),
    sourceLabel: 'Toko Akun Aktif',
  };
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

export default async function AdminRevenueDashboardPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  if (!isAuthorizedAdmin(user.email)) {
    return (
      <div className='min-h-screen bg-slate-50 flex items-center justify-center p-4'>
        <div className='max-w-md w-full bg-white rounded-2xl border border-slate-200 p-6 text-center shadow-sm space-y-3'>
          <h1 className='text-base font-extrabold text-slate-900'>Akses Ditolak (Khusus Admin)</h1>
          <p className='text-xs text-slate-500 leading-relaxed'>
            Email <strong>{user.email}</strong> tidak memiliki izin untuk membuka laporan pendapatan platform.
          </p>
          <div className='pt-2'>
            <Link href='/dashboard' className='inline-flex items-center justify-center px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition'>
              Kembali ke Dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const { rows: allOrders, sourceLabel } = await getPlatformRevenueData();

  // Hitung SUM(orders.platform_fee) & SUM(shipments.platform_commission) untuk pesanan valid (non-cancelled)
  const validOrders = allOrders.filter((row) => row.status !== 'cancelled');
  const deliveredOrders = validOrders.filter((row) => row.status === 'delivered');
  const ongoingOrders = validOrders.filter((row) => row.status !== 'delivered');

  const sumOrdersPlatformFee = validOrders.reduce((acc, row) => acc + row.order_platform_fee, 0);
  const sumShipmentsCommission = validOrders.reduce((acc, row) => acc + row.shipment_platform_commission, 0);

  // Gunakan nilai maksimum terverifikasi antara orders.platform_fee dan shipments.platform_commission
  const totalCommissionRevenue = Math.max(sumOrdersPlatformFee, sumShipmentsCommission);

  const totalOrdersCount = validOrders.length;
  const averageCommissionPerOrder = totalOrdersCount > 0 ? Math.round(totalCommissionRevenue / totalOrdersCount) : 0;

  const realizedCommission = deliveredOrders.reduce((acc, row) => acc + Math.max(row.order_platform_fee, row.shipment_platform_commission), 0);
  const ongoingCommission = ongoingOrders.reduce((acc, row) => acc + Math.max(row.order_platform_fee, row.shipment_platform_commission), 0);

  const isLedgerSynced = sumOrdersPlatformFee === sumShipmentsCommission;

  return (
    <div className='min-h-screen bg-slate-50'>
      {/* Sticky Top Header */}
      <header className='sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur'>
        <div className='mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6'>
          <Link href='/dashboard' className='inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 transition hover:text-emerald-700'>
            <ArrowLeft className='h-4 w-4' />
            <span>Kembali ke Dashboard</span>
          </Link>

          <div className='flex items-center gap-2'>
            <span className='hidden text-[11px] font-medium text-slate-500 sm:inline'>{sourceLabel}</span>
            <span className='rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-extrabold text-emerald-700'>Admin Revenue</span>
          </div>
        </div>
      </header>

      <main className='mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6'>
        {/* Judul Halaman */}
        <div className='flex flex-wrap items-start justify-between gap-3'>
          <div>
            <h1 className='text-xl font-extrabold text-slate-900 sm:text-2xl'>Dashboard Pendapatan Komisi Pengiriman</h1>
            <p className='mt-0.5 text-xs text-slate-500 sm:text-sm'>
              Rekapitulasi komisi flat Rp 1.000 per paket dari tabel <code className='rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[11px] text-slate-800'>orders.platform_fee</code> dan{' '}
              <code className='rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[11px] text-slate-800'>shipments.platform_commission</code>.
            </p>
          </div>

          <div className='inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs'>
            <BadgeCheck className={`h-4 w-4 ${isLedgerSynced ? 'text-emerald-600' : 'text-amber-500'}`} />
            <span>{isLedgerSynced ? 'Sinkronisasi Orders & Shipments Valid' : 'Perlu Rekonsiliasi Komisi'}</span>
          </div>
        </div>

        {/* ================= BAGIAN 1: 3 KARTU RINGKASAN UTAMA ================= */}
        <section aria-label='Ringkasan Pendapatan Komisi' className='grid grid-cols-1 gap-4 md:grid-cols-3'>
          {/* Kartu 1: Total Pendapatan Komisi */}
          <div className='rounded-2xl bg-gradient-to-br from-emerald-700 via-emerald-600 to-teal-600 p-5 text-white shadow-md'>
            <div className='flex items-start justify-between gap-2'>
              <div>
                <p className='text-xs font-bold uppercase tracking-wider text-emerald-100'>Total Pendapatan Komisi</p>
                <p className='mt-1.5 text-2xl font-extrabold tracking-tight sm:text-3xl'>{formatRupiah(totalCommissionRevenue)}</p>
              </div>
              <div className='flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/15'>
                <Wallet className='h-5 w-5 text-white' />
              </div>
            </div>

            <div className='mt-4 space-y-1 border-t border-white/20 pt-3 text-[11px] text-emerald-100'>
              <div className='flex items-center justify-between'>
                <span>SUM(orders.platform_fee):</span>
                <strong className='font-mono text-white'>{formatRupiah(sumOrdersPlatformFee)}</strong>
              </div>
              <div className='flex items-center justify-between'>
                <span>SUM(shipments.platform_commission):</span>
                <strong className='font-mono text-white'>{formatRupiah(sumShipmentsCommission)}</strong>
              </div>
            </div>
          </div>

          {/* Kartu 2: Jumlah Pesanan */}
          <div className='flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs'>
            <div className='flex items-start justify-between gap-2'>
              <div>
                <p className='text-xs font-bold uppercase tracking-wider text-slate-500'>Jumlah Pesanan Berkomisi</p>
                <p className='mt-1.5 text-2xl font-extrabold text-slate-900 sm:text-3xl'>
                  {totalOrdersCount} <span className='text-sm font-bold text-slate-500'>Pesanan</span>
                </p>
              </div>
              <div className='flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600'>
                <ShoppingBag className='h-5 w-5' />
              </div>
            </div>

            <div className='mt-4 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-[11px]'>
              <div className='flex items-center gap-1.5 text-emerald-700'>
                <CheckCircle2 className='h-3.5 w-3.5 shrink-0' />
                <span>
                  Selesai: <strong>{deliveredOrders.length}</strong>
                </span>
              </div>
              <div className='flex items-center gap-1.5 text-amber-700'>
                <Clock className='h-3.5 w-3.5 shrink-0' />
                <span>
                  Proses: <strong>{ongoingOrders.length}</strong>
                </span>
              </div>
            </div>
          </div>

          {/* Kartu 3: Rata-rata Komisi per Pesanan */}
          <div className='flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs'>
            <div className='flex items-start justify-between gap-2'>
              <div>
                <p className='text-xs font-bold uppercase tracking-wider text-slate-500'>Rata-Rata Komisi / Pesanan</p>
                <p className='mt-1.5 text-2xl font-extrabold text-slate-900 sm:text-3xl'>{formatRupiah(averageCommissionPerOrder)}</p>
              </div>
              <div className='flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600'>
                <Calculator className='h-5 w-5' />
              </div>
            </div>

            <div className='mt-4 space-y-1 border-t border-slate-100 pt-3 text-[11px] text-slate-600'>
              <div className='flex items-center justify-between'>
                <span>Komisi Terealisasi (Selesai):</span>
                <strong className='text-emerald-700'>{formatRupiah(realizedCommission)}</strong>
              </div>
              <div className='flex items-center justify-between'>
                <span>Komisi Dalam Proses:</span>
                <strong className='text-amber-700'>{formatRupiah(ongoingCommission)}</strong>
              </div>
            </div>
          </div>
        </section>

        {/* ================= BAGIAN 2: TABEL DAFTAR PESANAN & KOMISI ================= */}
        <section aria-label='Daftar Pesanan Terbaru dan Komisi' className='overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs'>
          <div className='flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-4 sm:px-6'>
            <div>
              <h2 className='text-sm font-extrabold text-slate-900 sm:text-base'>Daftar Pesanan Terbaru & Komisi Pengiriman</h2>
              <p className='mt-0.5 text-xs text-slate-500'>Menampilkan rincian transaksi pesanan beserta komisi yang tercatat di database.</p>
            </div>
            <span className='rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700'>Total {allOrders.length} Baris</span>
          </div>

          {allOrders.length === 0 ? (
            <div className='p-10 text-center'>
              <p className='text-sm font-bold text-slate-800'>Belum ada data pesanan tercatat</p>
              <p className='mt-1 text-xs text-slate-500'>Komisi pengiriman akan otomatis muncul setelah pembeli membuat pesanan dari halaman checkout.</p>
            </div>
          ) : (
            <div className='overflow-x-auto'>
              <table className='w-full border-collapse text-left text-xs'>
                <thead>
                  <tr className='border-b border-slate-200 bg-slate-50/80 text-slate-600'>
                    <th className='px-4 py-3 font-bold'>Kode Pesanan</th>
                    <th className='px-4 py-3 font-bold'>Toko UMKM</th>
                    <th className='px-4 py-3 font-bold'>Pembeli & Kurir</th>
                    <th className='px-4 py-3 font-bold'>Status</th>
                    <th className='px-4 py-3 text-right font-bold'>Subtotal + Ongkir</th>
                    <th className='px-4 py-3 text-right font-bold'>Komisi (Orders)</th>
                    <th className='px-4 py-3 text-right font-bold'>Komisi (Shipments)</th>
                    <th className='px-4 py-3 text-right font-bold'>Total Bayar</th>
                  </tr>
                </thead>
                <tbody className='divide-y divide-slate-100'>
                  {allOrders.map((row) => {
                    const statusBadge = STATUS_BADGE_MAP[row.status] || {
                      label: row.status,
                      className: 'bg-slate-100 text-slate-700 border-slate-200',
                    };
                    const isCancelled = row.status === 'cancelled';

                    return (
                      <tr key={row.order_id} className='transition hover:bg-slate-50/90'>
                        <td className='px-4 py-3.5 align-top'>
                          <span className='block font-mono font-extrabold text-slate-900'>{row.order_code}</span>
                          <span className='mt-0.5 block text-[11px] text-slate-400'>{formatDateTimeWIB(row.created_at)}</span>
                        </td>

                        <td className='px-4 py-3.5 align-top'>
                          <div className='flex items-center gap-1.5 font-bold text-slate-900'>
                            <Store className='h-3.5 w-3.5 shrink-0 text-emerald-600' />
                            <span>{row.store_name}</span>
                          </div>
                          {row.store_slug && (
                            <Link href={`/${row.store_slug}`} className='mt-0.5 inline-block text-[11px] text-emerald-700 hover:underline'>
                              /{row.store_slug}
                            </Link>
                          )}
                        </td>

                        <td className='px-4 py-3.5 align-top'>
                          <span className='block font-semibold text-slate-800'>{row.buyer_name}</span>
                          <span className='mt-0.5 block text-[11px] text-slate-500'>{row.courier_name}</span>
                        </td>

                        <td className='px-4 py-3.5 align-top'>
                          <span className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold ${statusBadge.className}`}>{statusBadge.label}</span>
                        </td>

                        <td className='px-4 py-3.5 text-right align-top text-slate-600'>
                          <span className='block font-semibold text-slate-800'>{formatRupiah(row.subtotal_amount + row.shipping_cost)}</span>
                          <span className='block text-[10px] text-slate-400'>Ongkir: {formatRupiah(row.shipping_cost)}</span>
                        </td>

                        <td className={`px-4 py-3.5 text-right align-top font-extrabold ${isCancelled ? 'text-slate-400 line-through' : 'text-emerald-700'}`}>
                          {formatRupiah(row.order_platform_fee)}
                        </td>

                        <td className={`px-4 py-3.5 text-right align-top font-extrabold ${isCancelled ? 'text-slate-400 line-through' : 'text-teal-700'}`}>
                          {formatRupiah(row.shipment_platform_commission)}
                        </td>

                        <td className='px-4 py-3.5 text-right align-top font-extrabold text-slate-900'>{formatRupiah(row.total_amount)}</td>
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
