'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { BiteshipTrackingHistoryItem, OrderStatus, SellerOrderWithDetails } from '@/types/shipping';
import { formatRupiah } from '@/lib/cart-utils';
import { requestPickup, trackShipment, updateOrderStatus } from '@/actions/shipping';

interface StoreSummaryInfo {
  name: string;
  whatsappNumber: string;
  city: string;
  address: string;
}

interface OrderListClientProps {
  initialOrders: SellerOrderWithDetails[];
  storeInfo: StoreSummaryInfo;
}

const STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'Menunggu Konfirmasi',
  confirmed: 'Dikonfirmasi',
  ready_to_ship: 'Siap Dikirim',
  shipped: 'Sedang Dikirim',
  delivered: 'Selesai',
  cancelled: 'Dibatalkan',
};

const STATUS_BADGE_STYLES: Record<OrderStatus, string> = {
  pending: 'bg-amber-100 text-amber-800 border-amber-200',
  confirmed: 'bg-blue-100 text-blue-800 border-blue-200',
  ready_to_ship: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  shipped: 'bg-purple-100 text-purple-800 border-purple-200',
  delivered: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  cancelled: 'bg-rose-100 text-rose-800 border-rose-200',
};

const NEXT_STATUS_FLOW: Partial<Record<OrderStatus, { next: OrderStatus; label: string }>> = {
  pending: { next: 'confirmed', label: 'Konfirmasi Pesanan' },
  confirmed: { next: 'shipped', label: 'Tandai Dikirim' },
  ready_to_ship: { next: 'shipped', label: 'Tandai Dikirim' },
  shipped: { next: 'delivered', label: 'Tandai Selesai' },
};

type FilterTab = 'all' | 'pending' | 'confirmed' | 'shipped' | 'delivered';

export default function OrderListClient({ initialOrders, storeInfo }: OrderListClientProps) {
  const router = useRouter();
  const [orders, setOrders] = useState<SellerOrderWithDetails[]>(initialOrders);
  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // State loading & notifikasi per aksi
  const [pickupLoadingId, setPickupLoadingId] = useState<string | null>(null);
  const [trackingLoadingId, setTrackingLoadingId] = useState<string | null>(null);
  const [statusLoadingId, setStatusLoadingId] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [copiedWaybill, setCopiedWaybill] = useState<string | null>(null);

  // State modal cetak resi & modal riwayat pelacakan
  const [waybillPreviewOrder, setWaybillPreviewOrder] = useState<SellerOrderWithDetails | null>(null);
  const [trackingModalData, setTrackingModalData] = useState<{
    orderCode: string;
    courierName: string;
    waybillId: string | null;
    status: string;
    history: BiteshipTrackingHistoryItem[];
  } | null>(null);

  // Sinkronkan state lokal saat server data berubah
  React.useEffect(() => {
    setOrders(initialOrders);
  }, [initialOrders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return orders.filter((order) => {
      if (activeTab !== 'all') {
        if (activeTab === 'confirmed') {
          if (order.status !== 'confirmed' && order.status !== 'ready_to_ship') {
            return false;
          }
        } else if (order.status !== activeTab) {
          return false;
        }
      }

      if (!q) return true;
      return order.order_code.toLowerCase().includes(q) || order.buyer_name.toLowerCase().includes(q) || (order.shipment?.waybill_id || '').toLowerCase().includes(q);
    });
  }, [orders, activeTab, searchQuery]);

  const formatDateWIB = (isoString: string) => {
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
  };

  const handleCopyWaybill = (waybill: string) => {
    navigator.clipboard.writeText(waybill);
    setCopiedWaybill(waybill);
    setTimeout(() => setCopiedWaybill(null), 2000);
  };

  // 1. Handler Tombol "Panggil Kurir"
  const handleRequestPickup = async (order: SellerOrderWithDetails) => {
    setFeedbackBanner(null);
    setPickupLoadingId(order.id);

    try {
      const result = await requestPickup(order.id);

      if (!result.success) {
        setFeedbackBanner({
          type: 'error',
          message: result.error || `Gagal memanggil kurir untuk pesanan ${order.order_code}.`,
        });
        return;
      }

      setOrders((prev) =>
        prev.map((item) =>
          item.id === order.id
            ? {
                ...item,
                status: 'confirmed',
                shipment: item.shipment
                  ? {
                      ...item.shipment,
                      biteship_order_id: result.biteshipOrderId || null,
                      biteship_tracking_id: result.trackingId || null,
                      waybill_id: result.waybillId || null,
                      label_url: result.labelUrl || null,
                      shipment_status: result.shipmentStatus || 'confirmed',
                    }
                  : null,
              }
            : item,
        ),
      );

      setFeedbackBanner({
        type: 'success',
        message: result.waybillId
          ? `Kurir berhasil dipanggil untuk ${order.order_code}! No. Resi: ${result.waybillId}`
          : `Kurir berhasil dipanggil untuk ${order.order_code}! Klik "Cek Resi" beberapa saat lagi jika nomor resi belum muncul.`,
      });

      router.refresh();
    } catch {
      setFeedbackBanner({
        type: 'error',
        message: 'Terjadi gangguan jaringan saat memanggil kurir.',
      });
    } finally {
      setPickupLoadingId(null);
    }
  };

  // 2. Handler Tombol "Cek Resi / Lacak"
  const handleTrackShipment = async (order: SellerOrderWithDetails) => {
    setFeedbackBanner(null);
    setTrackingLoadingId(order.id);

    try {
      const result = await trackShipment(order.id);

      if (!result.success) {
        setFeedbackBanner({
          type: 'error',
          message: result.error || `Gagal melacak pengiriman pesanan ${order.order_code}.`,
        });
        return;
      }

      setOrders((prev) =>
        prev.map((item) =>
          item.id === order.id && item.shipment
            ? {
                ...item,
                shipment: {
                  ...item.shipment,
                  waybill_id: result.waybillId ?? item.shipment.waybill_id,
                  shipment_status: result.shipmentStatus || item.shipment.shipment_status,
                  tracking_history: result.history,
                },
              }
            : item,
        ),
      );

      setTrackingModalData({
        orderCode: order.order_code,
        courierName: order.shipment?.courier_name || 'Kurir',
        waybillId: result.waybillId ?? order.shipment?.waybill_id ?? null,
        status: result.shipmentStatus || order.shipment?.shipment_status || '-',
        history: result.history,
      });

      router.refresh();
    } catch {
      setFeedbackBanner({
        type: 'error',
        message: 'Terjadi gangguan koneksi saat melacak pengiriman.',
      });
    } finally {
      setTrackingLoadingId(null);
    }
  };

  // 3. Handler Tombol / Dropdown "Update Status"
  const handleUpdateStatus = async (orderId: string, nextStatus: OrderStatus) => {
    setFeedbackBanner(null);
    setStatusLoadingId(orderId);

    try {
      const result = await updateOrderStatus(orderId, nextStatus);

      if (!result.success) {
        setFeedbackBanner({
          type: 'error',
          message: result.error || 'Gagal memperbarui status pesanan.',
        });
        return;
      }

      setOrders((prev) => prev.map((item) => (item.id === orderId ? { ...item, status: nextStatus } : item)));

      setFeedbackBanner({
        type: 'success',
        message: `Status pesanan diperbarui menjadi "${STATUS_LABELS[nextStatus]}".`,
      });

      router.refresh();
    } catch {
      setFeedbackBanner({
        type: 'error',
        message: 'Terjadi gangguan koneksi saat memperbarui status.',
      });
    } finally {
      setStatusLoadingId(null);
    }
  };

  // 4. Handler Tombol "Cetak Resi"
  const handlePrintWaybill = (order: SellerOrderWithDetails) => {
    if (order.shipment?.label_url) {
      window.open(order.shipment.label_url, '_blank', 'noopener,noreferrer');
      return;
    }
    setWaybillPreviewOrder(order);
  };

  return (
    <div className='space-y-4'>
      {/* Judul & Pencarian */}
      <div className='bg-white rounded-2xl border border-gray-200 p-4 shadow-sm space-y-3'>
        <div>
          <h1 className='text-lg font-extrabold text-gray-900'>Pesanan Masuk</h1>
          <p className='text-xs text-gray-500 mt-0.5'>Konfirmasi pesanan, panggil kurir instan/reguler, dan cetak resi pengiriman.</p>
        </div>

        {/* Input Pencarian Cepat */}
        <input
          type='search'
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder='Cari kode pesanan, nama pembeli, atau no. resi...'
          aria-label='Cari pesanan'
          className='w-full h-10 px-3.5 rounded-xl bg-gray-100 focus:bg-white border border-gray-200 focus:border-emerald-500 text-xs sm:text-sm outline-none transition'
        />

        {/* Tab Filter Status */}
        <div className='flex items-center gap-1.5 overflow-x-auto pb-1'>
          {(
            [
              { key: 'all', label: 'Semua' },
              { key: 'pending', label: 'Pending' },
              { key: 'confirmed', label: 'Diproses' },
              { key: 'shipped', label: 'Dikirim' },
              { key: 'delivered', label: 'Selesai' },
            ] as Array<{ key: FilterTab; label: string }>
          ).map((tab) => (
            <button
              key={tab.key}
              type='button'
              onClick={() => setActiveTab(tab.key)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition ${
                activeTab === tab.key ? 'bg-emerald-600 text-white shadow-xs' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Banner Notifikasi Aksi */}
      {feedbackBanner && (
        <div
          role='alert'
          className={`p-3.5 rounded-2xl border text-xs flex items-start justify-between gap-2.5 shadow-xs ${
            feedbackBanner.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <p className='leading-relaxed font-medium'>{feedbackBanner.message}</p>
          <button type='button' onClick={() => setFeedbackBanner(null)} className='font-bold px-1 shrink-0' aria-label='Tutup pemberitahuan'>
            ×
          </button>
        </div>
      )}

      {/* Daftar Kartu Pesanan */}
      {filteredOrders.length === 0 ? (
        <div className='bg-white rounded-2xl border border-gray-200 p-8 text-center shadow-sm'>
          <p className='text-sm font-bold text-gray-800'>Belum ada pesanan pada kategori ini</p>
          <p className='text-xs text-gray-500 mt-1'>Pesanan baru dari katalog publik toko Anda akan otomatis muncul di sini.</p>
        </div>
      ) : (
        <div className='space-y-3.5'>
          {filteredOrders.map((order) => {
            const shipment = order.shipment;
            const hasWaybill = Boolean(shipment?.waybill_id);
            const hasBiteshipOrder = Boolean(shipment?.biteship_order_id || shipment?.biteship_tracking_id);
            const isPickupLoading = pickupLoadingId === order.id;
            const isTrackLoading = trackingLoadingId === order.id;
            const isStatusLoading = statusLoadingId === order.id;
            const quickFlow = NEXT_STATUS_FLOW[order.status];

            return (
              <article key={order.id} className='bg-white rounded-2xl border border-gray-200 p-4 shadow-sm space-y-3'>
                {/* Baris 1: Kode Pesanan, Tanggal, & Badge Status */}
                <div className='flex items-start justify-between gap-2 border-b border-gray-100 pb-2.5'>
                  <div>
                    <span className='font-mono text-xs font-extrabold text-gray-900'>{order.order_code}</span>
                    <p className='text-[11px] text-gray-400 mt-0.5'>{formatDateWIB(order.created_at)}</p>
                  </div>

                  <span className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold border ${STATUS_BADGE_STYLES[order.status]}`}>{STATUS_LABELS[order.status]}</span>
                </div>

                {/* Baris 2: Nama Pembeli, Kontak WA, & Alamat Tujuan */}
                <div className='space-y-1'>
                  <div className='flex items-center justify-between gap-2'>
                    <p className='text-sm font-extrabold text-gray-900'>{order.buyer_name}</p>
                    <a href={`https://wa.me/${order.buyer_whatsapp}`} target='_blank' rel='noopener noreferrer' className='text-[11px] font-bold text-emerald-700 hover:underline shrink-0'>
                      Chat Pembeli ({order.buyer_whatsapp})
                    </a>
                  </div>
                  <p className='text-xs text-gray-600 leading-relaxed'>
                    {order.shipping_address}, Kec. {order.shipping_district}, {order.shipping_city}
                    {order.shipping_province ? `, ${order.shipping_province}` : ''}
                  </p>
                  {order.notes && <p className='text-[11px] text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-2.5 py-1 mt-1'>Catatan: {order.notes}</p>}
                </div>

                {/* Baris 3: Rincian Produk */}
                {order.items.length > 0 && (
                  <div className='bg-gray-50 rounded-xl p-2.5 border border-gray-100 space-y-1'>
                    {order.items.map((item) => (
                      <div key={item.id} className='flex items-center justify-between text-xs text-gray-700'>
                        <span className='truncate pr-2'>
                          {item.quantity}× {item.product_name}
                        </span>
                        <span className='font-semibold text-gray-900 shrink-0'>{formatRupiah(item.subtotal)}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Baris 4: Kurir, Nomor Resi, & Total Harga */}
                <div className='grid grid-cols-2 gap-2 pt-1 text-xs'>
                  <div className='p-2.5 rounded-xl bg-slate-50 border border-slate-200/80'>
                    <span className='block text-[10px] font-semibold uppercase text-gray-400'>Kurir Pengiriman</span>
                    <span className='block font-extrabold text-gray-900 mt-0.5 line-clamp-1'>{shipment?.courier_name || '-'}</span>
                    <span className='block text-[11px] text-gray-500'>Ongkir: {formatRupiah(order.shipping_cost)}</span>

                    {shipment?.waybill_id && (
                      <div className='mt-1.5 pt-1.5 border-t border-slate-200 flex items-center justify-between gap-1'>
                        <span className='font-mono text-[11px] font-bold text-emerald-700 truncate'>{shipment.waybill_id}</span>
                        <button type='button' onClick={() => handleCopyWaybill(shipment.waybill_id!)} className='text-[10px] font-bold text-blue-600 hover:underline shrink-0'>
                          {copiedWaybill === shipment.waybill_id ? 'Tersalin' : 'Salin'}
                        </button>
                      </div>
                    )}
                  </div>

                  <div className='p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 flex flex-col justify-between'>
                    <div>
                      <span className='block text-[10px] font-semibold uppercase text-emerald-700'>Total Pesanan</span>
                      <span className='block text-sm font-extrabold text-emerald-900 mt-0.5'>{formatRupiah(order.total_amount)}</span>
                    </div>
                    <span className='block text-[10px] text-emerald-700 mt-1'>Produk: {formatRupiah(order.subtotal_amount)}</span>
                  </div>
                </div>

                {/* Baris 5: Tombol Aksi (Panggil Kurir, Cetak Resi, Cek Resi, Update Status) */}
                <div className='pt-2 border-t border-gray-100 space-y-2'>
                  <div className='flex flex-wrap items-center gap-2'>
                    {/* 1. Tombol "Panggil Kurir" (jika status pending & belum ada order Biteship) */}
                    {order.status === 'pending' && !hasBiteshipOrder && (
                      <button
                        type='button'
                        disabled={isPickupLoading}
                        onClick={() => handleRequestPickup(order)}
                        className='flex-1 min-w-[140px] py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold rounded-xl shadow-xs transition flex items-center justify-center gap-1.5'
                      >
                        <svg className='w-4 h-4 shrink-0' fill='none' stroke='currentColor' viewBox='0 0 24 24'>
                          <path strokeLinecap='round' strokeLinejoin='round' strokeWidth={2} d='M13 10V3L4 14h7v7l9-11h-7z' />
                        </svg>
                        <span>{isPickupLoading ? 'Memanggil Kurir...' : 'Panggil Kurir'}</span>
                      </button>
                    )}

                    {/* 2. Tombol "Cetak Resi" (jika waybill_id sudah ada) */}
                    {hasWaybill && (
                      <button
                        type='button'
                        onClick={() => handlePrintWaybill(order)}
                        className='flex-1 min-w-[120px] py-2.5 px-3 bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold rounded-xl shadow-xs transition flex items-center justify-center gap-1.5'
                      >
                        <svg className='w-4 h-4 shrink-0' fill='none' stroke='currentColor' viewBox='0 0 24 24'>
                          <path
                            strokeLinecap='round'
                            strokeLinejoin='round'
                            strokeWidth={2}
                            d='M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z'
                          />
                        </svg>
                        <span>Cetak Resi</span>
                      </button>
                    )}

                    {/* 3. Tombol "Cek Resi" (jika kurir sudah dipanggil di Biteship) */}
                    {hasBiteshipOrder && (
                      <button
                        type='button'
                        disabled={isTrackLoading}
                        onClick={() => handleTrackShipment(order)}
                        className='py-2.5 px-3 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-800 text-xs font-bold rounded-xl transition'
                      >
                        {isTrackLoading ? 'Melacak...' : 'Cek Resi'}
                      </button>
                    )}
                  </div>

                  {/* 4. Kontrol Update Status (Tombol Lanjut Tahap + Dropdown Status) */}
                  <div className='flex items-center gap-2'>
                    {quickFlow && (
                      <button
                        type='button'
                        disabled={isStatusLoading}
                        onClick={() => handleUpdateStatus(order.id, quickFlow.next)}
                        className='flex-1 py-2 px-3 bg-gray-900 hover:bg-gray-800 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition'
                      >
                        {isStatusLoading ? 'Menyimpan...' : quickFlow.label}
                      </button>
                    )}

                    <select
                      aria-label={`Ubah status pesanan ${order.order_code}`}
                      disabled={isStatusLoading}
                      value={order.status}
                      onChange={(e) => handleUpdateStatus(order.id, e.target.value as OrderStatus)}
                      className='h-9 px-2.5 rounded-xl border border-gray-300 bg-white text-xs font-semibold text-gray-700 outline-none focus:border-emerald-500'
                    >
                      <option value='pending'>Pending</option>
                      <option value='confirmed'>Confirmed</option>
                      <option value='ready_to_ship'>Ready to Ship</option>
                      <option value='shipped'>Shipped</option>
                      <option value='delivered'>Delivered</option>
                      <option value='cancelled'>Cancelled</option>
                    </select>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* ================= MODAL SLIP CETAK RESI (FALLBACK PRINT) ================= */}
      {waybillPreviewOrder && (
        <div role='dialog' aria-modal='true' aria-label='Cetak Label Pengiriman' className='fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4'>
          <div className='w-full max-w-md bg-white rounded-2xl border border-gray-200 shadow-2xl overflow-hidden'>
            <div className='px-4 py-3 border-b border-gray-200 flex items-center justify-between'>
              <h2 className='text-sm font-extrabold text-gray-900'>Label Pengiriman / Resi</h2>
              <button
                type='button'
                onClick={() => setWaybillPreviewOrder(null)}
                className='w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold flex items-center justify-center'
              >
                ×
              </button>
            </div>

            <div className='p-4 space-y-3 text-xs text-gray-800'>
              <div className='p-3 rounded-xl border-2 border-dashed border-gray-400 space-y-2.5'>
                <div className='flex items-center justify-between border-b border-gray-200 pb-2'>
                  <div>
                    <span className='block text-[10px] text-gray-500'>KURIR</span>
                    <strong className='text-sm'>{waybillPreviewOrder.shipment?.courier_name || '-'}</strong>
                  </div>
                  <div className='text-right'>
                    <span className='block text-[10px] text-gray-500'>NO. RESI (WAYBILL)</span>
                    <strong className='font-mono text-sm text-emerald-700'>{waybillPreviewOrder.shipment?.waybill_id || '-'}</strong>
                  </div>
                </div>

                <div>
                  <span className='block text-[10px] font-bold text-gray-400'>PENERIMA:</span>
                  <p className='font-extrabold text-sm'>
                    {waybillPreviewOrder.buyer_name} ({waybillPreviewOrder.buyer_whatsapp})
                  </p>
                  <p className='text-gray-700 mt-0.5 leading-relaxed'>
                    {waybillPreviewOrder.shipping_address}, Kec. {waybillPreviewOrder.shipping_district}, {waybillPreviewOrder.shipping_city}
                    {waybillPreviewOrder.shipping_province ? `, ${waybillPreviewOrder.shipping_province}` : ''}
                  </p>
                </div>

                <div className='pt-2 border-t border-gray-200'>
                  <span className='block text-[10px] font-bold text-gray-400'>PENGIRIM:</span>
                  <p className='font-bold'>
                    {storeInfo.name} ({storeInfo.whatsappNumber})
                  </p>
                  <p className='text-gray-600'>{storeInfo.address}</p>
                </div>

                <div className='pt-2 border-t border-gray-200'>
                  <span className='block text-[10px] font-bold text-gray-400 mb-1'>ISI PAKET ({waybillPreviewOrder.order_code}):</span>
                  <ul className='space-y-0.5'>
                    {waybillPreviewOrder.items.map((item) => (
                      <li key={item.id}>
                        • {item.quantity}× {item.product_name}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className='flex items-center gap-2 pt-1'>
                <button type='button' onClick={() => window.print()} className='flex-1 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-xl transition'>
                  Cetak Sekarang
                </button>
                <button type='button' onClick={() => setWaybillPreviewOrder(null)} className='py-2.5 px-4 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl transition'>
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL RIWAYAT PELACAKAN (CEK RESI) ================= */}
      {trackingModalData && (
        <div role='dialog' aria-modal='true' aria-label='Riwayat Pelacakan Pengiriman' className='fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4'>
          <div className='w-full max-w-md bg-white rounded-2xl border border-gray-200 shadow-2xl overflow-hidden max-h-[85vh] flex flex-col'>
            <div className='px-4 py-3 border-b border-gray-200 flex items-center justify-between'>
              <div>
                <h2 className='text-sm font-extrabold text-gray-900'>Status Pengiriman • {trackingModalData.orderCode}</h2>
                <p className='text-[11px] text-gray-500'>
                  {trackingModalData.courierName}
                  {trackingModalData.waybillId ? ` • Resi: ${trackingModalData.waybillId}` : ''}
                </p>
              </div>
              <button type='button' onClick={() => setTrackingModalData(null)} className='w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold flex items-center justify-center'>
                ×
              </button>
            </div>

            <div className='p-4 overflow-y-auto space-y-3 text-xs'>
              <div className='p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 font-bold'>Status Terkini: {trackingModalData.status.toUpperCase()}</div>

              {trackingModalData.history.length === 0 ? (
                <p className='text-gray-500 text-center py-4'>Belum ada catatan riwayat perjalanan dari kurir.</p>
              ) : (
                <ol className='relative border-l-2 border-emerald-200 ml-2 space-y-3'>
                  {trackingModalData.history.map((log, idx) => (
                    <li key={idx} className='pl-4 relative'>
                      <span className='w-2.5 h-2.5 rounded-full bg-emerald-600 absolute -left-[6px] top-1' />
                      <p className='font-bold text-gray-900'>{log.note}</p>
                      <p className='text-[11px] text-gray-500 mt-0.5'>
                        {formatDateWIB(log.updated_at)} • {log.status}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
