'use server';

import { randomUUID } from 'crypto';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { reduceStock } from '@/actions/stock';

export type PosPaymentMethod = 'cash' | 'qris' | 'transfer' | 'other';

export interface PosCartItemInput {
  productId: string;
  quantity: number;
}

export interface CreatePosTransactionInput {
  items: PosCartItemInput[];
  paymentMethod?: PosPaymentMethod;
  cashReceived?: number;
}

export interface PosTransactionItemSnapshot {
  product_id: string;
  product_name: string;
  unit_price: number;
  quantity: number;
  subtotal: number;
}

export interface CreatePosTransactionResult {
  success: boolean;
  transactionId?: string;
  totalAmount?: number;
  paymentMethod?: PosPaymentMethod;
  cashReceived?: number;
  changeAmount?: number;
  items?: PosTransactionItemSnapshot[];
  createdAt?: string;
  error?: string;
}

const VALID_PAYMENT_METHODS: PosPaymentMethod[] = ['cash', 'qris', 'transfer', 'other'];

export async function createTransaction(input: CreatePosTransactionInput): Promise<CreatePosTransactionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      success: false,
      error: 'Sesi login berakhir. Silakan login kembali.',
    };
  }

  // 1. Ambil toko milik penjual yang sedang login
  const { data: store, error: storeError } = await supabase.from('stores').select('id, name, slug').eq('user_id', user.id).maybeSingle();

  if (storeError || !store) {
    return {
      success: false,
      error: 'Data toko Anda tidak ditemukan. Silakan lengkapi profil toko terlebih dahulu.',
    };
  }

  // 2. Validasi keranjang kasir & metode pembayaran
  if (!Array.isArray(input.items) || input.items.length === 0) {
    return {
      success: false,
      error: 'Keranjang kasir masih kosong. Pilih minimal satu produk.',
    };
  }

  const rawPayment = String(input.paymentMethod || 'cash')
    .trim()
    .toLowerCase() as PosPaymentMethod;
  const paymentMethod: PosPaymentMethod = VALID_PAYMENT_METHODS.includes(rawPayment) ? rawPayment : 'cash';

  const quantityMap = new Map<string, number>();
  for (const item of input.items) {
    const qty = Math.floor(Number(item.quantity));
    if (!item.productId || !Number.isFinite(qty) || qty < 1 || qty > 9999) {
      return {
        success: false,
        error: 'Jumlah item transaksi kasir tidak valid.',
      };
    }
    quantityMap.set(item.productId, (quantityMap.get(item.productId) || 0) + qty);
  }

  // 3. Verifikasi harga dan stok produk dari database milik toko ini
  const productIds = Array.from(quantityMap.keys());
  const { data: dbProducts, error: productsError } = await supabase.from('products').select('id, name, price, stock_quantity, is_active').eq('store_id', store.id).in('id', productIds);

  if (productsError || !dbProducts) {
    console.error('[POS_FETCH_PRODUCTS_ERROR]', {
      storeId: store.id,
      error: productsError,
    });
    return {
      success: false,
      error: 'Gagal memuat data produk dari database.',
    };
  }

  const productMap = new Map(dbProducts.map((p) => [p.id, p]));
  const itemSnapshots: PosTransactionItemSnapshot[] = [];
  let totalAmount = 0;

  for (const [productId, quantity] of quantityMap.entries()) {
    const product = productMap.get(productId);

    if (!product || !product.is_active) {
      return {
        success: false,
        error: 'Salah satu produk tidak ditemukan atau sudah dinonaktifkan.',
      };
    }

    const currentStock = Number(product.stock_quantity) || 0;
    if (currentStock > 0 && currentStock < quantity) {
      return {
        success: false,
        error: `Stok "${product.name}" tidak mencukupi (tersisa ${currentStock} unit).`,
      };
    }

    const unitPrice = Math.max(0, Math.round(Number(product.price) || 0));
    const subtotal = unitPrice * quantity;
    totalAmount += subtotal;

    itemSnapshots.push({
      product_id: product.id,
      product_name: product.name,
      unit_price: unitPrice,
      quantity,
      subtotal,
    });
  }

  // Validasi uang tunai diterima jika metode pembayaran tunai diisi
  let cleanCashReceived: number | undefined;
  let changeAmount: number | undefined;

  if (paymentMethod === 'cash' && input.cashReceived !== undefined) {
    cleanCashReceived = Math.max(0, Math.round(Number(input.cashReceived) || 0));
    if (cleanCashReceived < totalAmount) {
      return {
        success: false,
        error: 'Nominal uang tunai yang diterima kurang dari total belanja.',
      };
    }
    changeAmount = cleanCashReceived - totalAmount;
  }

  // 4. Insert header transaksi ke tabel public.transactions
  const transactionId = randomUUID();
  const createdAt = new Date().toISOString();

  const { error: insertTxError } = await supabase.from('transactions').insert({
    id: transactionId,
    store_id: store.id,
    total_amount: totalAmount,
    payment_method: paymentMethod,
    created_at: createdAt,
  });

  if (insertTxError) {
    console.error('[POS_INSERT_TRANSACTION_ERROR]', {
      storeId: store.id,
      transactionId,
      error: insertTxError,
    });
    return {
      success: false,
      error: `Gagal menyimpan transaksi kasir (${insertTxError.message}).`,
    };
  }

  // 5. Insert rincian item ke tabel public.transaction_items
  const txItemRows = itemSnapshots.map((snapshot) => ({
    transaction_id: transactionId,
    product_id: snapshot.product_id,
    product_name: snapshot.product_name,
    unit_price: snapshot.unit_price,
    quantity: snapshot.quantity,
    subtotal: snapshot.subtotal,
  }));

  const { error: insertTxItemsError } = await supabase.from('transaction_items').insert(txItemRows);

  if (insertTxItemsError) {
    console.error('[POS_INSERT_TRANSACTION_ITEMS_ERROR]', {
      transactionId,
      error: insertTxItemsError,
    });
    return {
      success: false,
      error: `Gagal menyimpan detail item transaksi (${insertTxItemsError.message}).`,
    };
  }

  // 6. Kurangi stok produk & catat ke stock_movements (movement_type: 'out')
  for (const snapshot of itemSnapshots) {
    const stockResult = await reduceStock(snapshot.product_id, snapshot.quantity, transactionId);
    if (!stockResult.success) {
      console.warn('[POS_STOCK_SYNC_WARN]', {
        transactionId,
        productId: snapshot.product_id,
        quantity: snapshot.quantity,
        error: stockResult.error,
      });
    }
  }

  revalidatePath('/');
  revalidatePath(`/${store.slug}`);
  revalidatePath('/dashboard');
  revalidatePath('/dashboard/products');
  revalidatePath('/dashboard/pos');

  return {
    success: true,
    transactionId,
    totalAmount,
    paymentMethod,
    cashReceived: cleanCashReceived,
    changeAmount,
    items: itemSnapshots,
    createdAt,
  };
}
