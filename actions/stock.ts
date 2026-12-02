'use server';

import { createClient as createSupabaseAdminClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';

export interface StockMutationResult {
  success: boolean;
  productId?: string;
  previousStock?: number;
  newStock?: number;
  error?: string;
}

export interface LowStockProduct {
  id: string;
  store_id: string;
  name: string;
  price: number;
  stock_quantity: number;
  is_available: boolean;
  image_url: string | null;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function normalizeUuidOrNull(value?: string | null): string | null {
  if (!value) return null;
  const trimmed = String(value).trim();
  return UUID_REGEX.test(trimmed) ? trimmed : null;
}

/**
 * Menggunakan Service Role di server jika tersedia agar pemotongan stok
 * dari checkout publik (tamu tanpa login) tetap lolos RLS secara aman.
 */
async function getStockSupabaseClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (supabaseUrl && serviceRoleKey) {
    return createSupabaseAdminClient(supabaseUrl, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  }

  return await createClient();
}

/**
 * Mengurangi stock_quantity pada tabel products dan mencatat ke stock_movements (movement_type: 'out').
 */
export async function reduceStock(productId: string, quantity: number, referenceId: string): Promise<StockMutationResult> {
  const cleanProductId = String(productId || '').trim();
  const cleanQty = Math.floor(Number(quantity));

  if (!cleanProductId) {
    return { success: false, error: 'ID produk tidak valid.' };
  }

  if (!Number.isFinite(cleanQty) || cleanQty <= 0) {
    return { success: false, error: 'Jumlah pengurangan stok harus lebih dari 0.' };
  }

  const supabase = await getStockSupabaseClient();

  const { data: product, error: fetchError } = await supabase.from('products').select('id, store_id, name, stock_quantity, is_available').eq('id', cleanProductId).maybeSingle();

  if (fetchError || !product) {
    console.error('[REDUCE_STOCK_FETCH_ERROR]', {
      productId: cleanProductId,
      error: fetchError,
    });
    return {
      success: false,
      error: 'Produk tidak ditemukan saat memperbarui stok.',
    };
  }

  const previousStock = Math.max(0, Number(product.stock_quantity) || 0);
  const newStock = Math.max(0, previousStock - cleanQty);

  // Jika stok sebelumnya > 0 lalu habis menjadi 0, otomatis tandai tidak tersedia di katalog
  const shouldMarkUnavailable = previousStock > 0 && newStock === 0;

  const updatePayload: { stock_quantity: number; is_available?: boolean } = {
    stock_quantity: newStock,
  };

  if (shouldMarkUnavailable) {
    updatePayload.is_available = false;
  }

  const { error: updateError } = await supabase.from('products').update(updatePayload).eq('id', product.id);

  if (updateError) {
    console.error('[REDUCE_STOCK_UPDATE_ERROR]', {
      productId: product.id,
      error: updateError,
    });
    return {
      success: false,
      error: `Gagal mengurangi stok produk (${updateError.message}).`,
    };
  }

  const { error: movementError } = await supabase.from('stock_movements').insert({
    product_id: product.id,
    store_id: product.store_id,
    movement_type: 'out',
    quantity: cleanQty,
    reference_id: normalizeUuidOrNull(referenceId),
  });

  if (movementError) {
    console.error('[REDUCE_STOCK_MOVEMENT_ERROR]', {
      productId: product.id,
      referenceId,
      error: movementError,
    });
    return {
      success: false,
      productId: product.id,
      previousStock,
      newStock,
      error: `Stok berkurang, tetapi gagal mencatat riwayat pergerakan stok (${movementError.message}).`,
    };
  }

  return {
    success: true,
    productId: product.id,
    previousStock,
    newStock,
  };
}

/**
 * Menambah stock_quantity pada tabel products dan mencatat ke stock_movements (movement_type: 'in').
 */
export async function addStock(productId: string, quantity: number, referenceId: string): Promise<StockMutationResult> {
  const cleanProductId = String(productId || '').trim();
  const cleanQty = Math.floor(Number(quantity));

  if (!cleanProductId) {
    return { success: false, error: 'ID produk tidak valid.' };
  }

  if (!Number.isFinite(cleanQty) || cleanQty <= 0) {
    return { success: false, error: 'Jumlah penambahan stok harus lebih dari 0.' };
  }

  const supabase = await getStockSupabaseClient();

  const { data: product, error: fetchError } = await supabase.from('products').select('id, store_id, name, stock_quantity, is_available').eq('id', cleanProductId).maybeSingle();

  if (fetchError || !product) {
    console.error('[ADD_STOCK_FETCH_ERROR]', {
      productId: cleanProductId,
      error: fetchError,
    });
    return {
      success: false,
      error: 'Produk tidak ditemukan saat menambah stok.',
    };
  }

  const previousStock = Math.max(0, Number(product.stock_quantity) || 0);
  const newStock = previousStock + cleanQty;

  const updatePayload: { stock_quantity: number; is_available?: boolean } = {
    stock_quantity: newStock,
  };

  // Aktifkan kembali ketersediaan katalog jika sebelumnya habis
  if (newStock > 0 && !product.is_available) {
    updatePayload.is_available = true;
  }

  const { error: updateError } = await supabase.from('products').update(updatePayload).eq('id', product.id);

  if (updateError) {
    console.error('[ADD_STOCK_UPDATE_ERROR]', {
      productId: product.id,
      error: updateError,
    });
    return {
      success: false,
      error: `Gagal menambah stok produk (${updateError.message}).`,
    };
  }

  const { error: movementError } = await supabase.from('stock_movements').insert({
    product_id: product.id,
    store_id: product.store_id,
    movement_type: 'in',
    quantity: cleanQty,
    reference_id: normalizeUuidOrNull(referenceId),
  });

  if (movementError) {
    console.error('[ADD_STOCK_MOVEMENT_ERROR]', {
      productId: product.id,
      referenceId,
      error: movementError,
    });
    return {
      success: false,
      productId: product.id,
      previousStock,
      newStock,
      error: `Stok bertambah, tetapi gagal mencatat riwayat pergerakan stok (${movementError.message}).`,
    };
  }

  return {
    success: true,
    productId: product.id,
    previousStock,
    newStock,
  };
}

/**
 * Mengambil daftar produk aktif milik toko dengan stok di bawah atau sama dengan threshold.
 */
export async function getLowStockProducts(storeId: string, threshold: number = 5): Promise<LowStockProduct[]> {
  const cleanStoreId = String(storeId || '').trim();
  if (!cleanStoreId) {
    return [];
  }

  const safeThreshold = Math.max(0, Math.floor(Number(threshold) || 5));
  const supabase = await getStockSupabaseClient();

  const { data, error } = await supabase
    .from('products')
    .select('id, store_id, name, price, stock_quantity, is_available, image_url')
    .eq('store_id', cleanStoreId)
    .eq('is_active', true)
    .lt('stock_quantity', safeThreshold)
    .order('stock_quantity', { ascending: true })
    .order('name', { ascending: true });

  if (error) {
    console.error('[GET_LOW_STOCK_PRODUCTS_ERROR]', {
      storeId: cleanStoreId,
      threshold: safeThreshold,
      error,
    });
    return [];
  }

  return (data || []).map((row) => ({
    id: row.id,
    store_id: row.store_id,
    name: row.name,
    price: Number(row.price) || 0,
    stock_quantity: Number(row.stock_quantity) || 0,
    is_available: Boolean(row.is_available),
    image_url: row.image_url || null,
  }));
}
