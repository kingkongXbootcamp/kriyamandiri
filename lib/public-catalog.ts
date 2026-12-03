import { createClient } from '@supabase/supabase-js';

export interface PublicStore {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  whatsapp_number: string;
  city: string;
  origin_postal_code?: string | null;
  origin_area_id?: string | null;
  origin_address?: string | null;
  logo_url: string | null;
  bank_name?: string | null;
  bank_account_number?: string | null;
  bank_account_name?: string | null;
  qris_url?: string | null;
}

export interface PublicProductVariant {
  id: string;
  name: string;
  price: number;
  weight_grams: number;
  stock_quantity: number;
  is_active?: boolean;
}

export interface PublicProduct {
  id: string;
  name: string;
  description: string | null;
  price: number;
  weight_grams?: number;
  stock_quantity?: number;
  image_url: string | null;
  is_available: boolean;
  variants?: PublicProductVariant[];
}

export interface PublicProductWithStore extends PublicProduct {
  store_id: string;
  stores: {
    id: string;
    name: string;
    slug: string;
    city: string;
    logo_url: string | null;
  } | null;
}

interface RawVariantRow {
  id: string;
  name: string;
  price: number | string;
  weight_grams: number | string | null;
  stock_quantity: number | string | null;
  is_active: boolean | null;
}

interface RawStoreRelation {
  id: string;
  name: string;
  slug: string;
  city: string | null;
  logo_url: string | null;
  is_active?: boolean;
}

function createPublicCatalogClient() {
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

function normalizeProductVariants(raw: unknown): PublicProductVariant[] {
  if (!Array.isArray(raw)) return [];

  return (raw as RawVariantRow[])
    .filter((v) => v && v.is_active !== false)
    .map((v) => ({
      id: v.id,
      name: v.name,
      price: Math.max(0, Number(v.price) || 0),
      weight_grams: Math.max(1, Number(v.weight_grams) || 250),
      stock_quantity: Math.max(0, Number(v.stock_quantity) || 0),
      is_active: v.is_active !== false,
    }))
    .sort((a, b) => a.price - b.price);
}

function escapePostgrestLike(input: string): string {
  return input.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function mapRowToProductWithStore(item: {
  id: string;
  store_id: string;
  name: string;
  description: string | null;
  price: number | string;
  weight_grams: number | string | null;
  stock_quantity: number | string | null;
  image_url: string | null;
  is_available: boolean;
  stores?: unknown;
  product_variants?: unknown;
}): PublicProductWithStore | null {
  const storeRel = (Array.isArray(item.stores) ? item.stores[0] : item.stores) as RawStoreRelation | null | undefined;

  if (!storeRel || !storeRel.slug) {
    return null;
  }

  const variants = normalizeProductVariants(item.product_variants);
  const hasVariants = variants.length > 0;

  const effectivePrice = hasVariants ? Math.min(...variants.map((v) => v.price)) : Math.max(0, Number(item.price) || 0);

  const effectiveStock = hasVariants ? variants.reduce((sum, v) => sum + v.stock_quantity, 0) : Math.max(0, Number(item.stock_quantity) || 0);

  const effectiveAvailable = Boolean(item.is_available) && (!hasVariants || variants.some((v) => v.stock_quantity > 0));

  return {
    id: item.id,
    store_id: storeRel.id || item.store_id,
    name: item.name,
    description: item.description || null,
    price: effectivePrice,
    weight_grams: Math.max(1, Number(item.weight_grams) || 250),
    stock_quantity: effectiveStock,
    image_url: item.image_url || null,
    is_available: effectiveAvailable,
    variants,
    stores: {
      id: storeRel.id || item.store_id,
      name: storeRel.name,
      slug: storeRel.slug,
      city: storeRel.city || '',
      logo_url: storeRel.logo_url || null,
    },
  };
}

export async function getPublicStoreBySlug(slug: string): Promise<PublicStore | null> {
  const cleanSlug = decodeURIComponent(slug || '')
    .toLowerCase()
    .trim();
  if (!cleanSlug) return null;

  const supabase = createPublicCatalogClient();
  if (!supabase) return null;

  const { data, error } = await supabase
    .from('stores')
    .select('id, name, slug, description, whatsapp_number, city, origin_postal_code, origin_area_id, logo_url, bank_name, bank_account_number, bank_account_name, qris_url')
    .eq('slug', cleanSlug)
    .eq('is_active', true)
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  return {
    id: data.id,
    name: data.name,
    slug: data.slug,
    description: data.description || null,
    whatsapp_number: data.whatsapp_number,
    city: data.city || '',
    origin_postal_code: data.origin_postal_code || null,
    origin_area_id: data.origin_area_id || null,
    origin_address: null,
    logo_url: data.logo_url || null,
    bank_name: data.bank_name || null,
    bank_account_number: data.bank_account_number || null,
    bank_account_name: data.bank_account_name || null,
    qris_url: data.qris_url || null,
  };
}

export async function getPublicProductsByStoreId(storeId: string): Promise<PublicProduct[]> {
  const cleanStoreId = String(storeId || '').trim();
  if (!cleanStoreId) return [];

  const supabase = createPublicCatalogClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from('products')
    .select(
      `
      id,
      name,
      description,
      price,
      weight_grams,
      stock_quantity,
      image_url,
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
    .eq('store_id', cleanStoreId)
    .eq('is_active', true)
    .order('created_at', { ascending: false });

  if (error || !data) {
    return [];
  }

  return data.map((item) => {
    const variants = normalizeProductVariants(item.product_variants);
    const hasVariants = variants.length > 0;

    const effectivePrice = hasVariants ? Math.min(...variants.map((v) => v.price)) : Math.max(0, Number(item.price) || 0);

    const effectiveStock = hasVariants ? variants.reduce((sum, v) => sum + v.stock_quantity, 0) : Math.max(0, Number(item.stock_quantity) || 0);

    const effectiveAvailable = Boolean(item.is_available) && (!hasVariants || variants.some((v) => v.stock_quantity > 0));

    return {
      id: item.id,
      name: item.name,
      description: item.description || null,
      price: effectivePrice,
      weight_grams: Math.max(1, Number(item.weight_grams) || 250),
      stock_quantity: effectiveStock,
      image_url: item.image_url || null,
      is_available: effectiveAvailable,
      variants,
    };
  });
}

export async function getPublicCatalogBySlug(slug: string): Promise<{
  store: PublicStore;
  products: PublicProduct[];
} | null> {
  const store = await getPublicStoreBySlug(slug);
  if (!store) return null;

  const products = await getPublicProductsByStoreId(store.id);
  return { store, products };
}

/**
 * Mengambil seluruh produk publik dari toko aktif untuk beranda marketplace.
 */
export async function getAllPublicProducts(limit: number = 60): Promise<PublicProductWithStore[]> {
  const supabase = createPublicCatalogClient();
  if (!supabase) return [];

  const safeLimit = Math.max(1, Math.min(200, Math.floor(Number(limit) || 60)));

  const { data, error } = await supabase
    .from('products')
    .select(
      `
      id,
      store_id,
      name,
      description,
      price,
      weight_grams,
      stock_quantity,
      image_url,
      is_available,
      created_at,
      stores!inner (
        id,
        name,
        slug,
        city,
        logo_url,
        is_active
      ),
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
    .eq('is_active', true)
    .eq('stores.is_active', true)
    .order('created_at', { ascending: false })
    .limit(safeLimit);

  if (error || !data) {
    console.error('[GET_ALL_PUBLIC_PRODUCTS_ERROR]', error);
    return [];
  }

  return data.map(mapRowToProductWithStore).filter((item): item is PublicProductWithStore => item !== null);
}

/**
 * Mencari produk publik lintas toko berdasarkan kata kunci nama produk.
 */
export async function searchAllProducts(query: string, limit: number = 60): Promise<PublicProductWithStore[]> {
  const cleanQuery = String(query || '')
    .trim()
    .slice(0, 100);
  if (!cleanQuery) {
    return getAllPublicProducts(limit);
  }

  const supabase = createPublicCatalogClient();
  if (!supabase) return [];

  const safeLimit = Math.max(1, Math.min(200, Math.floor(Number(limit) || 60)));
  const escaped = escapePostgrestLike(cleanQuery);

  const { data, error } = await supabase
    .from('products')
    .select(
      `
      id,
      store_id,
      name,
      description,
      price,
      weight_grams,
      stock_quantity,
      image_url,
      is_available,
      created_at,
      stores!inner (
        id,
        name,
        slug,
        city,
        logo_url,
        is_active
      ),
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
    .eq('is_active', true)
    .eq('stores.is_active', true)
    .ilike('name', `%${escaped}%`)
    .order('created_at', { ascending: false })
    .limit(safeLimit);

  if (error || !data) {
    console.error('[SEARCH_ALL_PRODUCTS_ERROR]', error);
    return [];
  }

  return data.map(mapRowToProductWithStore).filter((item): item is PublicProductWithStore => item !== null);
}
