'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { isValidSlug, RESERVED_SLUGS, sanitizeAndValidateWhatsApp, validateStoreLogoUrl } from '@/lib/validators';
import { extractOwnedStoragePath } from '@/lib/image-compressor';
import { stripControlChars } from '@/lib/security';
import { searchBiteshipArea } from '@/lib/biteship';

export interface StoreInput {
  name: string;
  slug: string;
  description?: string;
  whatsapp_number: string;
  city: string;
  origin_postal_code?: string;
  logo_url?: string;
  bank_name?: string;
  bank_account_number?: string;
  bank_account_name?: string;
  qris_url?: string;
}

export interface StoreRecord {
  id: string;
  user_id: string;
  name: string;
  slug: string;
  description: string;
  whatsapp_number: string;
  city: string;
  origin_postal_code: string;
  logo_url: string;
  bank_name: string;
  bank_account_number: string;
  bank_account_name: string;
  qris_url: string;
}

export interface SaveStoreActionResult {
  success: boolean;
  error?: string;
  store?: StoreRecord;
}

const STORE_SELECT_COLUMNS = 'id, user_id, name, slug, description, whatsapp_number, city, origin_postal_code, logo_url, bank_name, bank_account_number, bank_account_name, qris_url';

function extractStoreAssetStoragePath(publicUrl: string | null | undefined, userId: string): string | null {
  if (!publicUrl) return null;
  const marker = '/storage/v1/object/public/store-assets/';
  const idx = publicUrl.indexOf(marker);
  if (idx === -1) return null;

  const objectPath = decodeURIComponent(publicUrl.slice(idx + marker.length).split('?')[0]);
  if (!objectPath.startsWith(`${userId}/`)) {
    return null;
  }
  return objectPath;
}

function mapSupabaseStoreError(error: { code?: string; message?: string; details?: string; hint?: string }, fallbackMessage: string): string {
  switch (error.code) {
    case '42501':
      return 'Akses ditolak oleh kebijakan keamanan database (RLS). Anda tidak berhak mengubah toko ini.';
    case 'PGRST116':
      return 'Data toko tidak ditemukan atau Anda tidak berhak mengedit toko ini.';
    case '23505':
      return 'URL/Slug toko ini sudah dipakai toko lain. Silakan gunakan slug yang berbeda.';
    case '42703':
      return `Struktur kolom database belum sinkron (${error.message || 'kolom tidak ditemukan'}).`;
    default:
      return error.message ? `${fallbackMessage} (${error.message})` : fallbackMessage;
  }
}

export async function getCurrentUserStore(): Promise<StoreRecord | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    throw new Error('Akses tidak diizinkan. Silakan login terlebih dahulu.');
  }

  const { data, error } = await supabase.from('stores').select(STORE_SELECT_COLUMNS).eq('user_id', user.id).maybeSingle();

  if (error) {
    console.error('[STORE_ACTION_ERROR] Gagal memuat profil toko:', {
      userId: user.id,
      code: error.code,
      message: error.message,
    });
    throw new Error('Gagal memuat profil toko.');
  }

  if (!data) return null;

  return {
    id: data.id,
    user_id: data.user_id,
    name: data.name,
    slug: data.slug,
    description: data.description || '',
    whatsapp_number: data.whatsapp_number,
    city: data.city,
    origin_postal_code: data.origin_postal_code || '',
    logo_url: data.logo_url || '',
    bank_name: data.bank_name || '',
    bank_account_number: data.bank_account_number || '',
    bank_account_name: data.bank_account_name || '',
    qris_url: data.qris_url || '',
  };
}

export async function checkSlugAvailability(slug: string, currentStoreId?: string): Promise<boolean> {
  const cleanSlug = slug.toLowerCase().trim();
  if (!isValidSlug(cleanSlug)) {
    return false;
  }

  const supabase = await createClient();
  let query = supabase.from('stores').select('id').eq('slug', cleanSlug);

  if (currentStoreId) {
    query = query.neq('id', currentStoreId);
  }

  const { data, error } = await query.maybeSingle();
  if (error) {
    return false;
  }

  return !data;
}

export async function saveStoreProfile(input: StoreInput, existingStoreId?: string): Promise<SaveStoreActionResult> {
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

  const cleanName = stripControlChars(input.name || '').trim();
  if (cleanName.length < 3 || cleanName.length > 100) {
    return {
      success: false,
      error: 'Nama toko harus antara 3 hingga 100 karakter.',
    };
  }

  const cleanCity = stripControlChars(input.city || '').trim();
  if (cleanCity.length < 2 || cleanCity.length > 100) {
    return {
      success: false,
      error: 'Kota atau lokasi toko wajib diisi (2–100 karakter).',
    };
  }

  const cleanOriginPostalCode = String(input.origin_postal_code || '')
    .replace(/\D/g, '')
    .trim();
  if (!/^\d{5}$/.test(cleanOriginPostalCode)) {
    return {
      success: false,
      error: 'Kode pos toko wajib diisi (5 digit angka, contoh: 13720).',
    };
  }

  const cleanDescription = input.description ? stripControlChars(input.description, true).trim().slice(0, 300) : null;

  const cleanSlug = (input.slug || '').toLowerCase().trim();
  if (RESERVED_SLUGS.has(cleanSlug)) {
    return {
      success: false,
      error: `Slug "${cleanSlug}" dicadangkan oleh sistem. Silakan pilih nama tautan lain.`,
    };
  }

  if (!isValidSlug(cleanSlug)) {
    return {
      success: false,
      error: 'Format slug tidak valid. Gunakan minimal 3 karakter huruf kecil, angka, dan tanda strip (-).',
    };
  }

  const isSlugFree = await checkSlugAvailability(cleanSlug, existingStoreId);
  if (!isSlugFree) {
    return {
      success: false,
      error: 'Slug sudah dipakai toko lain. Silakan pilih tautan unik lainnya.',
    };
  }

  const phoneValidation = sanitizeAndValidateWhatsApp(input.whatsapp_number);
  if (!phoneValidation.isValid) {
    return {
      success: false,
      error: 'Nomor WhatsApp tidak valid. Gunakan nomor aktif format Indonesia (contoh: 08123456789).',
    };
  }

  const logoValidation = validateStoreLogoUrl(input.logo_url);
  if (!logoValidation.valid) {
    return {
      success: false,
      error: 'Logo toko tidak valid. Silakan unggah ulang foto logo toko Anda.',
    };
  }

  const cleanBankName = input.bank_name ? stripControlChars(input.bank_name).trim().slice(0, 60) : null;

  const cleanBankAccountNumber = input.bank_account_number
    ? stripControlChars(input.bank_account_number)
        .replace(/[^\d\s-]/g, '')
        .trim()
        .slice(0, 40)
    : null;

  const cleanBankAccountName = input.bank_account_name ? stripControlChars(input.bank_account_name).trim().slice(0, 100) : null;

  const qrisValidation = validateStoreLogoUrl(input.qris_url);
  if (!qrisValidation.valid) {
    return {
      success: false,
      error: 'Gambar QRIS tidak valid. Silakan unggah ulang foto QRIS toko Anda.',
    };
  }

  // Otomatis cari origin_area_id Biteship berdasarkan kode pos toko agar kalkulasi ongkir instan akurat
  let resolvedOriginAreaId: string | undefined;
  try {
    const matchedAreas = await searchBiteshipArea(cleanOriginPostalCode);
    if (matchedAreas.length > 0 && matchedAreas[0]?.id) {
      resolvedOriginAreaId = matchedAreas[0].id;
    }
  } catch (areaErr) {
    console.warn('[STORE_ORIGIN_AREA_WARN] Gagal resolve origin_area_id saat simpan profil:', areaErr);
  }

  const payload = {
    name: cleanName,
    slug: cleanSlug,
    description: cleanDescription,
    whatsapp_number: phoneValidation.formatted,
    city: cleanCity,
    origin_postal_code: cleanOriginPostalCode,
    ...(resolvedOriginAreaId ? { origin_area_id: resolvedOriginAreaId } : {}),
    logo_url: logoValidation.sanitizedUrl,
    bank_name: cleanBankName || null,
    bank_account_number: cleanBankAccountNumber || null,
    bank_account_name: cleanBankAccountName || null,
    qris_url: qrisValidation.sanitizedUrl,
    updated_at: new Date().toISOString(),
  };

  if (existingStoreId) {
    const { data: currentStore, error: fetchError } = await supabase.from('stores').select('id, user_id, slug, logo_url, qris_url').eq('id', existingStoreId).maybeSingle();

    if (fetchError) {
      return {
        success: false,
        error: mapSupabaseStoreError(fetchError, 'Gagal memeriksa kepemilikan toko.'),
      };
    }

    if (!currentStore || currentStore.user_id !== user.id) {
      return {
        success: false,
        error: 'Anda tidak berhak mengedit toko ini.',
      };
    }

    const { data, error } = await supabase.from('stores').update(payload).eq('id', existingStoreId).eq('user_id', user.id).select(STORE_SELECT_COLUMNS).single();

    if (error) {
      console.error('[STORE_ACTION_ERROR] Gagal UPDATE tabel stores:', {
        storeId: existingStoreId,
        code: error.code,
        message: error.message,
      });
      return {
        success: false,
        error: mapSupabaseStoreError(error, 'Gagal memperbarui profil toko.'),
      };
    }

    // Hapus file logo/QRIS lama di bucket store-assets jika diganti atau dihapus
    const staleAssetPaths: string[] = [];
    if (currentStore.logo_url && currentStore.logo_url !== logoValidation.sanitizedUrl) {
      const oldLogoPath = extractStoreAssetStoragePath(currentStore.logo_url, user.id);
      if (oldLogoPath) staleAssetPaths.push(oldLogoPath);
    }
    if (currentStore.qris_url && currentStore.qris_url !== qrisValidation.sanitizedUrl) {
      const oldQrisPath = extractStoreAssetStoragePath(currentStore.qris_url, user.id);
      if (oldQrisPath) staleAssetPaths.push(oldQrisPath);
    }

    if (staleAssetPaths.length > 0) {
      await supabase.storage.from('store-assets').remove(staleAssetPaths);
    }

    revalidatePath('/');
    revalidatePath('/dashboard');
    revalidatePath('/dashboard/profile');
    if (currentStore.slug && currentStore.slug !== cleanSlug) {
      revalidatePath(`/${currentStore.slug}`);
      revalidatePath(`/${currentStore.slug}/checkout`);
    }
    revalidatePath(`/${cleanSlug}`);
    revalidatePath(`/${cleanSlug}/checkout`);

    return {
      success: true,
      store: {
        id: data.id,
        user_id: data.user_id,
        name: data.name,
        slug: data.slug,
        description: data.description || '',
        whatsapp_number: data.whatsapp_number,
        city: data.city,
        origin_postal_code: data.origin_postal_code || '',
        logo_url: data.logo_url || '',
        bank_name: data.bank_name || '',
        bank_account_number: data.bank_account_number || '',
        bank_account_name: data.bank_account_name || '',
        qris_url: data.qris_url || '',
      },
    };
  } else {
    const { data: alreadyOwned } = await supabase.from('stores').select('id').eq('user_id', user.id).maybeSingle();

    if (alreadyOwned) {
      return {
        success: false,
        error: 'Akun Anda sudah memiliki toko terdaftar.',
      };
    }

    const { data, error } = await supabase
      .from('stores')
      .insert({
        ...payload,
        user_id: user.id,
      })
      .select(STORE_SELECT_COLUMNS)
      .single();

    if (error) {
      console.error('[STORE_ACTION_ERROR] Gagal INSERT tabel stores:', {
        userId: user.id,
        code: error.code,
        message: error.message,
      });
      return {
        success: false,
        error: mapSupabaseStoreError(error, 'Gagal mendaftarkan toko baru.'),
      };
    }

    revalidatePath('/');
    revalidatePath('/dashboard');
    revalidatePath('/dashboard/profile');
    revalidatePath(`/${cleanSlug}`);
    revalidatePath(`/${cleanSlug}/checkout`);

    return {
      success: true,
      store: {
        id: data.id,
        user_id: data.user_id,
        name: data.name,
        slug: data.slug,
        description: data.description || '',
        whatsapp_number: data.whatsapp_number,
        city: data.city,
        origin_postal_code: data.origin_postal_code || '',
        logo_url: data.logo_url || '',
        bank_name: data.bank_name || '',
        bank_account_number: data.bank_account_number || '',
        bank_account_name: data.bank_account_name || '',
        qris_url: data.qris_url || '',
      },
    };
  }
}

export async function deleteStore(storeId: string): Promise<{ success: boolean }> {
  const cleanStoreId = String(storeId || '').trim();
  if (!cleanStoreId) {
    throw new Error('ID toko tidak valid.');
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    throw new Error('Sesi login berakhir. Silakan login kembali.');
  }

  const { data: ownedStore, error: fetchError } = await supabase.from('stores').select('id, user_id, slug, logo_url, qris_url').eq('id', cleanStoreId).eq('user_id', user.id).maybeSingle();

  if (fetchError || !ownedStore) {
    throw new Error('Toko tidak ditemukan atau Anda tidak memiliki hak akses untuk menghapusnya.');
  }

  const { data: storeProducts } = await supabase.from('products').select('image_url').eq('store_id', ownedStore.id);

  const { error: deleteError } = await supabase.from('stores').delete().eq('id', ownedStore.id).eq('user_id', user.id);

  if (deleteError) {
    throw new Error('Gagal menghapus toko. Silakan coba lagi.');
  }

  // Hapus gambar produk di bucket product-images
  if (storeProducts && storeProducts.length > 0) {
    const productPathsToRemove = storeProducts.map((item) => extractOwnedStoragePath(item.image_url, user.id)).filter((path): path is string => Boolean(path));

    if (productPathsToRemove.length > 0) {
      await supabase.storage.from('product-images').remove(productPathsToRemove);
    }
  }

  // Hapus logo & QRIS toko di bucket store-assets
  const storeAssetPaths = [ownedStore.logo_url, ownedStore.qris_url].map((url) => extractStoreAssetStoragePath(url, user.id)).filter((path): path is string => Boolean(path));

  if (storeAssetPaths.length > 0) {
    await supabase.storage.from('store-assets').remove(storeAssetPaths);
  }

  revalidatePath('/');
  revalidatePath('/dashboard');
  revalidatePath('/dashboard/profile');
  revalidatePath('/dashboard/products');
  revalidatePath(`/${ownedStore.slug}`);

  return { success: true };
}
