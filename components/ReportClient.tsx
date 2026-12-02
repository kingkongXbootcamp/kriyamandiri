'use client';

import React, { useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowLeft, BarChart3, Calendar, ExternalLink, Package, RefreshCw, ShoppingBag, TrendingUp, Trophy, Wallet } from 'lucide-react';
import { getSalesReport, SalesReportData } from '@/actions/reports';

interface ReportClientProps {
  storeId: string;
  storeName: string;
  initialReport: SalesReportData;
}

type DateRangePreset = 'today' | '7d' | '30d';

const PRESET_OPTIONS: Array<{
  id: DateRangePreset;
  label: string;
  days: number;
}> = [
  { id: 'today', label: 'Hari Ini', days: 1 },
  { id: '7d', label: '7 Hari', days: 7 },
  { id: '30d', label: '30 Hari', days: 30 },
];

function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Math.max(0, Math.round(amount || 0)));
}

function formatCompactRupiah(amount: number): string {
  const val = Math.max(0, Math.round(amount || 0));
  if (val >= 1_000_000) {
    return `Rp ${(val / 1_000_000).toFixed(1).replace('.0', '')}jt`;
  }
  if (val >= 1_000) {
    return `Rp ${Math.round(val / 1_000)}rb`;
  }
  return `Rp ${val}`;
}

function computeWibRangeForPreset(preset: DateRangePreset): {
  startDate: string;
  endDate: string;
} {
  const wibOffsetMs = 7 * 60 * 60 * 1000;
  const nowWib = new Date(Date.now() + wibOffsetMs);
  const endDateKey = nowWib.toISOString().slice(0, 10);

  const daysBack = preset === 'today' ? 0 : preset === '7d' ? 6 : 29;
  const startWib = new Date(nowWib.getTime() - daysBack * 24 * 60 * 60 * 1000);
  const startDateKey = startWib.toISOString().slice(0, 10);

  return {
    startDate: `${startDateKey}T00:00:00+07:00`,
    endDate: `${endDateKey}T23:59:59.999+07:00`,
  };
}

export default function ReportClient({ storeId, storeName, initialReport }: ReportClientProps) {
  const [activePreset, setActivePreset] = useState<DateRangePreset>('7d');
  const [report, setReport] = useState<SalesReportData>(initialReport);
  const [selectedDayIndex, setSelectedDayIndex] = useState<number | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleSelectPreset = (preset: DateRangePreset) => {
    if (preset === activePreset && !isPending) return;
    setActivePreset(preset);
    setSelectedDayIndex(null);

    const { startDate, endDate } = computeWibRangeForPreset(preset);
    startTransition(async () => {
      const updated = await getSalesReport(storeId, startDate, endDate);
      setReport(updated);
    });
  };

  const averagePerTransaction = useMemo(() => {
    if (report.totalTransactions <= 0) return 0;
    return Math.round(report.totalRevenue / report.totalTransactions);
  }, [report.totalRevenue, report.totalTransactions]);

  const maxDailyRevenue = useMemo(() => {
    let maxVal = 0;
    for (const day of report.salesTrend) {
      if (day.totalRevenue > maxVal) {
        maxVal = day.totalRevenue;
      }
    }
    return maxVal;
  }, [report.salesTrend]);

  const activeDayDetail = selectedDayIndex !== null ? report.salesTrend[selectedDayIndex] : null;

  return (
    <div className='space-y-5 pb-8'>
      {/* Header & Filter Rentang Tanggal */}
      <section className='rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5'>
        <div className='flex flex-wrap items-center justify-between gap-3'>
          <div className='flex items-center gap-3'>
            <Link
              href='/dashboard'
              aria-label='Kembali ke Dashboard'
              className='flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 transition hover:bg-slate-100'
            >
              <ArrowLeft className='h-4 w-4' />
            </Link>
            <div>
              <h1 className='text-base font-extrabold text-slate-900 sm:text-xl'>Laporan Penjualan & Stok</h1>
              <p className='text-xs text-slate-500'>{storeName} • Gabungan Kasir POS & Katalog Online</p>
            </div>
          </div>

          {/* Filter Preset Tanggal */}
          <div className='flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-end'>
            <div className='inline-flex w-full rounded-xl border border-slate-200 bg-slate-100 p-1 sm:w-auto'>
              {PRESET_OPTIONS.map((option) => {
                const isActive = activePreset === option.id;
                return (
                  <button
                    key={option.id}
                    type='button'
                    disabled={isPending}
                    onClick={() => handleSelectPreset(option.id)}
                    className={`flex-1 rounded-lg px-3.5 py-1.5 text-xs font-extrabold transition sm:flex-initial ${
                      isActive ? 'bg-emerald-600 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                    } disabled:opacity-60`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>

            {isPending && <RefreshCw aria-label='Memuat laporan' className='h-4 w-4 shrink-0 animate-spin text-emerald-600' />}
          </div>
        </div>
      </section>

      {/* Kartu Ringkasan Utama */}
      <section aria-label='Ringkasan Penjualan' className={`grid grid-cols-1 gap-3.5 sm:grid-cols-3 transition-opacity ${isPending ? 'opacity-60' : 'opacity-100'}`}>
        {/* Total Pendapatan */}
        <div className='rounded-2xl bg-gradient-to-br from-emerald-700 via-emerald-600 to-teal-600 p-5 text-white shadow-sm'>
          <div className='flex items-start justify-between gap-2'>
            <div>
              <p className='text-[11px] font-bold uppercase tracking-wider text-emerald-100'>Total Pendapatan</p>
              <p className='mt-1.5 text-2xl font-extrabold tracking-tight'>{formatRupiah(report.totalRevenue)}</p>
            </div>
            <div className='flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/15'>
              <Wallet className='h-5 w-5 text-white' />
            </div>
          </div>

          <div className='mt-3.5 grid grid-cols-2 gap-2 border-t border-white/20 pt-2.5 text-[11px] text-emerald-50'>
            <div>
              <span className='block text-emerald-200'>Kasir POS</span>
              <strong className='font-extrabold'>{formatRupiah(report.posRevenue)}</strong>
            </div>
            <div>
              <span className='block text-emerald-200'>Order Online</span>
              <strong className='font-extrabold'>{formatRupiah(report.onlineRevenue)}</strong>
            </div>
          </div>
        </div>

        {/* Jumlah Transaksi */}
        <div className='flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs'>
          <div className='flex items-start justify-between gap-2'>
            <div>
              <p className='text-[11px] font-bold uppercase tracking-wider text-slate-500'>Jumlah Transaksi</p>
              <p className='mt-1.5 text-2xl font-extrabold text-slate-900'>
                {report.totalTransactions} <span className='text-xs font-bold text-slate-500'>Transaksi</span>
              </p>
            </div>
            <div className='flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600'>
              <ShoppingBag className='h-5 w-5' />
            </div>
          </div>

          <p className='mt-3.5 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500'>
            <strong>{report.posTransactions}</strong> POS offline • <strong>{report.onlineTransactions}</strong> pesanan online
          </p>
        </div>

        {/* Rata-rata Nilai Transaksi */}
        <div className='flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs'>
          <div className='flex items-start justify-between gap-2'>
            <div>
              <p className='text-[11px] font-bold uppercase tracking-wider text-slate-500'>Rata-Rata / Transaksi</p>
              <p className='mt-1.5 text-2xl font-extrabold text-slate-900'>{formatRupiah(averagePerTransaction)}</p>
            </div>
            <div className='flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600'>
              <TrendingUp className='h-5 w-5' />
            </div>
          </div>

          <p className='mt-3.5 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500'>
            Periode <strong className='text-slate-700'>{PRESET_OPTIONS.find((p) => p.id === activePreset)?.label || '7 Hari'}</strong>
          </p>
        </div>
      </section>

      {/* Grafik Tren Penjualan Harian (CSS Bar Chart Responsif) */}
      <section aria-label='Grafik Tren Penjualan' className='rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5'>
        <div className='flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3.5'>
          <div className='flex items-center gap-2'>
            <div className='flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700'>
              <BarChart3 className='h-4 w-4' />
            </div>
            <div>
              <h2 className='text-sm font-extrabold text-slate-900 sm:text-base'>Tren Penjualan Harian</h2>
              <p className='text-[11px] text-slate-500'>Ketuk atau arahkan kursor ke batang grafik untuk rincian per hari</p>
            </div>
          </div>

          {/* Legenda Sumber Penjualan */}
          <div className='flex items-center gap-3 text-[11px] font-bold text-slate-600'>
            <span className='inline-flex items-center gap-1.5'>
              <span className='h-2.5 w-2.5 rounded-xs bg-emerald-600' />
              Kasir POS
            </span>
            <span className='inline-flex items-center gap-1.5'>
              <span className='h-2.5 w-2.5 rounded-xs bg-blue-500' />
              Order Online
            </span>
          </div>
        </div>

        {/* Info Detail Hari Terpilih */}
        {activeDayDetail && (
          <div className='mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 text-xs'>
            <div className='flex items-center gap-1.5 font-extrabold text-emerald-900'>
              <Calendar className='h-3.5 w-3.5 text-emerald-700' />
              <span>{activeDayDetail.label}</span>
              <span className='font-normal text-emerald-700'>({activeDayDetail.transactionCount} transaksi)</span>
            </div>
            <div className='flex flex-wrap items-center gap-3 text-[11px] font-bold'>
              <span className='text-emerald-800'>POS: {formatRupiah(activeDayDetail.posRevenue)}</span>
              <span className='text-blue-700'>Online: {formatRupiah(activeDayDetail.onlineRevenue)}</span>
              <span className='text-slate-900'>Total: {formatRupiah(activeDayDetail.totalRevenue)}</span>
            </div>
          </div>
        )}

        {maxDailyRevenue === 0 ? (
          <div className='flex h-48 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 mt-4 p-6 text-center'>
            <BarChart3 className='h-7 w-7 text-slate-300' />
            <p className='mt-2 text-xs font-bold text-slate-700'>Belum ada transaksi pada periode ini</p>
            <p className='mt-0.5 text-[11px] text-slate-500'>Transaksi dari Kasir POS maupun katalog WhatsApp akan muncul di grafik ini.</p>
          </div>
        ) : (
          <div className='mt-4 overflow-x-auto pb-2'>
            <div className={`flex h-52 items-end gap-2 pt-6 ${report.salesTrend.length > 10 ? 'min-w-[680px]' : 'w-full'}`}>
              {report.salesTrend.map((day, idx) => {
                const totalHeightPct = maxDailyRevenue > 0 ? Math.round((day.totalRevenue / maxDailyRevenue) * 100) : 0;
                const posSharePct = day.totalRevenue > 0 ? Math.round((day.posRevenue / day.totalRevenue) * 100) : 0;
                const onlineSharePct = Math.max(0, 100 - posSharePct);
                const isSelected = selectedDayIndex === idx;

                return (
                  <button
                    key={day.date}
                    type='button'
                    onClick={() => setSelectedDayIndex(isSelected ? null : idx)}
                    title={`${day.label}: ${formatRupiah(day.totalRevenue)} (${day.transactionCount} transaksi)`}
                    className={`group flex h-full flex-1 min-w-[28px] flex-col items-center justify-end rounded-lg px-0.5 transition focus:outline-none ${
                      isSelected ? 'bg-emerald-50/80' : 'hover:bg-slate-50'
                    }`}
                  >
                    {/* Label Nilai Singkat di Atas Batang */}
                    <span className='mb-1 text-[10px] font-bold text-slate-500 opacity-90 group-hover:text-slate-900'>{day.totalRevenue > 0 ? formatCompactRupiah(day.totalRevenue) : ''}</span>

                    {/* Batang Stacked (POS + Online) */}
                    <div className='flex h-36 w-full max-w-[36px] flex-col justify-end overflow-hidden rounded-t-lg bg-slate-100'>
                      {day.totalRevenue > 0 && (
                        <div
                          style={{
                            height: `${Math.max(6, totalHeightPct)}%`,
                          }}
                          className='flex w-full flex-col justify-end overflow-hidden rounded-t-lg transition-all duration-300'
                        >
                          {day.onlineRevenue > 0 && <div style={{ height: `${onlineSharePct}%` }} className='w-full bg-blue-500 transition-all' />}
                          {day.posRevenue > 0 && <div style={{ height: `${posSharePct}%` }} className='w-full bg-emerald-600 transition-all' />}
                        </div>
                      )}
                    </div>

                    {/* Label Tanggal */}
                    <span className={`mt-1.5 text-[10px] font-bold ${isSelected ? 'text-emerald-700' : 'text-slate-500 group-hover:text-slate-800'}`}>{day.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Grid Bawah: Produk Terlaris (Top 5) & Peringatan Stok Menipis */}
      <div className='grid grid-cols-1 gap-5 lg:grid-cols-2'>
        {/* Tabel 1: Top 5 Produk Terlaris */}
        <section aria-label='Produk Terlaris' className='overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs'>
          <div className='flex items-center justify-between border-b border-slate-200 px-4 py-3.5 sm:px-5'>
            <div className='flex items-center gap-2'>
              <div className='flex h-8 w-8 items-center justify-center rounded-xl bg-amber-50 text-amber-600'>
                <Trophy className='h-4 w-4' />
              </div>
              <div>
                <h2 className='text-sm font-extrabold text-slate-900'>5 Produk Terlaris</h2>
                <p className='text-[11px] text-slate-500'>Berdasarkan kuantitas terjual (POS + Online)</p>
              </div>
            </div>
          </div>

          {report.topProducts.length === 0 ? (
            <div className='p-8 text-center'>
              <Package className='mx-auto h-7 w-7 text-slate-300' />
              <p className='mt-2 text-xs font-bold text-slate-700'>Belum ada data penjualan produk</p>
              <p className='mt-0.5 text-[11px] text-slate-500'>Produk terlaris akan otomatis muncul setelah ada transaksi.</p>
            </div>
          ) : (
            <div className='overflow-x-auto'>
              <table className='w-full border-collapse text-left text-xs'>
                <thead>
                  <tr className='border-b border-slate-100 bg-slate-50/80 text-slate-500'>
                    <th className='px-4 py-2.5 font-bold'>#</th>
                    <th className='px-4 py-2.5 font-bold'>Nama Produk</th>
                    <th className='px-4 py-2.5 text-right font-bold'>Terjual</th>
                    <th className='px-4 py-2.5 text-right font-bold'>Omzet</th>
                  </tr>
                </thead>
                <tbody className='divide-y divide-slate-100'>
                  {report.topProducts.map((item, idx) => (
                    <tr key={`${item.productId || item.productName}-${idx}`} className='transition hover:bg-slate-50/80'>
                      <td className='px-4 py-3 font-extrabold text-slate-500'>
                        <span
                          className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-extrabold ${
                            idx === 0 ? 'bg-amber-100 text-amber-800' : idx === 1 ? 'bg-slate-200 text-slate-800' : idx === 2 ? 'bg-orange-100 text-orange-800' : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {idx + 1}
                        </span>
                      </td>
                      <td className='px-4 py-3 font-bold text-slate-900'>{item.productName}</td>
                      <td className='px-4 py-3 text-right font-extrabold text-emerald-700'>{item.totalQuantity} unit</td>
                      <td className='px-4 py-3 text-right font-bold text-slate-800'>{formatRupiah(item.totalRevenue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Tabel 2: Produk Stok Menipis (Stok < 5) */}
        <section aria-label='Produk Stok Menipis' className='overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs'>
          <div className='flex items-center justify-between border-b border-slate-200 px-4 py-3.5 sm:px-5'>
            <div className='flex items-center gap-2'>
              <div className='flex h-8 w-8 items-center justify-center rounded-xl bg-rose-50 text-rose-600'>
                <AlertTriangle className='h-4 w-4' />
              </div>
              <div>
                <h2 className='text-sm font-extrabold text-slate-900'>Stok Menipis (&lt; 5 Unit)</h2>
                <p className='text-[11px] text-slate-500'>Segera restok agar katalog & kasir tetap siap jual</p>
              </div>
            </div>

            {report.lowStockProducts.length > 0 && <span className='rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-extrabold text-rose-700'>{report.lowStockProducts.length} Produk</span>}
          </div>

          {report.lowStockProducts.length === 0 ? (
            <div className='p-8 text-center'>
              <Package className='mx-auto h-7 w-7 text-emerald-400' />
              <p className='mt-2 text-xs font-bold text-slate-800'>Semua stok produk aman</p>
              <p className='mt-0.5 text-[11px] text-slate-500'>Tidak ada produk aktif dengan sisa stok di bawah 5 unit.</p>
            </div>
          ) : (
            <div className='overflow-x-auto'>
              <table className='w-full border-collapse text-left text-xs'>
                <thead>
                  <tr className='border-b border-slate-100 bg-slate-50/80 text-slate-500'>
                    <th className='px-4 py-2.5 font-bold'>Produk</th>
                    <th className='px-4 py-2.5 text-center font-bold'>Sisa Stok</th>
                    <th className='px-4 py-2.5 text-right font-bold'>Aksi</th>
                  </tr>
                </thead>
                <tbody className='divide-y divide-slate-100'>
                  {report.lowStockProducts.map((product) => {
                    const isEmpty = product.stock_quantity === 0;
                    return (
                      <tr key={product.id} className='transition hover:bg-slate-50/80'>
                        <td className='px-4 py-3'>
                          <p className='font-bold text-slate-900'>{product.name}</p>
                          <p className='text-[11px] text-slate-500'>{formatRupiah(product.price)}</p>
                        </td>
                        <td className='px-4 py-3 text-center'>
                          <span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${isEmpty ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}`}>
                            {isEmpty ? '0 (Habis)' : `${product.stock_quantity} unit`}
                          </span>
                        </td>
                        <td className='px-4 py-3 text-right'>
                          <Link
                            href={`/dashboard/products/${product.id}/edit`}
                            className='inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-extrabold text-emerald-700 transition hover:border-emerald-300 hover:bg-emerald-50'
                          >
                            <span>Restok</span>
                            <ExternalLink className='h-3 w-3' />
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
