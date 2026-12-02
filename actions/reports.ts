'use server';

import { createClient } from '@/lib/supabase/server';
import type { Product } from '@/types/database';

export type LowStockProductItem = Pick<Product, 'id' | 'store_id' | 'name' | 'price' | 'image_url' | 'is_available'> & {
  stock_quantity: number;
};

export interface TopSellingProductItem {
  productId: string | null;
  productName: string;
  totalQuantity: number;
  totalRevenue: number;
}

export interface DailySalesTrendItem {
  date: string; // YYYY-MM-DD (WIB)
  label: string; // Contoh: "03 Des"
  posRevenue: number;
  onlineRevenue: number;
  totalRevenue: number;
  transactionCount: number;
}

export interface SalesReportData {
  startDate: string;
  endDate: string;
  totalRevenue: number;
  totalTransactions: number;
  posRevenue: number;
  onlineRevenue: number;
  posTransactions: number;
  onlineTransactions: number;
  topProducts: TopSellingProductItem[];
  lowStockProducts: LowStockProductItem[];
  salesTrend: DailySalesTrendItem[];
}

interface RawPosTxRow {
  id: string;
  total_amount: number | string;
  created_at: string;
}

interface RawOnlineOrderRow {
  id: string;
  subtotal_amount: number | string;
  total_amount: number | string;
  status: string;
  created_at: string;
}

interface RawSoldItemRow {
  product_id: string | null;
  product_name: string;
  quantity: number | string;
  subtotal: number | string;
}

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

const SHORT_MONTHS_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function toWibDateKey(isoString: string): string {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    return new Date(Date.now() + WIB_OFFSET_MS).toISOString().slice(0, 10);
  }
  const wibDate = new Date(parsed.getTime() + WIB_OFFSET_MS);
  return wibDate.toISOString().slice(0, 10);
}

function formatWibDateLabel(dateKey: string): string {
  const parts = dateKey.split('-');
  if (parts.length !== 3) return dateKey;
  const day = parts[2];
  const monthIdx = Math.max(0, Math.min(11, Number(parts[1]) - 1));
  return `${day} ${SHORT_MONTHS_ID[monthIdx]}`;
}

function buildDailyTrendSkeleton(startDateIso: string, endDateIso: string): Map<string, DailySalesTrendItem> {
  const map = new Map<string, DailySalesTrendItem>();

  const startKey = toWibDateKey(startDateIso);
  const endKey = toWibDateKey(endDateIso);

  const startMs = Date.parse(`${startKey}T00:00:00Z`);
  const endMs = Date.parse(`${endKey}T00:00:00Z`);
  const dayMs = 24 * 60 * 60 * 1000;

  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs > endMs) {
    map.set(endKey, {
      date: endKey,
      label: formatWibDateLabel(endKey),
      posRevenue: 0,
      onlineRevenue: 0,
      totalRevenue: 0,
      transactionCount: 0,
    });
    return map;
  }

  // Batasi maksimal 90 hari agar iterasi tetap ringan
  const maxEndMs = Math.min(endMs, startMs + 90 * dayMs);

  for (let cursor = startMs; cursor <= maxEndMs; cursor += dayMs) {
    const key = new Date(cursor).toISOString().slice(0, 10);
    map.set(key, {
      date: key,
      label: formatWibDateLabel(key),
      posRevenue: 0,
      onlineRevenue: 0,
      totalRevenue: 0,
      transactionCount: 0,
    });
  }

  return map;
}

export async function getSalesReport(storeId: string, startDate: string, endDate: string): Promise<SalesReportData> {
  const cleanStoreId = String(storeId || '').trim();
  const emptyReport: SalesReportData = {
    startDate,
    endDate,
    totalRevenue: 0,
    totalTransactions: 0,
    posRevenue: 0,
    onlineRevenue: 0,
    posTransactions: 0,
    onlineTransactions: 0,
    topProducts: [],
    lowStockProducts: [],
    salesTrend: Array.from(buildDailyTrendSkeleton(startDate, endDate).values()),
  };

  if (!cleanStoreId) {
    return emptyReport;
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return emptyReport;
  }

  // Verifikasi kepemilikan toko oleh pengguna yang sedang login
  const { data: ownedStore } = await supabase.from('stores').select('id').eq('id', cleanStoreId).eq('user_id', user.id).maybeSingle();

  if (!ownedStore) {
    return emptyReport;
  }

  // Jalankan seluruh query laporan secara paralel
  const [posTxRes, onlineOrdersRes, posItemsRes, onlineItemsRes, lowStockRes] = await Promise.all([
    // 1. Transaksi Kasir Offline (POS)
    supabase.from('transactions').select('id, total_amount, created_at').eq('store_id', cleanStoreId).gte('created_at', startDate).lte('created_at', endDate).order('created_at', { ascending: true }),

    // 2. Pesanan Katalog Online (kecuali yang dibatalkan)
    supabase
      .from('orders')
      .select('id, subtotal_amount, total_amount, status, created_at')
      .eq('store_id', cleanStoreId)
      .neq('status', 'cancelled')
      .gte('created_at', startDate)
      .lte('created_at', endDate)
      .order('created_at', { ascending: true }),

    // 3. Item Terjual dari POS
    supabase
      .from('transaction_items')
      .select(
        `
        product_id,
        product_name,
        quantity,
        subtotal,
        transactions!inner (
          store_id,
          created_at
        )
      `,
      )
      .eq('transactions.store_id', cleanStoreId)
      .gte('transactions.created_at', startDate)
      .lte('transactions.created_at', endDate),

    // 4. Item Terjual dari Pesanan Online (status bukan cancelled)
    supabase
      .from('order_items')
      .select(
        `
        product_id,
        product_name,
        quantity,
        subtotal,
        orders!inner (
          store_id,
          status,
          created_at
        )
      `,
      )
      .eq('orders.store_id', cleanStoreId)
      .neq('orders.status', 'cancelled')
      .gte('orders.created_at', startDate)
      .lte('orders.created_at', endDate),

    // 5. Produk Aktif dengan Stok Menipis (stok < 5)
    supabase
      .from('products')
      .select('id, store_id, name, price, stock_quantity, is_available, image_url')
      .eq('store_id', cleanStoreId)
      .eq('is_active', true)
      .lt('stock_quantity', 5)
      .order('stock_quantity', { ascending: true })
      .order('name', { ascending: true }),
  ]);

  const posRows = (posTxRes.data || []) as unknown as RawPosTxRow[];
  const orderRows = (onlineOrdersRes.data || []) as unknown as RawOnlineOrderRow[];
  const posItemRows = (posItemsRes.data || []) as unknown as RawSoldItemRow[];
  const onlineItemRows = (onlineItemsRes.data || []) as unknown as RawSoldItemRow[];

  // Inisialisasi kerangka tren penjualan harian
  const trendMap = buildDailyTrendSkeleton(startDate, endDate);

  let posRevenue = 0;
  for (const tx of posRows) {
    const amount = Math.max(0, Number(tx.total_amount) || 0);
    posRevenue += amount;

    const dateKey = toWibDateKey(tx.created_at);
    const bucket = trendMap.get(dateKey);
    if (bucket) {
      bucket.posRevenue += amount;
      bucket.totalRevenue += amount;
      bucket.transactionCount += 1;
    }
  }

  let onlineRevenue = 0;
  for (const order of orderRows) {
    // Gunakan subtotal_amount (nilai penjualan produk) agar setara dengan transaksi POS
    const amount = Math.max(0, Number(order.subtotal_amount ?? order.total_amount) || 0);
    onlineRevenue += amount;

    const dateKey = toWibDateKey(order.created_at);
    const bucket = trendMap.get(dateKey);
    if (bucket) {
      bucket.onlineRevenue += amount;
      bucket.totalRevenue += amount;
      bucket.transactionCount += 1;
    }
  }

  const posTransactions = posRows.length;
  const onlineTransactions = orderRows.length;
  const totalRevenue = posRevenue + onlineRevenue;
  const totalTransactions = posTransactions + onlineTransactions;

  // Agregasi Produk Terlaris (Top 5) dari POS + Online
  const productSalesMap = new Map<string, TopSellingProductItem>();
  const allSoldItems: RawSoldItemRow[] = [...posItemRows, ...onlineItemRows];

  for (const item of allSoldItems) {
    const qty = Math.max(0, Math.floor(Number(item.quantity) || 0));
    const rev = Math.max(0, Number(item.subtotal) || 0);
    if (qty <= 0) continue;

    const groupKey =
      item.product_id ||
      `name:${String(item.product_name || '')
        .trim()
        .toLowerCase()}`;
    const existing = productSalesMap.get(groupKey);

    if (existing) {
      existing.totalQuantity += qty;
      existing.totalRevenue += rev;
    } else {
      productSalesMap.set(groupKey, {
        productId: item.product_id || null,
        productName: item.product_name || 'Produk',
        totalQuantity: qty,
        totalRevenue: rev,
      });
    }
  }

  const topProducts = Array.from(productSalesMap.values())
    .sort((a, b) => {
      if (b.totalQuantity !== a.totalQuantity) {
        return b.totalQuantity - a.totalQuantity;
      }
      return b.totalRevenue - a.totalRevenue;
    })
    .slice(0, 5);

  const lowStockProducts: LowStockProductItem[] = (lowStockRes.data || []).map((row) => ({
    id: row.id,
    store_id: row.store_id,
    name: row.name,
    price: Math.max(0, Number(row.price) || 0),
    stock_quantity: Math.max(0, Number(row.stock_quantity) || 0),
    is_available: Boolean(row.is_available),
    image_url: row.image_url || null,
  }));

  return {
    startDate,
    endDate,
    totalRevenue,
    totalTransactions,
    posRevenue,
    onlineRevenue,
    posTransactions,
    onlineTransactions,
    topProducts,
    lowStockProducts,
    salesTrend: Array.from(trendMap.values()),
  };
}
