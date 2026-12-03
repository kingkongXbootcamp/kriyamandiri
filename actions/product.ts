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

export interface SaveProductResult {
  success: boolean;
  productId?: string;
  error?: string;
}

interface SanitizedVariantItem {
  id?: string;
  name: string;
  price: number;
  weight_grams: number;
  stock_quantity: number;
  is_active: boolean;
}

function validateAndSanitizeVariants(variants?: ProductVariantInput[]): { valid: true; items: SanitizedVariantItem[] } | { valid: false; error: string } {
  if (!Array.isArray(variants) || variants.length === 0) {
    return { valid: true, items: [] };
  }

  if (variants.length > 30) {
    return { valid: false, error: 'Maksimal 30 varian per produk.' };
  }

  const seenNames = new Set<string>();
  const result: SanitizedVariantItem[] = [];

  for (let i = 0; i < variants.length; i++) {
    const raw = variants[i];
    const cleanVariantName = stripControlChars(raw.name || '')
      .trim()
      .slice(0, 100);

    if (!cleanVariantName) {
      return { valid: false, error: `Nama varian ke-${i + 1} wajib diisi.` };
    }

    const normalizedKey = cleanVariantName.toLowerCase();
    if (seenNames.has(normalizedKey)) {
      return {
        valid: false,
        error: `Nama varian "${cleanVariantName}" duplikat. Gunakan nama varian yang berbeda.`,
      };
    }
    seenNames.add(normalizedKey);

    const numericPrice = Math.round(Number(raw.price) || 0);
    if (!Number.isFinite(numericPrice) || numericPrice < 100) {
      return {
        valid: false,
        error: `Harga varian "${cleanVariantName}" minimal Rp 100.`,
      };
    }

    const numericWeight = Math.round(Number(raw.weight_grams) || 0);
    if (!Number.isFinite(numericWeight) || numericWeight < 1 || numericWeight > 500000) {
      return {
        valid: false,
        error: `Berat varian "${cleanVariantName}" wajib diisi (1–500.000 gram).`,
      };
    }

    const numericStock = Math.floor(Number(raw.stock_quantity) || 0);
    if (!Number.isFinite(numericStock) || numericStock < 0 || numericStock > 999999) {
      return {
        valid: false,
        error: `Stok varian "${cleanVariantName}" tidak boleh bernilai negatif.`,
      };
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

  return { valid: true, items: result };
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
    console.warn('[GET_SELLER_PRODUCTS_FALLBACK]', error.message);
    const { data: fallbackData, error: fallbackError } = await supabase
      .from('products')
      .select('id, store_id, name, price, description, image_url, is_available, created_at')
      .eq('store_id', store.id)
      .order('created_at', { ascending: false });

    if (fallbackError) {
      throw new Error('Gagal mengambil daftar produk.');
    }

    return (fallbackData || []).map((item) => ({
      id: item.id,
      store_id: item.store_id,
      name: item.name,
      price: Number(item.price) || 0,
      weight_grams: 250,
      stock_quantity: 0,
      description: item.description || null,
      image_url: item.image_url || null,
      is_available: Boolean(item.is_available),
      created_at: item.created_at,
      variants: [],
    }));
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

  if (error) {
    const { data: fallbackProduct } = await supabase
      .from('products')
      .select('id, store_id, name, price, description, image_url, is_available')
      .eq('id', productId)
      .eq('store_id', store.id)
      .maybeSingle();

    if (!fallbackProduct) return null;

    return {
      id: fallbackProduct.id,
      store_id: fallbackProduct.store_id,
      name: fallbackProduct.name,
      price: Number(fallbackProduct.price) || 0,
      weight_grams: 250,
      stock_quantity: 0,
      description: fallbackProduct.description || null,
      image_url: fallbackProduct.image_url || null,
      is_available: Boolean(fallbackProduct.is_available),
      variants: [],
    };
  }

  if (!product) {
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

export async function saveProduct(payload: ProductPayload, productId?: string): Promise<SaveProductResult> {
  try {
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

    const { data: store, error: storeError } = await supabase.from('stores').select('id, user_id, name, slug').eq('user_id', user.id).maybeSingle();

    if (storeError || !store) {
      return {
        success: false,
        error: 'Profil toko belum dibuat. Silakan lengkapi profil toko terlebih dahulu.',
      };
    }

    const cleanName = stripControlChars(payload.name || '').trim();
    const cleanDescription = payload.description ? stripControlChars(payload.description, true).trim() : undefined;

    const variantCheck = validateAndSanitizeVariants(payload.variants);
    if (!variantCheck.valid) {
      return { success: false, error: variantCheck.error };
    }

    const sanitizedVariants = variantCheck.items;
    const activeVariants = sanitizedVariants.filter((v) => v.is_active);
    const hasVariants = activeVariants.length > 0;

    const effectivePrice = hasVariants ? Math.min(...activeVariants.map((v) => v.price)) : Math.round(Number(payload.price) || 0);

    const effectiveWeight = hasVariants ? activeVariants[0].weight_grams : Math.max(1, Math.round(Number(payload.weight_grams) || 250));

    const effectiveStock = hasVariants ? activeVariants.reduce((sum, v) => sum + v.stock_quantity, 0) : Math.max(0, Math.floor(Number(payload.stock_quantity) || 0));

    const validation = validateProductInput({
      name: cleanName,
      price: effectivePrice,
      description: cleanDescription,
    });

    if (!validation.isValid) {
      return {
        success: false,
        error: validation.error || 'Data produk belum valid.',
      };
    }

    // Jika mode edit, ambil produk lama lebih dulu agar foto lama yang tidak diubah selalu lolos
    let existingProduct: {
      id: string;
      store_id: string;
      image_url: string | null;
    } | null = null;

    if (productId) {
      const { data: foundProduct, error: findErr } = await supabase.from('products').select('id, store_id, image_url').eq('id', productId).eq('store_id', store.id).maybeSingle();

      if (findErr) {
        return {
          success: false,
          error: `Gagal memeriksa data produk (${findErr.message}).`,
        };
      }

      if (!foundProduct) {
        return {
          success: false,
          error: 'Produk tidak ditemukan atau Anda tidak memiliki akses untuk mengubahnya.',
        };
      }

      existingProduct = foundProduct;
    }

    let finalImageUrl: string | null = null;
    const rawIncomingImage = payload.image_url ? String(payload.image_url).trim() : '';

    if (!rawIncomingImage) {
      finalImageUrl = null;
    } else if (existingProduct && existingProduct.image_url && rawIncomingImage === existingProduct.image_url.trim()) {
      finalImageUrl = existingProduct.image_url;
    } else {
      const imageValidation = sanitizeOwnedStorageImageUrl(rawIncomingImage, user.id);
      if (!imageValidation.valid) {
        return {
          success: false,
          error: 'URL foto produk tidak sah. Unggah ulang foto melalui formulir produk.',
        };
      }
      finalImageUrl = imageValidation.sanitizedUrl;
    }

    const cleanData = {
      name: cleanName,
      price: effectivePrice,
      weight_grams: effectiveWeight,
      stock_quantity: effectiveStock,
      description: cleanDescription || null,
      image_url: finalImageUrl,
      is_available: Boolean(payload.is_available),
      is_active: true,
      updated_at: new Date().toISOString(),
    };

    let savedProductId = productId || '';

    if (productId && existingProduct) {
      const { data: updated, error: updateError } = await supabase.from('products').update(cleanData).eq('id', productId).eq('store_id', store.id).select('id').single();

      if (updateError || !updated) {
        console.error('[SAVE_PRODUCT_UPDATE_ERROR]', updateError);
        return {
          success: false,
          error: `Gagal memperbarui produk (${updateError?.message || 'Akses ditolak database'}).`,
        };
      }

      savedProductId = updated.id;

      if (existingProduct.image_url && existingProduct.image_url !== cleanData.image_url) {
        const oldStoragePath = extractOwnedStoragePath(existingProduct.image_url, user.id);
        if (oldStoragePath) {
          await supabase.storage.from('product-images').remove([oldStoragePath]);
        }
      }
    } else {
      const { data: inserted, error: insertError } = await supabase
        .from('products')
        .insert({
          ...cleanData,
          store_id: store.id,
        })
        .select('id')
        .single();

      if (insertError || !inserted) {
        console.error('[SAVE_PRODUCT_INSERT_ERROR]', insertError);
        return {
          success: false,
          error: `Gagal menambahkan produk (${insertError?.message || 'Akses ditolak database'}).`,
        };
      }

      savedProductId = inserted.id;
    }

    // Sinkronisasi varian produk pada tabel product_variants
    if (sanitizedVariants.length > 0 || productId) {
      const { data: existingVariants, error: fetchVarErr } = await supabase.from('product_variants').select('id').eq('product_id', savedProductId);

      if (fetchVarErr) {
        console.error('[SAVE_PRODUCT_FETCH_VARIANTS_ERROR]', fetchVarErr);
        if (sanitizedVariants.length > 0) {
          return {
            success: false,
            error: `Tabel product_variants belum siap (${fetchVarErr.message}). Jalankan SQL migration varian di Supabase.`,
          };
        }
      } else {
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
              return {
                success: false,
                error: `Gagal memperbarui varian "${variant.name}" (${updateVarError.message}).`,
              };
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
              return {
                success: false,
                error: `Gagal menyimpan varian "${variant.name}" (${insertVarError.message}).`,
              };
            }
          }
        }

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
      }
    }

    revalidatePath('/');
    revalidatePath('/dashboard');
    revalidatePath('/dashboard/products');
    revalidatePath('/dashboard/pos');
    revalidatePath(`/${store.slug}`);

    return { success: true, productId: savedProductId };
  } catch (err: unknown) {
    console.error('[SAVE_PRODUCT_UNEXPECTED_ERROR]', err);
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan tak terduga saat menyimpan produk.';
    return { success: false, error: message };
  }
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

  revalidatePath('/');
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

  revalidatePath('/');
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
