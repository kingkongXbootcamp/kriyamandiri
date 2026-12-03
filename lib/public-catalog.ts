import { createClient } from '@supabase/supabase-js';

export interface PublicStore {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  whatsapp_number: string;
  city: string;
  origin_postal_code?: string | null;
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

export async function getPublicStoreBySlug(slug: string): Promise<PublicStore | null> {
  const cleanSlug = decodeURIComponent(slug || '')
    .toLowerCase()
    .trim();
  if (!cleanSlug) return null;

  const supabase = createPublicCatalogClient();
  if (!supabase) return null;

  const { data, error } = await supabase
    .from('stores')
    .select('id, name, slug, description, whatsapp_number, city, origin_postal_code, logo_url, bank_name, bank_account_number, bank_account_name, qris_url')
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
    const rawVariants = Array.isArray(item.product_variants) ? item.product_variants : [];

    const variants: PublicProductVariant[] = rawVariants
      .filter((v) => v.is_active !== false)
      .map((v) => ({
        id: v.id,
        name: v.name,
        price: Math.max(0, Number(v.price) || 0),
        weight_grams: Math.max(1, Number(v.weight_grams) || 250),
        stock_quantity: Math.max(0, Number(v.stock_quantity) || 0),
        is_active: Boolean(v.is_active),
      }))
      .sort((a, b) => a.price - b.price);

    return {
      id: item.id,
      name: item.name,
      description: item.description || null,
      price: Math.max(0, Number(item.price) || 0),
      weight_grams: Math.max(1, Number(item.weight_grams) || 250),
      stock_quantity: Math.max(0, Number(item.stock_quantity) || 0),
      image_url: item.image_url || null,
      is_available: Boolean(item.is_available),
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
