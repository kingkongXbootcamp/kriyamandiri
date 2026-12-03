'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { validateProductInput } from '@/lib/product-validators';
import { extractOwnedStoragePath } from '@/lib/image-compressor';
import { sanitizeOwnedStorageImageUrl, stripControlChars } from '@/lib/security';

export interface ProductVariantInput {
  id?: string;
  name: string;
  price: number;
  weight_grams: number;
  stock_quantity: number;
  is_active?: boolean;
}

export interface ProductVariantRecord {
  id: string;
  product_id: string;
  name: string;
  price: number;
  weight_grams: number;
  stock_quantity: number;
  is_active: boolean;
}

export interface ProductPayload {
  name: string;
  price: number;
  weight_grams?: number;
  stock_quantity?: number;
  description?: string;
  image_url?: string | null;
  is_available: boolean;
  variants?: ProductVariantInput[];
}

export interface ProductRecord {
  id: string;
  store_id: string;
  name: string;
  price: number;
  weight_grams: number;
  stock_quantity: number;
  description: string | null;
  image_url: string | null;
  is_available: boolean;
  created_at?: string;
  variants: ProductVariantRecord[];
}

interface SanitizedVariantItem {
  id?: string;
  name: string;
  price: number;
  weight_grams: number;
  stock_quantity: number;
  is_active: boolean;
}

function validateAndSanitizeVariants(variants?: ProductVariantInput[]): SanitizedVariantItem[] {
  if (!Array.isArray(variants) || variants.length === 0) {
    return [];
  }

  if (variants.length > 30) {
    throw new Error('Maksimal 30 varian per produk.');
  }

  const seenNames = new Set<string>();
  const result: SanitizedVariantItem[] = [];

  for (let i = 0; i < variants.length; i++) {
    const raw = variants[i];
    const cleanVariantName = stripControlChars(raw.name || '')
      .trim()
      .slice(0, 100);

    if (!cleanVariantName) {
      throw new Error(`Nama varian ke-${i + 1} wajib diisi.`);
    }

    const normalizedKey = cleanVariantName.toLowerCase();
    if (seenNames.has(normalizedKey)) {
      throw new Error(`Nama varian "${cleanVariantName}" duplikat. Gunakan nama varian yang berbeda.`);
    }
    seenNames.add(normalizedKey);

    const numericPrice = Math.round(Number(raw.price) || 0);
    if (!Number.isFinite(numericPrice) || numericPrice < 100) {
      throw new Error(`Harga varian "${cleanVariantName}" minimal Rp 100.`);
    }

    const numericWeight = Math.round(Number(raw.weight_grams) || 0);
    if (!Number.isFinite(numericWeight) || numericWeight < 1 || numericWeight > 500000) {
      throw new Error(`Berat varian "${cleanVariantName}" wajib diisi (1–500.000 gram).`);
    }

    const numericStock = Math.floor(Number(raw.stock_quantity) || 0);
    if (!Number.isFinite(numericStock) || numericStock < 0 || numericStock > 999999) {
      throw new Error(`Stok varian "${cleanVariantName}" tidak boleh bernilai negatif.`);
    }

    result.push({
      id: raw.id ? String(raw.id).trim() : undefined,
      name: cleanVariantName,
      price: numericPrice,
      weight_grams: numericWeight,
      stock_quantity: numericStock,
      is_active: raw.is_active !== undefined ? Boolean(raw.is_active) : true,
    });
  }

  return result;
}

export async function getAuthenticatedSellerStore() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    throw new Error('Sesi login berakhir. Silakan masuk kembali.');
  }

  const { data: store, error } = await supabase.from('stores').select('id, user_id, name, slug').eq('user_id', user.id).maybeSingle();

  if (error) {
    throw new Error('Gagal memuat data toko.');
  }

  return { user, store };
}

export async function getSellerProducts(): Promise<ProductRecord[]> {
  const { store } = await getAuthenticatedSellerStore();
  if (!store) return [];

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('products')
    .select(
      `
      id,
      store_id,
      name,
      price,
      weight_grams,
      stock_quantity,
      description,
      image_url,
      is_available,
      created_at,
      product_variants (
        id,
        product_id,
        name,
        price,
        weight_grams,
        stock_quantity,
        is_active
      )
    `,
    )
    .eq('store_id', store.id)
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error('Gagal mengambil daftar produk.');
  }

  return (data || []).map((item) => {
    const rawVariants = Array.isArray(item.product_variants) ? item.product_variants : [];

    const variants: ProductVariantRecord[] = rawVariants
      .filter((v) => v.is_active !== false)
      .map((v) => ({
        id: v.id,
        product_id: v.product_id,
        name: v.name,
        price: Number(v.price) || 0,
        weight_grams: Number(v.weight_grams) || 250,
        stock_quantity: Number(v.stock_quantity) || 0,
        is_active: Boolean(v.is_active),
      }))
      .sort((a, b) => a.price - b.price);

    return {
      id: item.id,
      store_id: item.store_id,
      name: item.name,
      price: Number(item.price) || 0,
      weight_grams: Number(item.weight_grams) || 250,
      stock_quantity: Number(item.stock_quantity) || 0,
      description: item.description || null,
      image_url: item.image_url || null,
      is_available: Boolean(item.is_available),
      created_at: item.created_at,
      variants,
    };
  });
}

export async function getOwnedProductById(productId: string): Promise<ProductRecord | null> {
  const { store } = await getAuthenticatedSellerStore();
  if (!store) return null;

  const supabase = await createClient();
  const { data: product, error } = await supabase
    .from('products')
    .select(
      `
      id,
      store_id,
      name,
      price,
      weight_grams,
      stock_quantity,
      description,
      image_url,
      is_available,
      product_variants (
        id,
        product_id,
        name,
        price,
        weight_grams,
        stock_quantity,
        is_active
      )
    `,
    )
    .eq('id', productId)
    .eq('store_id', store.id)
    .maybeSingle();

  if (error || !product) {
    return null;
  }

  const rawVariants = Array.isArray(product.product_variants) ? product.product_variants : [];

  const variants: ProductVariantRecord[] = rawVariants
    .filter((v) => v.is_active !== false)
    .map((v) => ({
      id: v.id,
      product_id: v.product_id,
      name: v.name,
      price: Number(v.price) || 0,
      weight_grams: Number(v.weight_grams) || 250,
      stock_quantity: Number(v.stock_quantity) || 0,
      is_active: Boolean(v.is_active),
    }))
    .sort((a, b) => a.price - b.price);

  return {
    id: product.id,
    store_id: product.store_id,
    name: product.name,
    price: Number(product.price) || 0,
    weight_grams: Number(product.weight_grams) || 250,
    stock_quantity: Number(product.stock_quantity) || 0,
    description: product.description || null,
    image_url: product.image_url || null,
    is_available: Boolean(product.is_available),
    variants,
  };
}

export async function saveProduct(payload: ProductPayload, productId?: string): Promise<{ success: boolean; productId: string }> {
  const { user, store } = await getAuthenticatedSellerStore();
  if (!store) {
    throw new Error('Profil toko belum dibuat. Silakan lengkapi profil toko terlebih dahulu.');
  }

  const cleanName = stripControlChars(payload.name || '').trim();
  const cleanDescription = payload.description ? stripControlChars(payload.description, true).trim() : undefined;

  const sanitizedVariants = validateAndSanitizeVariants(payload.variants);
  const activeVariants = sanitizedVariants.filter((v) => v.is_active);
  const hasVariants = activeVariants.length > 0;

  // Jika produk memiliki varian, gunakan harga terendah & total stok varian sebagai default induk
  const effectivePrice = hasVariants ? Math.min(...activeVariants.map((v) => v.price)) : Math.round(Number(payload.price) || 0);

  const effectiveWeight = hasVariants ? activeVariants[0].weight_grams : Math.max(1, Math.round(Number(payload.weight_grams) || 250));

  const effectiveStock = hasVariants ? activeVariants.reduce((sum, v) => sum + v.stock_quantity, 0) : Math.max(0, Math.floor(Number(payload.stock_quantity) || 0));

  const validation = validateProductInput({
    name: cleanName,
    price: effectivePrice,
    description: cleanDescription,
  });

  if (!validation.isValid) {
    throw new Error(validation.error);
  }

  // Verifikasi bahwa image_url benar-benar berasal dari bucket storage milik user.id ini
  const imageValidation = sanitizeOwnedStorageImageUrl(payload.image_url, user.id);
  if (!imageValidation.valid) {
    throw new Error('URL foto produk tidak sah. Unggah foto melalui formulir produk.');
  }

  const supabase = await createClient();
  const cleanData = {
    name: cleanName,
    price: effectivePrice,
    weight_grams: effectiveWeight,
    stock_quantity: effectiveStock,
    description: cleanDescription || null,
    image_url: imageValidation.sanitizedUrl,
    is_available: Boolean(payload.is_available),
    updated_at: new Date().toISOString(),
  };

  let savedProductId = productId || '';

  if (productId) {
    const { data: existingProduct } = await supabase.from('products').select('id, store_id, image_url').eq('id', productId).eq('store_id', store.id).maybeSingle();

    if (!existingProduct) {
      throw new Error('Produk tidak ditemukan atau Anda tidak memiliki akses untuk mengubahnya.');
    }

    const { data: updated, error } = await supabase.from('products').update(cleanData).eq('id', productId).eq('store_id', store.id).select('id').single();

    if (error) {
      throw new Error('Gagal memperbarui produk.');
    }

    savedProductId = updated.id;

    if (existingProduct.image_url && existingProduct.image_url !== cleanData.image_url) {
      const oldStoragePath = extractOwnedStoragePath(existingProduct.image_url, user.id);
      if (oldStoragePath) {
        await supabase.storage.from('product-images').remove([oldStoragePath]);
      }
    }
  } else {
    const { data: inserted, error } = await supabase
      .from('products')
      .insert({
        ...cleanData,
        store_id: store.id,
      })
      .select('id')
      .single();

    if (error) {
      throw new Error('Gagal menambahkan produk.');
    }

    savedProductId = inserted.id;
  }

  // Sinkronisasi tabel product_variants
  const { data: existingVariants } = await supabase.from('product_variants').select('id').eq('product_id', savedProductId);

  const existingIds = new Set((existingVariants || []).map((v) => v.id));
  const keptIds = new Set<string>();

  for (const variant of sanitizedVariants) {
    if (variant.id && existingIds.has(variant.id)) {
      keptIds.add(variant.id);
      const { error: updateVarError } = await supabase
        .from('product_variants')
        .update({
          name: variant.name,
          price: variant.price,
          weight_grams: variant.weight_grams,
          stock_quantity: variant.stock_quantity,
          is_active: variant.is_active,
          updated_at: new Date().toISOString(),
        })
        .eq('id', variant.id)
        .eq('product_id', savedProductId);

      if (updateVarError) {
        throw new Error(`Gagal memperbarui varian "${variant.name}" (${updateVarError.message}).`);
      }
    } else {
      const { error: insertVarError } = await supabase.from('product_variants').insert({
        product_id: savedProductId,
        name: variant.name,
        price: variant.price,
        weight_grams: variant.weight_grams,
        stock_quantity: variant.stock_quantity,
        is_active: variant.is_active,
      });

      if (insertVarError) {
        throw new Error(`Gagal menyimpan varian "${variant.name}" (${insertVarError.message}).`);
      }
    }
  }

  // Nonaktifkan varian lama yang dihapus penjual di form (aman untuk riwayat pesanan)
  const removedIds = Array.from(existingIds).filter((id) => !keptIds.has(id));
  if (removedIds.length > 0) {
    await supabase
      .from('product_variants')
      .update({
        is_active: false,
        updated_at: new Date().toISOString(),
      })
      .eq('product_id', savedProductId)
      .in('id', removedIds);
  }

  revalidatePath('/');
  revalidatePath('/dashboard');
  revalidatePath('/dashboard/products');
  revalidatePath('/dashboard/pos');
  revalidatePath(`/${store.slug}`);

  return { success: true, productId: savedProductId };
}

export async function toggleProductAvailability(productId: string, isAvailable: boolean): Promise<{ success: boolean }> {
  const { store } = await getAuthenticatedSellerStore();
  if (!store) {
    throw new Error('Toko tidak ditemukan.');
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from('products')
    .update({
      is_available: Boolean(isAvailable),
      updated_at: new Date().toISOString(),
    })
    .eq('id', productId)
    .eq('store_id', store.id);

  if (error) {
    throw new Error('Gagal mengubah status produk.');
  }

  revalidatePath('/dashboard');
  revalidatePath('/dashboard/products');
  revalidatePath(`/${store.slug}`);
  return { success: true };
}

export async function deleteProduct(productId: string): Promise<{ success: boolean }> {
  const { user, store } = await getAuthenticatedSellerStore();
  if (!store) {
    throw new Error('Toko tidak ditemukan.');
  }

  const supabase = await createClient();

  const { data: product } = await supabase.from('products').select('id, image_url').eq('id', productId).eq('store_id', store.id).maybeSingle();

  if (!product) {
    throw new Error('Produk tidak ditemukan atau Anda tidak berhak menghapusnya.');
  }

  const { error: deleteError } = await supabase.from('products').delete().eq('id', productId).eq('store_id', store.id);

  if (deleteError) {
    throw new Error('Gagal menghapus produk.');
  }

  if (product.image_url) {
    const storagePath = extractOwnedStoragePath(product.image_url, user.id);
    if (storagePath) {
      await supabase.storage.from('product-images').remove([storagePath]);
    }
  }

  revalidatePath('/dashboard');
  revalidatePath('/dashboard/products');
  revalidatePath(`/${store.slug}`);
  return { success: true };
}

export async function removeOrphanedUpload(imageUrl: string): Promise<void> {
  const { user } = await getAuthenticatedSellerStore();
  const storagePath = extractOwnedStoragePath(imageUrl, user.id);
  if (!storagePath) return;

  const supabase = await createClient();
  await supabase.storage.from('product-images').remove([storagePath]);
}
