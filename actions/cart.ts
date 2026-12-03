'use server';

import { createClient } from '@supabase/supabase-js';
import { ServerCartItemInput, ServerCartVerificationResult, VerifiedCartItem } from '@/types/cart';

interface DbProductVariantRow {
  id: string;
  name: string;
  price: number | string;
  weight_grams: number | string | null;
  stock_quantity: number | string | null;
  is_active: boolean | null;
}

interface DbProductRow {
  id: string;
  name: string;
  price: number | string;
  weight_grams: number | string | null;
  stock_quantity: number | string | null;
  image_url: string | null;
  is_active: boolean;
  is_available: boolean;
  product_variants?: DbProductVariantRow[];
}

function createPublicServerClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!supabaseUrl || !supabaseAnonKey) {
    return null;
  }

  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

export async function verifyServerCart(storeSlug: string, items: ServerCartItemInput[]): Promise<ServerCartVerificationResult> {
  const emptyResult = (error: string): ServerCartVerificationResult => ({
    isValid: false,
    error,
    items: [],
    totalQuantity: 0,
    totalWeightGrams: 0,
    subtotalAmount: 0,
  });

  const cleanSlug = decodeURIComponent(storeSlug || '')
    .toLowerCase()
    .trim();

  if (!cleanSlug) {
    return emptyResult('Slug toko tidak valid.');
  }

  if (!Array.isArray(items) || items.length === 0) {
    return emptyResult('Keranjang belanja masih kosong.');
  }

  const supabase = createPublicServerClient();
  if (!supabase) {
    return emptyResult('Konfigurasi server database tidak tersedia.');
  }

  // 1. Ambil data toko aktif
  const { data: store, error: storeError } = await supabase
    .from('stores')
    .select('id, name, slug, whatsapp_number, origin_postal_code, is_active')
    .eq('slug', cleanSlug)
    .eq('is_active', true)
    .maybeSingle();

  if (storeError || !store) {
    return emptyResult('Toko tidak ditemukan atau sedang tidak aktif.');
  }

  // 2. Gabungkan kuantitas item berdasarkan kombinasi productId + variant_id
  const mergedMap = new Map<string, { productId: string; variantId: string | null; quantity: number }>();

  for (const rawItem of items) {
    const productId = String(rawItem.productId || '').trim();
    const variantId = rawItem.variant_id ? String(rawItem.variant_id).trim() : null;
    const qty = Math.floor(Number(rawItem.quantity) || 0);

    if (!productId || qty <= 0) continue;

    const key = variantId ? `${productId}::${variantId}` : productId;
    const existing = mergedMap.get(key);
    if (existing) {
      existing.quantity += qty;
    } else {
      mergedMap.set(key, { productId, variantId, quantity: qty });
    }
  }

  if (mergedMap.size === 0) {
    return emptyResult('Tidak ada item valid di keranjang.');
  }

  // 3. Ambil produk & varian aktif dari database
  const uniqueProductIds = Array.from(new Set(Array.from(mergedMap.values()).map((entry) => entry.productId)));

  const { data: dbProducts, error: productsError } = await supabase
    .from('products')
    .select(
      `
      id,
      name,
      price,
      weight_grams,
      stock_quantity,
      image_url,
      is_active,
      is_available,
      product_variants (
        id,
        name,
        price,
        weight_grams,
        stock_quantity,
        is_active
      )
    `,
    )
    .eq('store_id', store.id)
    .in('id', uniqueProductIds);

  if (productsError || !dbProducts) {
    return emptyResult('Gagal memverifikasi produk di keranjang.');
  }

  const productMap = new Map<string, DbProductRow>((dbProducts as unknown as DbProductRow[]).map((p) => [p.id, p]));

  const verifiedItems: VerifiedCartItem[] = [];
  const removedItemNames: string[] = [];
  let totalQuantity = 0;
  let totalWeightGrams = 0;
  let subtotalAmount = 0;

  for (const entry of mergedMap.values()) {
    const product = productMap.get(entry.productId);

    if (!product || !product.is_active || !product.is_available) {
      removedItemNames.push(product?.name || 'Produk tidak tersedia');
      continue;
    }

    const activeVariants = (product.product_variants || []).filter((v) => v.is_active !== false);

    if (entry.variantId) {
      const matchedVariant = activeVariants.find((v) => v.id === entry.variantId);

      if (!matchedVariant || Number(matchedVariant.stock_quantity) === 0) {
        removedItemNames.push(`${product.name}${matchedVariant ? ` (${matchedVariant.name})` : ''}`);
        continue;
      }

      const availableStock = Math.max(0, Number(matchedVariant.stock_quantity) || 0);
      const safeQty = availableStock > 0 ? Math.min(entry.quantity, availableStock) : entry.quantity;
      const unitPrice = Math.max(0, Math.round(Number(matchedVariant.price) || 0));
      const weightGrams = Math.max(1, Math.round(Number(matchedVariant.weight_grams) || 250));
      const itemSubtotal = unitPrice * safeQty;

      verifiedItems.push({
        productId: product.id,
        variant_id: matchedVariant.id,
        variant_name: matchedVariant.name,
        name: product.name,
        unitPrice,
        weightGrams,
        quantity: safeQty,
        subtotal: itemSubtotal,
        image_url: product.image_url || null,
      });

      totalQuantity += safeQty;
      totalWeightGrams += weightGrams * safeQty;
      subtotalAmount += itemSubtotal;
    } else {
      const availableStock = Math.max(0, Number(product.stock_quantity) || 0);
      const safeQty = availableStock > 0 ? Math.min(entry.quantity, availableStock) : entry.quantity;
      const unitPrice = Math.max(0, Math.round(Number(product.price) || 0));
      const weightGrams = Math.max(1, Math.round(Number(product.weight_grams) || 250));
      const itemSubtotal = unitPrice * safeQty;

      verifiedItems.push({
        productId: product.id,
        variant_id: null,
        variant_name: null,
        name: product.name,
        unitPrice,
        weightGrams,
        quantity: safeQty,
        subtotal: itemSubtotal,
        image_url: product.image_url || null,
      });

      totalQuantity += safeQty;
      totalWeightGrams += weightGrams * safeQty;
      subtotalAmount += itemSubtotal;
    }
  }

  if (verifiedItems.length === 0) {
    return {
      isValid: false,
      error: removedItemNames.length > 0 ? `Produk berikut sudah habis: ${removedItemNames.join(', ')}.` : 'Tidak ada produk yang tersedia di keranjang.',
      items: [],
      totalQuantity: 0,
      totalWeightGrams: 0,
      subtotalAmount: 0,
      removedItemNames,
    };
  }

  return {
    isValid: true,
    storeId: store.id,
    storeName: store.name,
    storeSlug: store.slug,
    storeWhatsappNumber: store.whatsapp_number,
    storeOriginPostalCode: store.origin_postal_code || undefined,
    items: verifiedItems,
    totalQuantity,
    totalWeightGrams: Math.max(250, totalWeightGrams),
    subtotalAmount,
    removedItemNames: removedItemNames.length > 0 ? removedItemNames : undefined,
  };
}
