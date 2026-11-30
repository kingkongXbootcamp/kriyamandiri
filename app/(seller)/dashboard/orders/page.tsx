import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { BiteshipTrackingHistoryItem, OrderStatus, SellerOrderItemRecord, SellerOrderWithDetails, SellerShipmentRecord, ShipmentStatus } from '@/types/shipping';
import OrderListClient from '@/components/OrderListClient';

export const metadata = {
  title: 'Kelola Pesanan | KRIYAMANDIRI',
  description: 'Kelola pesanan masuk, panggil kurir instan/reguler, dan cetak resi.',
};

export const dynamic = 'force-dynamic';

export default async function SellerOrdersPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  // 1. Ambil profil toko penjual yang sedang login
  const { data: store } = await supabase.from('stores').select('id, name, slug, whatsapp_number, city, origin_address').eq('user_id', user.id).maybeSingle();

  if (!store) {
    return (
      <div className='bg-white rounded-2xl border border-gray-200 p-6 text-center shadow-sm space-y-3'>
        <h1 className='text-base font-extrabold text-gray-900'>Toko Belum Terdaftar</h1>
        <p className='text-xs text-gray-500 leading-relaxed'>Lengkapi profil toko Anda terlebih dahulu sebelum mengelola pesanan pelanggan.</p>
        <div className='pt-1'>
          <Link href='/dashboard/profile' className='inline-flex items-center justify-center px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition'>
            Lengkapi Profil Toko
          </Link>
        </div>
      </div>
    );
  }

  // 2. Query tabel orders (join dengan shipments & order_items)
  const { data: rawOrders, error } = await supabase
    .from('orders')
    .select(
      `
      id,
      order_code,
      store_id,
      buyer_name,
      buyer_whatsapp,
      shipping_address,
      shipping_district,
      shipping_city,
      shipping_province,
      subtotal_amount,
      shipping_cost,
      total_amount,
      status,
      notes,
      created_at,
      updated_at,
      shipments (
        id,
        order_id,
        provider,
        courier_company,
        courier_type,
        courier_name,
        estimated_delivery,
        total_weight_grams,
        shipping_cost,
        biteship_order_id,
        biteship_tracking_id,
        waybill_id,
        label_url,
        shipment_status,
        tracking_history,
        picked_up_at,
        delivered_at,
        updated_at
      ),
      order_items (
        id,
        product_id,
        product_name,
        unit_price,
        weight_grams,
        quantity,
        subtotal
      )
    `,
    )
    .eq('store_id', store.id)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('[SELLER_ORDERS_FETCH_ERROR]', {
      storeId: store.id,
      code: error.code,
      message: error.message,
    });
  }

  // 3. Normalisasi hasil join menjadi tipe SellerOrderWithDetails yang aman
  const orders: SellerOrderWithDetails[] = (rawOrders || []).map((row) => {
    const rawShipment = Array.isArray(row.shipments) ? row.shipments[0] || null : row.shipments || null;

    const normalizedShipment: SellerShipmentRecord | null = rawShipment
      ? {
          id: rawShipment.id,
          order_id: rawShipment.order_id,
          provider: rawShipment.provider || 'biteship',
          courier_company: rawShipment.courier_company,
          courier_type: rawShipment.courier_type,
          courier_name: rawShipment.courier_name,
          estimated_delivery: rawShipment.estimated_delivery || null,
          total_weight_grams: Number(rawShipment.total_weight_grams) || 250,
          shipping_cost: Number(rawShipment.shipping_cost) || 0,
          biteship_order_id: rawShipment.biteship_order_id || null,
          biteship_tracking_id: rawShipment.biteship_tracking_id || null,
          waybill_id: rawShipment.waybill_id || null,
          label_url: rawShipment.label_url || null,
          shipment_status: (rawShipment.shipment_status || 'quote_selected') as ShipmentStatus,
          tracking_history: Array.isArray(rawShipment.tracking_history) ? (rawShipment.tracking_history as BiteshipTrackingHistoryItem[]) : [],
          picked_up_at: rawShipment.picked_up_at || null,
          delivered_at: rawShipment.delivered_at || null,
          updated_at: rawShipment.updated_at,
        }
      : null;

    const normalizedItems: SellerOrderItemRecord[] = Array.isArray(row.order_items)
      ? row.order_items.map((item) => ({
          id: item.id,
          product_id: item.product_id || null,
          product_name: item.product_name,
          unit_price: Number(item.unit_price) || 0,
          weight_grams: Number(item.weight_grams) || 250,
          quantity: Number(item.quantity) || 1,
          subtotal: Number(item.subtotal) || 0,
        }))
      : [];

    return {
      id: row.id,
      order_code: row.order_code,
      store_id: row.store_id,
      buyer_name: row.buyer_name,
      buyer_whatsapp: row.buyer_whatsapp,
      shipping_address: row.shipping_address,
      shipping_district: row.shipping_district,
      shipping_city: row.shipping_city,
      shipping_province: row.shipping_province || null,
      subtotal_amount: Number(row.subtotal_amount) || 0,
      shipping_cost: Number(row.shipping_cost) || 0,
      total_amount: Number(row.total_amount) || 0,
      status: (row.status || 'pending') as OrderStatus,
      notes: row.notes || null,
      created_at: row.created_at,
      updated_at: row.updated_at,
      shipment: normalizedShipment,
      items: normalizedItems,
    };
  });

  return (
    <div className='space-y-4'>
      {/* Header Navigasi Halaman Pesanan */}
      <div className='flex items-center justify-between gap-2'>
        <Link href='/dashboard' className='inline-flex items-center gap-1.5 text-xs font-semibold text-gray-600 hover:text-gray-900 transition'>
          <svg className='w-4 h-4' fill='none' stroke='currentColor' viewBox='0 0 24 24'>
            <path strokeLinecap='round' strokeLinejoin='round' strokeWidth={2} d='M15 19l-7-7 7-7' />
          </svg>
          <span>Kembali ke Dashboard</span>
        </Link>

        <span className='text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full'>{orders.length} Pesanan</span>
      </div>

      <OrderListClient
        initialOrders={orders}
        storeInfo={{
          name: store.name,
          whatsappNumber: store.whatsapp_number,
          city: store.city,
          address: store.origin_address || store.city,
        }}
      />
    </div>
  );
}
