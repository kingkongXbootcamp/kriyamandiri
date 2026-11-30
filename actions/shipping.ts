'use server';

import { revalidatePath } from 'next/cache';
import { createClient as createSupabasePublicClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import {
  createBiteshipOrder,
  geocodeAddressToCoordinates,
  getBiteshipOrderById,
  getBiteshipRates,
  getBiteshipTracking,
  INSTANT_COURIERS,
  isInstantCourierCompany,
  isValidBiteshipAreaId,
  isValidCoordinates,
  REGULAR_COURIERS,
  searchBiteshipArea,
} from '@/lib/biteship';
import {
  BiteshipArea,
  BiteshipTrackingHistoryItem,
  Coordinates,
  CreateBiteshipOrderPayload,
  GetShippingRatesOptions,
  GetShippingRatesResult,
  OrderStatus,
  RequestPickupResult,
  SearchAreaResult,
  ShipmentStatus,
  TrackShipmentResult,
  UpdateOrderStatusResult,
} from '@/types/shipping';

const DEFAULT_ALL_COURIERS = `${REGULAR_COURIERS},${INSTANT_COURIERS}`;

const PROVINCE_ABBREVIATIONS: Record<string, string> = {
  dki: 'DKI Jakarta',
  'dki jakarta': 'DKI Jakarta',
  jabar: 'Jawa Barat',
  jateng: 'Jawa Tengah',
  jatim: 'Jawa Timur',
  diy: 'DI Yogyakarta',
  jogja: 'DI Yogyakarta',
  sumut: 'Sumatera Utara',
  sumbar: 'Sumatera Barat',
  sumsel: 'Sumatera Selatan',
  kaltim: 'Kalimantan Timur',
  kalsel: 'Kalimantan Selatan',
  kalbar: 'Kalimantan Barat',
  sulsel: 'Sulawesi Selatan',
  sulut: 'Sulawesi Utara',
  ntb: 'Nusa Tenggara Barat',
  ntt: 'Nusa Tenggara Timur',
};

const KNOWN_SUBAREA_EXPANSIONS: Record<string, string[]> = {
  cibubur: ['Cibubur, Ciracas, Jakarta Timur, DKI Jakarta', 'Cibubur, Jakarta Timur', '13720', 'Cibubur'],
};

const ALLOWED_ORDER_STATUSES = new Set<OrderStatus>(['pending', 'confirmed', 'ready_to_ship', 'shipped', 'delivered', 'cancelled']);

const ALLOWED_SHIPMENT_STATUSES = new Set<ShipmentStatus>(['quote_selected', 'confirmed', 'allocated', 'picking_up', 'picked', 'dropping_off', 'delivered', 'cancelled', 'returned', 'disposed']);

function normalizeShipmentStatus(rawStatus?: string): ShipmentStatus {
  const clean = String(rawStatus || '')
    .toLowerCase()
    .trim() as ShipmentStatus;
  if (ALLOWED_SHIPMENT_STATUSES.has(clean)) {
    return clean;
  }
  return 'confirmed';
}

function normalizeLocationText(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';

  return cleaned
    .split(',')
    .map((part) => {
      const trimmed = part.trim();
      const lower = trimmed.toLowerCase();
      return PROVINCE_ABBREVIATIONS[lower] || trimmed;
    })
    .filter(Boolean)
    .join(', ');
}

function buildCandidateQueries(primaryQuery: string, fallbackQueries: string[] = []): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (q: string) => {
    const normalized = normalizeLocationText(q);
    if (normalized.length >= 3 && !seen.has(normalized.toLowerCase())) {
      seen.add(normalized.toLowerCase());
      candidates.push(normalized);
    }
  };

  const normalizedPrimary = normalizeLocationText(primaryQuery);
  const lowerPrimary = normalizedPrimary.toLowerCase();

  if (KNOWN_SUBAREA_EXPANSIONS[lowerPrimary]) {
    for (const expanded of KNOWN_SUBAREA_EXPANSIONS[lowerPrimary]) {
      pushUnique(expanded);
    }
  }

  pushUnique(normalizedPrimary);

  for (const fb of fallbackQueries) {
    const lowerFb = normalizeLocationText(fb).toLowerCase();
    if (KNOWN_SUBAREA_EXPANSIONS[lowerFb]) {
      for (const expanded of KNOWN_SUBAREA_EXPANSIONS[lowerFb]) {
        pushUnique(expanded);
      }
    }
    pushUnique(fb);
  }

  return candidates;
}

function selectBestMatchingArea(areas: BiteshipArea[], hints?: { district?: string; city?: string; province?: string }): BiteshipArea | null {
  const validAreas = areas.filter((area) => isValidBiteshipAreaId(area.id));
  if (validAreas.length === 0) {
    return null;
  }

  if (!hints?.district && !hints?.city && !hints?.province) {
    return validAreas[0];
  }

  const districtHint = normalizeLocationText(hints.district || '').toLowerCase();
  const cityHint = normalizeLocationText(hints.city || '').toLowerCase();
  const provinceHint = normalizeLocationText(hints.province || '').toLowerCase();

  let bestArea = validAreas[0];
  let bestScore = -1;

  for (const area of validAreas) {
    let score = 0;
    const areaDistrict = (area.administrative_division_level_3_name || '').toLowerCase();
    const areaCity = (area.administrative_division_level_2_name || '').toLowerCase();
    const areaProvince = (area.administrative_division_level_1_name || '').toLowerCase();
    const areaFullName = (area.name || '').toLowerCase();

    if (districtHint && (areaDistrict.includes(districtHint) || areaFullName.includes(districtHint))) {
      score += 12;
    }

    if (cityHint && (areaCity.includes(cityHint) || areaFullName.includes(cityHint))) {
      score += 10;
    }

    if (provinceHint && (areaProvince.includes(provinceHint) || areaFullName.includes(provinceHint))) {
      score += 5;
    }

    if (score > bestScore) {
      bestScore = score;
      bestArea = area;
    }
  }

  return bestArea;
}

async function lookupStoredOriginCoordinates(originInput: string, resolvedOriginAreaId: string): Promise<Coordinates | null> {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
    if (!supabaseUrl || !supabaseAnonKey) return null;

    const supabase = createSupabasePublicClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data } = await supabase
      .from('stores')
      .select('origin_latitude, origin_longitude')
      .or(`origin_area_id.eq.${resolvedOriginAreaId},city.ilike.${originInput.replace(/[,%()]/g, '')}`)
      .not('origin_latitude', 'is', null)
      .not('origin_longitude', 'is', null)
      .limit(1)
      .maybeSingle();

    if (data?.origin_latitude && data?.origin_longitude) {
      const coords = {
        latitude: Number(data.origin_latitude),
        longitude: Number(data.origin_longitude),
      };
      if (isValidCoordinates(coords)) {
        return coords;
      }
    }
    return null;
  } catch {
    return null;
  }
}

async function resolveLocationCoordinates(params: {
  explicitCoordinates?: Coordinates | null;
  addressText?: string;
  matchedArea?: BiteshipArea;
  postalCode?: string;
  fallbackText: string;
}): Promise<Coordinates | null> {
  if (isValidCoordinates(params.explicitCoordinates)) {
    return params.explicitCoordinates;
  }

  const queriesToTry: string[] = [];
  const seen = new Set<string>();

  const addQuery = (q?: string | number | null) => {
    const str = String(q || '').trim();
    if (str.length >= 3 && !seen.has(str.toLowerCase())) {
      seen.add(str.toLowerCase());
      queriesToTry.push(str);
    }
  };

  if (params.addressText) {
    addQuery(params.addressText);
  }
  const lowerFallback = params.fallbackText.toLowerCase().trim();
  if (KNOWN_SUBAREA_EXPANSIONS[lowerFallback]) {
    addQuery(KNOWN_SUBAREA_EXPANSIONS[lowerFallback][0]);
  }

  if (params.matchedArea) {
    const district = params.matchedArea.administrative_division_level_3_name;
    const city = params.matchedArea.administrative_division_level_2_name;
    const province = params.matchedArea.administrative_division_level_1_name;
    const postalCode = params.matchedArea.postal_code;

    if (district && city) {
      addQuery(`${district}, ${city}${province ? `, ${province}` : ''}`);
      addQuery(`${district}, ${city}`);
    }
    if (postalCode) {
      addQuery(String(postalCode));
    }
    if (city) {
      addQuery(city);
    }
  }

  if (params.postalCode && /^\d{5}$/.test(params.postalCode)) {
    addQuery(params.postalCode);
  }

  addQuery(normalizeLocationText(params.fallbackText));

  for (const query of queriesToTry) {
    const coords = await geocodeAddressToCoordinates(query);
    if (isValidCoordinates(coords)) {
      return coords;
    }
  }

  return null;
}

export async function searchArea(query: string, fallbackQueries: string[] = [], locationHints?: { district?: string; city?: string; province?: string }): Promise<SearchAreaResult> {
  const cleanQuery = String(query || '').trim();

  if (cleanQuery.length < 3) {
    return {
      success: false,
      areaId: null,
      areas: [],
      error: 'Masukkan minimal 3 karakter nama kecamatan, kota, atau kode pos.',
    };
  }

  if (isValidBiteshipAreaId(cleanQuery)) {
    return {
      success: true,
      areaId: cleanQuery,
      areas: [],
    };
  }

  const candidateQueries = buildCandidateQueries(cleanQuery, fallbackQueries);
  let lastApiError: string | null = null;

  for (const candidate of candidateQueries) {
    try {
      const areas = await searchBiteshipArea(candidate);
      const bestMatch = selectBestMatchingArea(areas, locationHints);

      if (bestMatch && isValidBiteshipAreaId(bestMatch.id)) {
        return {
          success: true,
          areaId: bestMatch.id,
          matchedArea: bestMatch,
          areas,
        };
      }
    } catch (err: unknown) {
      lastApiError = err instanceof Error ? err.message : 'Terjadi kesalahan saat menghubungi API pencarian area Biteship.';
    }
  }

  if (lastApiError) {
    return {
      success: false,
      areaId: null,
      areas: [],
      error: `Gagal mencari area "${cleanQuery}" di API Biteship: ${lastApiError}`,
    };
  }

  return {
    success: false,
    areaId: null,
    areas: [],
    error: `Area "${cleanQuery}" tidak ditemukan di sistem pengiriman.`,
  };
}

/**
 * Mengambil daftar tarif ongkir reguler & instan dari Biteship.
 * Mendukung parameter destinationPostalCode untuk mencari destination_area_id via searchBiteshipArea
 * serta menyertakan destination_postal_code dan origin_postal_code di payload Biteship.
 */
export async function getShippingRates(
  originAreaId: string,
  destinationAreaId: string,
  weightGrams: number = 250,
  courierCompany?: string,
  options?: GetShippingRatesOptions,
  destinationPostalCode?: string,
): Promise<GetShippingRatesResult> {
  const cleanOriginInput = String(originAreaId || '').trim();
  const cleanDestinationInput = String(destinationAreaId || '').trim();
  const cleanDestinationPostalCode = String(destinationPostalCode || options?.destinationPostalCode || '')
    .replace(/\D/g, '')
    .slice(0, 5);
  const cleanOriginPostalCode = String(options?.originPostalCode || '')
    .replace(/\D/g, '')
    .slice(0, 5);

  if (!cleanOriginInput && cleanOriginPostalCode.length !== 5) {
    return {
      success: false,
      rates: [],
      errorStage: 'origin',
      error: 'Alamat atau kode pos asal toko belum diatur oleh penjual.',
    };
  }

  if (!cleanDestinationInput && cleanDestinationPostalCode.length !== 5) {
    return {
      success: false,
      rates: [],
      errorStage: 'destination',
      error: 'Kecamatan, kota, dan kode pos tujuan pengiriman wajib diisi.',
    };
  }

  const safeWeightGrams = Math.max(1, Math.round(Number(weightGrams) || 250));

  // 1. Resolve Origin area_id (prioritaskan origin_area_id tersimpan atau origin_postal_code toko)
  const originPrimaryQuery = cleanOriginPostalCode.length === 5 ? cleanOriginPostalCode : cleanOriginInput;

  const originFallbacks = [...(cleanOriginPostalCode.length === 5 && cleanOriginInput ? [cleanOriginInput] : []), ...(options?.originFallbackQueries || [])];

  const originRes = isValidBiteshipAreaId(cleanOriginInput)
    ? {
        success: true,
        areaId: cleanOriginInput,
        matchedArea: undefined,
        areas: [] as BiteshipArea[],
      }
    : await searchArea(originPrimaryQuery, originFallbacks);

  if (!originRes.success || !originRes.areaId || !isValidBiteshipAreaId(originRes.areaId)) {
    return {
      success: false,
      rates: [],
      errorStage: 'origin',
      error: originRes.error || `Alamat asal toko ("${originPrimaryQuery}") tidak ditemukan di sistem pengiriman.`,
    };
  }

  // 2. Resolve Destination area_id menggunakan searchBiteshipArea dengan input kode pos
  let resolvedDestinationId: string | null = null;
  let destinationMatchedArea: BiteshipArea | undefined;

  if (isValidBiteshipAreaId(cleanDestinationInput)) {
    resolvedDestinationId = cleanDestinationInput;
  } else {
    // Jika kode pos tujuan 5 digit tersedia, gunakan searchBiteshipArea(kodePos) terlebih dahulu
    if (cleanDestinationPostalCode.length === 5) {
      try {
        const postalAreas = await searchBiteshipArea(cleanDestinationPostalCode);
        const bestPostalMatch = selectBestMatchingArea(postalAreas, options?.destinationHints);
        if (bestPostalMatch && isValidBiteshipAreaId(bestPostalMatch.id)) {
          resolvedDestinationId = bestPostalMatch.id;
          destinationMatchedArea = bestPostalMatch;
        }
      } catch (err) {
        console.warn('[BITESHIP_POSTAL_SEARCH_WARN] Gagal cari area via kode pos, mencoba fallback nama wilayah:', err);
      }
    }

    // Fallback ke pencarian berdasarkan nama kecamatan/kota jika kode pos belum menghasilkan area_id
    if (!resolvedDestinationId && cleanDestinationInput) {
      const destinationRes = await searchArea(cleanDestinationInput, options?.destinationFallbackQueries || [], options?.destinationHints);

      if (!destinationRes.success || !destinationRes.areaId || !isValidBiteshipAreaId(destinationRes.areaId)) {
        return {
          success: false,
          rates: [],
          errorStage: 'destination',
          error: destinationRes.error || `Alamat tujuan (${cleanDestinationPostalCode || cleanDestinationInput}) tidak ditemukan di sistem pengiriman.`,
        };
      }

      resolvedDestinationId = destinationRes.areaId;
      destinationMatchedArea = destinationRes.matchedArea;
    }
  }

  if (!resolvedDestinationId || !isValidBiteshipAreaId(resolvedDestinationId)) {
    return {
      success: false,
      rates: [],
      errorStage: 'destination',
      error: `Kode pos tujuan "${cleanDestinationPostalCode}" tidak ditemukan di sistem pengiriman.`,
    };
  }

  const resolvedOriginId = originRes.areaId;
  const effectiveOriginPostalCode = cleanOriginPostalCode || (originRes.matchedArea?.postal_code ? String(originRes.matchedArea.postal_code) : undefined);
  const effectiveDestinationPostalCode = cleanDestinationPostalCode || (destinationMatchedArea?.postal_code ? String(destinationMatchedArea.postal_code) : undefined);

  // 3. Cek koordinat toko tersimpan di database jika belum dikirim dari client
  const storedOriginCoords = isValidCoordinates(options?.originCoordinates)
    ? options!.originCoordinates!
    : await lookupStoredOriginCoordinates(cleanOriginInput || cleanOriginPostalCode, resolvedOriginId);

  // 4. Resolve origin & destination coordinates (untuk kurir instan GoSend/GrabExpress)
  const [resolvedOriginCoords, resolvedDestinationCoords]: [Coordinates | null, Coordinates | null] = await Promise.all([
    resolveLocationCoordinates({
      explicitCoordinates: storedOriginCoords,
      addressText: options?.originAddressText,
      matchedArea: originRes.matchedArea,
      postalCode: effectiveOriginPostalCode,
      fallbackText: cleanOriginInput || cleanOriginPostalCode,
    }),
    resolveLocationCoordinates({
      explicitCoordinates: options?.destinationCoordinates,
      addressText: options?.destinationAddressText,
      matchedArea: destinationMatchedArea,
      postalCode: effectiveDestinationPostalCode,
      fallbackText: cleanDestinationInput || cleanDestinationPostalCode,
    }),
  ]);

  const couriersToQuery = courierCompany && courierCompany.trim().length > 0 ? courierCompany.toLowerCase().trim() : DEFAULT_ALL_COURIERS;

  // 5. Hitung Tarif Ongkir via API Biteship (sertakan area_id, postal_code, & koordinat)
  try {
    const rates = await getBiteshipRates(
      resolvedOriginId,
      resolvedDestinationId,
      safeWeightGrams,
      couriersToQuery,
      resolvedOriginCoords,
      resolvedDestinationCoords,
      effectiveOriginPostalCode,
      effectiveDestinationPostalCode,
    );

    if (rates.length === 0) {
      return {
        success: true,
        rates: [],
        resolvedOriginAreaId: resolvedOriginId,
        resolvedDestinationAreaId: resolvedDestinationId,
        resolvedDestinationPostalCode: effectiveDestinationPostalCode,
        resolvedOriginCoordinates: resolvedOriginCoords,
        resolvedDestinationCoordinates: resolvedDestinationCoords,
        errorStage: 'rates',
        error: 'Tidak ada layanan kurir yang tersedia untuk rute pengiriman ini.',
      };
    }

    return {
      success: true,
      rates,
      resolvedOriginAreaId: resolvedOriginId,
      resolvedDestinationAreaId: resolvedDestinationId,
      resolvedDestinationPostalCode: effectiveDestinationPostalCode,
      resolvedOriginCoordinates: resolvedOriginCoords,
      resolvedDestinationCoordinates: resolvedDestinationCoords,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan saat menghitung tarif ongkir dari API Biteship.';

    return {
      success: false,
      rates: [],
      resolvedOriginAreaId: resolvedOriginId,
      resolvedDestinationAreaId: resolvedDestinationId,
      resolvedDestinationPostalCode: effectiveDestinationPostalCode,
      errorStage: 'rates',
      error: `Gagal menghitung ongkos kirim: ${message}`,
    };
  }
}

// ============================================================================
// SERVER ACTIONS MANAJEMEN PESANAN & PENGIRIMAN PENJUAL
// ============================================================================

export async function requestPickup(orderId: string): Promise<RequestPickupResult> {
  const cleanOrderId = String(orderId || '').trim();
  if (!cleanOrderId) {
    return { success: false, error: 'ID pesanan tidak valid.' };
  }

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

  const { data: store, error: storeError } = await supabase
    .from('stores')
    .select('id, name, whatsapp_number, city, origin_area_id, origin_postal_code, origin_address, origin_latitude, origin_longitude')
    .eq('user_id', user.id)
    .maybeSingle();

  if (storeError || !store) {
    return {
      success: false,
      error: 'Profil toko Anda tidak ditemukan.',
    };
  }

  const { data: order, error: orderError } = await supabase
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
      destination_area_id,
      destination_postal_code,
      subtotal_amount,
      status,
      notes,
      shipments (*),
      order_items (*)
    `,
    )
    .eq('id', cleanOrderId)
    .eq('store_id', store.id)
    .maybeSingle();

  if (orderError || !order) {
    return {
      success: false,
      error: 'Pesanan tidak ditemukan atau bukan milik toko Anda.',
    };
  }

  if (order.status === 'cancelled') {
    return {
      success: false,
      error: 'Pesanan yang sudah dibatalkan tidak dapat dipanggilkan kurir.',
    };
  }

  const rawShipment = Array.isArray(order.shipments) ? order.shipments[0] : order.shipments;

  if (!rawShipment) {
    return {
      success: false,
      error: 'Data kurir pengiriman untuk pesanan ini tidak ditemukan.',
    };
  }

  if (rawShipment.biteship_order_id) {
    return {
      success: false,
      error: `Kurir sudah pernah dipanggil untuk pesanan ini (ID Biteship: ${rawShipment.biteship_order_id}).`,
    };
  }

  const rawItems = Array.isArray(order.order_items) ? order.order_items : [];
  if (rawItems.length === 0) {
    return {
      success: false,
      error: 'Rincian produk pada pesanan kosong.',
    };
  }

  try {
    let resolvedOriginAreaId = store.origin_area_id && isValidBiteshipAreaId(store.origin_area_id) ? store.origin_area_id : null;
    let resolvedOriginPostalCode = Number(store.origin_postal_code) || undefined;
    let originMatchedArea: BiteshipArea | undefined;

    if (!resolvedOriginAreaId) {
      const originSearch = await searchArea(store.origin_postal_code || store.city, [store.city]);
      if (originSearch.success && originSearch.areaId) {
        resolvedOriginAreaId = originSearch.areaId;
        originMatchedArea = originSearch.matchedArea;
        if (!resolvedOriginPostalCode && originSearch.matchedArea?.postal_code) {
          resolvedOriginPostalCode = Number(originSearch.matchedArea.postal_code);
        }
      }
    }

    let resolvedDestinationAreaId = order.destination_area_id && isValidBiteshipAreaId(order.destination_area_id) ? order.destination_area_id : null;
    let resolvedDestinationPostalCode = Number(order.destination_postal_code) || undefined;
    let destMatchedArea: BiteshipArea | undefined;

    if (!resolvedDestinationAreaId) {
      const destQuery = order.destination_postal_code || [order.shipping_district, order.shipping_city, order.shipping_province].filter(Boolean).join(', ');
      const destSearch = await searchArea(destQuery, [`${order.shipping_district}, ${order.shipping_city}`, order.shipping_district], {
        district: order.shipping_district,
        city: order.shipping_city,
        province: order.shipping_province || undefined,
      });
      if (destSearch.success && destSearch.areaId) {
        resolvedDestinationAreaId = destSearch.areaId;
        destMatchedArea = destSearch.matchedArea;
        if (!resolvedDestinationPostalCode && destSearch.matchedArea?.postal_code) {
          resolvedDestinationPostalCode = Number(destSearch.matchedArea.postal_code);
        }
      }
    }

    const originAddressFull = [store.origin_address, store.city, resolvedOriginPostalCode ? String(resolvedOriginPostalCode) : ''].filter(Boolean).join(', ');
    const destinationAddressFull = [
      order.shipping_address,
      `Kec. ${order.shipping_district}`,
      order.shipping_city,
      order.shipping_province,
      resolvedDestinationPostalCode ? String(resolvedDestinationPostalCode) : '',
    ]
      .filter(Boolean)
      .join(', ');

    const isInstant = isInstantCourierCompany(rawShipment.courier_company);
    let originCoordinate: Coordinates | undefined;
    let destinationCoordinate: Coordinates | undefined;

    const storedOriginCoords: Coordinates | null =
      store.origin_latitude && store.origin_longitude
        ? {
            latitude: Number(store.origin_latitude),
            longitude: Number(store.origin_longitude),
          }
        : null;

    if (isInstant) {
      const [origCoords, destCoords] = await Promise.all([
        resolveLocationCoordinates({
          explicitCoordinates: storedOriginCoords,
          addressText: originAddressFull,
          matchedArea: originMatchedArea,
          postalCode: resolvedOriginPostalCode ? String(resolvedOriginPostalCode) : undefined,
          fallbackText: store.city,
        }),
        resolveLocationCoordinates({
          addressText: `${order.shipping_district}, ${order.shipping_city}`,
          matchedArea: destMatchedArea,
          postalCode: resolvedDestinationPostalCode ? String(resolvedDestinationPostalCode) : undefined,
          fallbackText: `${order.shipping_district}, ${order.shipping_city}`,
        }),
      ]);

      if (origCoords) originCoordinate = origCoords;
      if (destCoords) destinationCoordinate = destCoords;
    }

    const biteshipPayload: CreateBiteshipOrderPayload = {
      shipper_contact_name: store.name,
      shipper_contact_phone: store.whatsapp_number,
      shipper_contact_email: user.email || undefined,
      shipper_organization: store.name,
      origin_contact_name: store.name,
      origin_contact_phone: store.whatsapp_number,
      origin_address: originAddressFull || store.city,
      ...(resolvedOriginPostalCode ? { origin_postal_code: resolvedOriginPostalCode } : {}),
      ...(resolvedOriginAreaId ? { origin_area_id: resolvedOriginAreaId } : {}),
      ...(originCoordinate ? { origin_coordinate: originCoordinate } : {}),
      destination_contact_name: order.buyer_name,
      destination_contact_phone: order.buyer_whatsapp,
      destination_address: destinationAddressFull,
      ...(resolvedDestinationPostalCode ? { destination_postal_code: resolvedDestinationPostalCode } : {}),
      ...(resolvedDestinationAreaId ? { destination_area_id: resolvedDestinationAreaId } : {}),
      ...(destinationCoordinate ? { destination_coordinate: destinationCoordinate } : {}),
      courier_company: rawShipment.courier_company,
      courier_type: rawShipment.courier_type,
      delivery_type: 'now',
      order_note: order.notes || `Pesanan ${order.order_code}`,
      reference_id: order.order_code,
      items: rawItems.map((item) => ({
        name: item.product_name,
        description: 'Produk UMKM KRIYAMANDIRI',
        category: 'food_and_drink',
        value: Math.max(1000, Math.round(Number(item.unit_price) || 10000)),
        quantity: Math.max(1, Math.round(Number(item.quantity) || 1)),
        height: 10,
        length: 15,
        width: 15,
        weight: Math.max(50, Math.round(Number(item.weight_grams) || 250)),
      })),
    };

    const biteshipOrder = await createBiteshipOrder(biteshipPayload);

    const newShipmentStatus = normalizeShipmentStatus(biteshipOrder.status);
    const waybillId = biteshipOrder.courier?.waybill_id || null;
    const trackingId = biteshipOrder.courier?.tracking_id || null;
    const labelUrl = biteshipOrder.courier?.link || null;
    const initialHistory: BiteshipTrackingHistoryItem[] = Array.isArray(biteshipOrder.courier?.history)
      ? biteshipOrder.courier.history
      : [
          {
            status: newShipmentStatus,
            note: 'Order pengiriman dibuat & kurir sedang dipanggil.',
            updated_at: new Date().toISOString(),
          },
        ];

    const { error: updateShipmentError } = await supabase
      .from('shipments')
      .update({
        biteship_order_id: biteshipOrder.id || null,
        biteship_tracking_id: trackingId,
        waybill_id: waybillId,
        label_url: labelUrl,
        shipment_status: newShipmentStatus,
        tracking_history: initialHistory,
        raw_response: biteshipOrder,
      })
      .eq('id', rawShipment.id)
      .eq('store_id', store.id);

    if (updateShipmentError) {
      return {
        success: false,
        error: `Kurir berhasil dipanggil di Biteship, tetapi gagal memperbarui database (${updateShipmentError.message}).`,
      };
    }

    await supabase.from('orders').update({ status: 'confirmed' }).eq('id', order.id).eq('store_id', store.id);

    revalidatePath('/dashboard');
    revalidatePath('/dashboard/orders');

    return {
      success: true,
      biteshipOrderId: biteshipOrder.id,
      trackingId: trackingId || undefined,
      waybillId,
      labelUrl,
      shipmentStatus: newShipmentStatus,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan saat memanggil kurir via API Biteship.';

    return {
      success: false,
      error: message,
    };
  }
}

export async function trackShipment(orderId: string): Promise<TrackShipmentResult> {
  const cleanOrderId = String(orderId || '').trim();
  if (!cleanOrderId) {
    return {
      success: false,
      history: [],
      error: 'ID pesanan tidak valid.',
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      success: false,
      history: [],
      error: 'Sesi login berakhir. Silakan login kembali.',
    };
  }

  const { data: store } = await supabase.from('stores').select('id').eq('user_id', user.id).maybeSingle();

  if (!store) {
    return {
      success: false,
      history: [],
      error: 'Profil toko tidak ditemukan.',
    };
  }

  const { data: shipment, error: shipmentError } = await supabase
    .from('shipments')
    .select('id, order_id, store_id, biteship_order_id, biteship_tracking_id, waybill_id, shipment_status, tracking_history')
    .eq('order_id', cleanOrderId)
    .eq('store_id', store.id)
    .maybeSingle();

  if (shipmentError || !shipment) {
    return {
      success: false,
      history: [],
      error: 'Data pengiriman untuk pesanan ini tidak ditemukan.',
    };
  }

  if (!shipment.biteship_order_id && !shipment.biteship_tracking_id) {
    return {
      success: false,
      history: [],
      error: 'Kurir belum dipanggil untuk pesanan ini. Klik "Panggil Kurir" terlebih dahulu.',
    };
  }

  try {
    let latestWaybillId = shipment.waybill_id;
    let latestStatus: ShipmentStatus = shipment.shipment_status;
    let latestHistory: BiteshipTrackingHistoryItem[] = Array.isArray(shipment.tracking_history) ? (shipment.tracking_history as BiteshipTrackingHistoryItem[]) : [];

    if (shipment.biteship_order_id) {
      const orderDetail = await getBiteshipOrderById(shipment.biteship_order_id);
      if (orderDetail.courier?.waybill_id) {
        latestWaybillId = orderDetail.courier.waybill_id;
      }
      if (orderDetail.status) {
        latestStatus = normalizeShipmentStatus(orderDetail.status);
      }
      if (Array.isArray(orderDetail.courier?.history) && orderDetail.courier.history.length > 0) {
        latestHistory = orderDetail.courier.history;
      }
    }

    if (shipment.biteship_tracking_id) {
      try {
        const trackingDetail = await getBiteshipTracking(shipment.biteship_tracking_id);
        if (trackingDetail.waybill_id) {
          latestWaybillId = trackingDetail.waybill_id;
        }
        if (trackingDetail.status) {
          latestStatus = normalizeShipmentStatus(trackingDetail.status);
        }
        if (Array.isArray(trackingDetail.history) && trackingDetail.history.length > 0) {
          latestHistory = trackingDetail.history;
        }
      } catch (trackErr) {
        console.warn('[BITESHIP_TRACKING_FALLBACK_WARN]', trackErr);
      }
    }

    await supabase
      .from('shipments')
      .update({
        waybill_id: latestWaybillId,
        shipment_status: latestStatus,
        tracking_history: latestHistory,
        ...(latestStatus === 'delivered' ? { delivered_at: new Date().toISOString() } : {}),
      })
      .eq('id', shipment.id)
      .eq('store_id', store.id);

    if (latestStatus === 'delivered') {
      await supabase.from('orders').update({ status: 'delivered' }).eq('id', cleanOrderId).eq('store_id', store.id);
    } else if (latestStatus === 'picked' || latestStatus === 'dropping_off') {
      await supabase.from('orders').update({ status: 'shipped' }).eq('id', cleanOrderId).eq('store_id', store.id);
    }

    revalidatePath('/dashboard/orders');

    return {
      success: true,
      waybillId: latestWaybillId,
      shipmentStatus: latestStatus,
      history: latestHistory,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Gagal mengambil data pelacakan dari Biteship.';

    return {
      success: false,
      history: [],
      error: message,
    };
  }
}

export async function updateOrderStatus(orderId: string, newStatus: OrderStatus): Promise<UpdateOrderStatusResult> {
  const cleanOrderId = String(orderId || '').trim();
  if (!cleanOrderId || !ALLOWED_ORDER_STATUSES.has(newStatus)) {
    return {
      success: false,
      error: 'Parameter pesanan atau status tujuan tidak valid.',
    };
  }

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

  const { data: store } = await supabase.from('stores').select('id').eq('user_id', user.id).maybeSingle();

  if (!store) {
    return {
      success: false,
      error: 'Profil toko tidak ditemukan.',
    };
  }

  const { error } = await supabase.from('orders').update({ status: newStatus }).eq('id', cleanOrderId).eq('store_id', store.id);

  if (error) {
    return {
      success: false,
      error: `Gagal memperbarui status pesanan (${error.message}).`,
    };
  }

  revalidatePath('/dashboard');
  revalidatePath('/dashboard/orders');

  return {
    success: true,
    status: newStatus,
  };
}
