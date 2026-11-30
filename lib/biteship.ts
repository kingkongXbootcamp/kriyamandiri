import {
  BiteshipArea,
  BiteshipAreaResponse,
  BiteshipCourierResponse,
  BiteshipOrderResponse,
  BiteshipPricingItem,
  BiteshipTrackingResponse,
  Coordinates,
  CreateBiteshipOrderPayload,
  FetchBiteshipRatesParams,
  ShippingRate,
} from '@/types/shipping';

const BITESHIP_BASE_URL = 'https://api.biteship.com/v1';

export const REGULAR_COURIERS = 'jne,jnt,sicepat,anteraja,idexpress,ninja,pos';

// Kode kurir instan (GoSend = gojek, GrabExpress = grab, Lalamove, Borzo, Maxim)
export const INSTANT_COURIERS = 'gojek,grab,lalamove,borzo,maxim';

const CORE_INSTANT_COURIERS = 'gojek,grab';

export const DEFAULT_COURIERS = `${REGULAR_COURIERS},${INSTANT_COURIERS}`;

const INSTANT_COMPANY_SET = new Set(['gojek', 'grab', 'lalamove', 'borzo', 'maxim', 'rara', 'deliveree', 'dash_electric']);

const INSTANT_SERVICE_SET = new Set(['instant', 'instant_car', 'instant_bike', 'same_day', 'sds', 'q9_same_day', 'motorcycle']);

export function isInstantCourierCompany(company: string): boolean {
  return INSTANT_COMPANY_SET.has(
    String(company || '')
      .toLowerCase()
      .trim(),
  );
}

export function isValidBiteshipAreaId(value: string): boolean {
  const clean = String(value || '').trim();
  return /^ID[A-Z0-9]{6,}$/i.test(clean);
}

export function isValidCoordinates(coords?: Coordinates | null): coords is Coordinates {
  if (!coords) return false;
  const lat = Number(coords.latitude);
  const lng = Number(coords.longitude);
  return Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 && lng !== 0 && lat >= -12 && lat <= 7 && lng >= 94 && lng <= 142;
}

function parseValidPostalCodeNumber(raw?: string | number | null): number | undefined {
  const digits = String(raw ?? '')
    .replace(/\D/g, '')
    .trim();
  if (/^\d{5}$/.test(digits)) {
    return Number(digits);
  }
  return undefined;
}

function getBiteshipApiKey(): string {
  const apiKey = process.env.BITESHIP_API_KEY!;
  if (!apiKey || apiKey.trim().length === 0) {
    throw new Error('BITESHIP_API_KEY belum diatur pada environment variable (.env.local / Vercel).');
  }
  return apiKey.trim();
}

function classifyShippingType(item: BiteshipPricingItem): 'instant' | 'regular' {
  const company = (item.company || '').toLowerCase().trim();
  const serviceCode = (item.courier_service_code || item.type || '').toLowerCase().trim();
  const serviceName = (item.courier_service_name || '').toLowerCase();

  if (INSTANT_COMPANY_SET.has(company) || INSTANT_SERVICE_SET.has(serviceCode) || serviceName.includes('instant') || serviceName.includes('same day') || serviceName.includes('sameday')) {
    return 'instant';
  }

  return 'regular';
}

function formatEstimatedDelivery(item: BiteshipPricingItem): string {
  if (item.duration && item.duration.trim().length > 0) {
    return item.duration.trim();
  }

  if (item.shipment_duration_range && item.shipment_duration_unit) {
    return `${item.shipment_duration_range} ${item.shipment_duration_unit}`.trim();
  }

  return classifyShippingType(item) === 'instant' ? '1 - 3 jam (Hari yang sama)' : 'Estimasi menyesuaikan kurir';
}

function mapPricingToShippingRate(item: BiteshipPricingItem): ShippingRate {
  const shippingType = classifyShippingType(item);

  return {
    courier: (item.company || '').toLowerCase().trim(),
    courier_name: item.courier_name || (item.company || '').toUpperCase(),
    service: (item.courier_service_code || item.type || '').toLowerCase().trim(),
    service_name: item.courier_service_name || (item.courier_service_code || '').toUpperCase(),
    description: item.description || '',
    price: Math.max(0, Math.round(Number(item.price) || 0)),
    estimated_delivery: formatEstimatedDelivery(item),
    currency: item.currency || 'IDR',
    shipping_type: shippingType,
  };
}

function sanitizeAddressForGeocoding(rawAddress: string): string {
  return String(rawAddress || '')
    .replace(/\.\s*\d{5}\b/g, '')
    .replace(/\bKota\s+Adm\.?\s+/gi, '')
    .replace(/\bKab\.?\s+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function geocodeAddressToCoordinates(addressQuery: string): Promise<Coordinates | null> {
  const cleanQuery = sanitizeAddressForGeocoding(addressQuery);
  if (cleanQuery.length < 3) {
    return null;
  }

  try {
    const queryWithCountry = cleanQuery.toLowerCase().includes('indonesia') ? cleanQuery : `${cleanQuery}, Indonesia`;

    const url = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=id&limit=1&q=${encodeURIComponent(queryWithCountry)}`;

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': 'KriyamandiriUMKM/1.0 (https://kriyamandiri.vercel.app)',
        Accept: 'application/json',
      },
      cache: 'force-cache',
      signal: AbortSignal.timeout(7000),
    });

    if (!response.ok) {
      return null;
    }

    const results = (await response.json()) as Array<{
      lat?: string;
      lon?: string;
    }>;

    if (!Array.isArray(results) || results.length === 0) {
      return null;
    }

    const lat = Number(results[0].lat);
    const lng = Number(results[0].lon);

    if (isValidCoordinates({ latitude: lat, longitude: lng })) {
      return { latitude: lat, longitude: lng };
    }

    return null;
  } catch (err) {
    console.warn('[GEOCODE_FALLBACK_WARN] Gagal melakukan geocoding alamat:', {
      query: cleanQuery,
      err,
    });
    return null;
  }
}

async function queryBiteshipAreasEndpoint(cleanQuery: string, searchType: 'single' | 'double', apiKey: string): Promise<BiteshipArea[]> {
  const url = `${BITESHIP_BASE_URL}/maps/areas?countries=ID&input=${encodeURIComponent(cleanQuery)}&type=${searchType}`;

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: apiKey,
      'Content-Type': 'application/json',
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(12000),
  });

  let data: BiteshipAreaResponse | null = null;
  try {
    data = (await response.json()) as BiteshipAreaResponse;
  } catch {
    throw new Error(`Respons pencarian area Biteship tidak valid (HTTP ${response.status}).`);
  }

  if (!response.ok || !data?.success) {
    const errorMessage = data?.error || data?.message || `Gagal mencari area pengiriman di Biteship (HTTP ${response.status}).`;
    throw new Error(errorMessage);
  }

  return Array.isArray(data.areas) ? data.areas : [];
}

export async function searchBiteshipArea(query: string): Promise<BiteshipArea[]> {
  const cleanQuery = String(query || '').trim();
  if (cleanQuery.length < 3) {
    return [];
  }

  const apiKey = getBiteshipApiKey();

  const singleResults = await queryBiteshipAreasEndpoint(cleanQuery, 'single', apiKey);
  if (singleResults.length > 0) {
    return singleResults;
  }

  const doubleResults = await queryBiteshipAreasEndpoint(cleanQuery, 'double', apiKey);
  return doubleResults;
}

export async function searchBiteshipAreaId(locationQuery: string): Promise<string | null> {
  const cleanQuery = String(locationQuery || '').trim();
  if (!cleanQuery) {
    return null;
  }

  if (isValidBiteshipAreaId(cleanQuery)) {
    return cleanQuery;
  }

  const areas = await searchBiteshipArea(cleanQuery);
  const validArea = areas.find((a) => isValidBiteshipAreaId(a.id));
  return validArea ? validArea.id : null;
}

async function sendRatesRequest(payload: Record<string, unknown>, apiKey: string): Promise<ShippingRate[]> {
  console.log('[BITESHIP_RATES_REQUEST]', {
    origin_area_id: payload.origin_area_id,
    origin_postal_code: payload.origin_postal_code ?? null,
    destination_area_id: payload.destination_area_id,
    destination_postal_code: payload.destination_postal_code ?? null,
    couriers: payload.couriers,
    origin_latitude: payload.origin_latitude ?? null,
    origin_longitude: payload.origin_longitude ?? null,
    destination_latitude: payload.destination_latitude ?? null,
    destination_longitude: payload.destination_longitude ?? null,
  });

  const response = await fetch(`${BITESHIP_BASE_URL}/rates/couriers`, {
    method: 'POST',
    headers: {
      Authorization: apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  });

  let data: BiteshipCourierResponse | null = null;
  try {
    data = (await response.json()) as BiteshipCourierResponse;
  } catch {
    throw new Error(`Respons tarif kurir Biteship tidak valid (HTTP ${response.status}).`);
  }

  if (!response.ok || !data?.success) {
    const errorMessage = data?.error || data?.message || `Gagal mengambil tarif ongkir Biteship (HTTP ${response.status}).`;
    throw new Error(errorMessage);
  }

  if (!Array.isArray(data.pricing) || data.pricing.length === 0) {
    return [];
  }

  return data.pricing
    .filter((item) => Number.isFinite(Number(item.price)) && Number(item.price) >= 0)
    .map(mapPricingToShippingRate)
    .sort((a, b) => a.price - b.price);
}

/**
 * Mengambil daftar tarif ongkir reguler & instan dari Biteship dengan menyertakan
 * area_id, postal_code (origin & destination), dan koordinat latitude/longitude.
 */
export async function getBiteshipRates(
  originAreaId: string,
  destinationAreaId: string,
  weightGrams: number = 250,
  courier?: string,
  originCoordinates?: Coordinates | null,
  destinationCoordinates?: Coordinates | null,
  originPostalCode?: string | number | null,
  destinationPostalCode?: string | number | null,
): Promise<ShippingRate[]> {
  const cleanOriginId = String(originAreaId || '').trim();
  const cleanDestinationId = String(destinationAreaId || '').trim();

  if (!isValidBiteshipAreaId(cleanOriginId)) {
    throw new Error(`originAreaId tidak valid ("${cleanOriginId}"). Wajib menggunakan area_id Biteship.`);
  }

  if (!isValidBiteshipAreaId(cleanDestinationId)) {
    throw new Error(`destinationAreaId tidak valid ("${cleanDestinationId}"). Wajib menggunakan area_id Biteship.`);
  }

  const safeWeightGrams = Math.max(1, Math.round(Number(weightGrams) || 250));
  const hasBothCoordinates = isValidCoordinates(originCoordinates) && isValidCoordinates(destinationCoordinates);

  const parsedOriginPostal = parseValidPostalCodeNumber(originPostalCode);
  const parsedDestinationPostal = parseValidPostalCodeNumber(destinationPostalCode);

  const apiKey = getBiteshipApiKey();

  const baseItems = [
    {
      name: 'Paket Pesanan Makanan UMKM',
      description: 'Pesanan KRIYAMANDIRI',
      category: 'food_and_drink',
      value: 25000,
      length: 20,
      width: 20,
      height: 12,
      weight: safeWeightGrams,
      quantity: 1,
    },
  ];

  const postalCodeFields: Record<string, number> = {
    ...(parsedOriginPostal ? { origin_postal_code: parsedOriginPostal } : {}),
    ...(parsedDestinationPostal ? { destination_postal_code: parsedDestinationPostal } : {}),
  };

  const coordinateFields: Record<string, number> =
    hasBothCoordinates && originCoordinates && destinationCoordinates
      ? {
          origin_latitude: Number(originCoordinates.latitude),
          origin_longitude: Number(originCoordinates.longitude),
          destination_latitude: Number(destinationCoordinates.latitude),
          destination_longitude: Number(destinationCoordinates.longitude),
        }
      : {};

  if (courier && courier.trim().length > 0) {
    const requestedList = courier
      .toLowerCase()
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean);

    const instantList = requestedList.filter((c) => isInstantCourierCompany(c));
    const regularList = requestedList.filter((c) => !isInstantCourierCompany(c));

    if (instantList.length === 0 || regularList.length === 0) {
      return sendRatesRequest(
        {
          origin_area_id: cleanOriginId,
          destination_area_id: cleanDestinationId,
          couriers: requestedList.join(','),
          ...postalCodeFields,
          ...coordinateFields,
          items: baseItems,
        },
        apiKey,
      );
    }

    return fetchCombinedRegularAndInstantRates({
      cleanOriginId,
      cleanDestinationId,
      regularCouriers: regularList.join(','),
      instantCouriers: instantList.join(','),
      hasBothCoordinates,
      postalCodeFields,
      coordinateFields,
      baseItems,
      apiKey,
    });
  }

  return fetchCombinedRegularAndInstantRates({
    cleanOriginId,
    cleanDestinationId,
    regularCouriers: REGULAR_COURIERS,
    instantCouriers: INSTANT_COURIERS,
    hasBothCoordinates,
    postalCodeFields,
    coordinateFields,
    baseItems,
    apiKey,
  });
}

async function fetchCombinedRegularAndInstantRates(params: {
  cleanOriginId: string;
  cleanDestinationId: string;
  regularCouriers: string;
  instantCouriers: string;
  hasBothCoordinates: boolean;
  postalCodeFields: Record<string, number>;
  coordinateFields: Record<string, number>;
  baseItems: Array<Record<string, unknown>>;
  apiKey: string;
}): Promise<ShippingRate[]> {
  const { cleanOriginId, cleanDestinationId, regularCouriers, instantCouriers, hasBothCoordinates, postalCodeFields, coordinateFields, baseItems, apiKey } = params;

  const regularPromise = sendRatesRequest(
    {
      origin_area_id: cleanOriginId,
      destination_area_id: cleanDestinationId,
      couriers: regularCouriers,
      ...postalCodeFields,
      ...coordinateFields,
      items: baseItems,
    },
    apiKey,
  );

  const instantPromise = hasBothCoordinates
    ? sendRatesRequest(
        {
          origin_area_id: cleanOriginId,
          destination_area_id: cleanDestinationId,
          couriers: instantCouriers,
          ...postalCodeFields,
          ...coordinateFields,
          items: baseItems,
        },
        apiKey,
      ).catch(async (instantErr) => {
        console.warn('[BITESHIP_INSTANT_RETRY_WARN] Mencoba ulang khusus gojek,grab:', instantErr instanceof Error ? instantErr.message : instantErr);
        if (instantCouriers !== CORE_INSTANT_COURIERS) {
          return sendRatesRequest(
            {
              origin_area_id: cleanOriginId,
              destination_area_id: cleanDestinationId,
              couriers: CORE_INSTANT_COURIERS,
              ...postalCodeFields,
              ...coordinateFields,
              items: baseItems,
            },
            apiKey,
          );
        }
        throw instantErr;
      })
    : Promise.resolve<ShippingRate[]>([]);

  const [regularSettled, instantSettled] = await Promise.allSettled([regularPromise, instantPromise]);

  const regularRates = regularSettled.status === 'fulfilled' ? regularSettled.value : [];
  const instantRates = instantSettled.status === 'fulfilled' ? instantSettled.value : [];

  if (regularSettled.status === 'rejected' && (instantSettled.status === 'rejected' || !hasBothCoordinates)) {
    throw regularSettled.reason;
  }

  const merged = [...instantRates, ...regularRates];
  const uniqueMap = new Map<string, ShippingRate>();
  for (const rate of merged) {
    const key = `${rate.courier}-${rate.service}`;
    if (!uniqueMap.has(key)) {
      uniqueMap.set(key, rate);
    }
  }

  return Array.from(uniqueMap.values()).sort((a, b) => a.price - b.price);
}

export async function fetchBiteshipShippingRates(params: FetchBiteshipRatesParams): Promise<ShippingRate[]> {
  return getBiteshipRates(
    params.originAreaId,
    params.destinationAreaId,
    params.weightGrams,
    params.courierCompany,
    params.originCoordinates,
    params.destinationCoordinates,
    params.originPostalCode,
    params.destinationPostalCode,
  );
}

export async function createBiteshipOrder(payload: CreateBiteshipOrderPayload): Promise<BiteshipOrderResponse> {
  const apiKey = getBiteshipApiKey();

  const response = await fetch(`${BITESHIP_BASE_URL}/orders`, {
    method: 'POST',
    headers: {
      Authorization: apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  });

  let data: BiteshipOrderResponse | null = null;
  try {
    data = (await response.json()) as BiteshipOrderResponse;
  } catch {
    throw new Error(`Respons pembuatan order Biteship tidak valid (HTTP ${response.status}).`);
  }

  if (!response.ok || !data?.success) {
    const errorMessage = data?.error || data?.message || `Gagal memanggil kurir di Biteship (HTTP ${response.status}).`;
    throw new Error(errorMessage);
  }

  return data;
}

export async function getBiteshipOrderById(biteshipOrderId: string): Promise<BiteshipOrderResponse> {
  const cleanId = String(biteshipOrderId || '').trim();
  if (!cleanId) {
    throw new Error('biteshipOrderId tidak boleh kosong.');
  }

  const apiKey = getBiteshipApiKey();
  const response = await fetch(`${BITESHIP_BASE_URL}/orders/${encodeURIComponent(cleanId)}`, {
    method: 'GET',
    headers: {
      Authorization: apiKey,
      'Content-Type': 'application/json',
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  });

  let data: BiteshipOrderResponse | null = null;
  try {
    data = (await response.json()) as BiteshipOrderResponse;
  } catch {
    throw new Error(`Respons detail order Biteship tidak valid (HTTP ${response.status}).`);
  }

  if (!response.ok || !data?.success) {
    const errorMessage = data?.error || data?.message || `Gagal memuat status order Biteship (HTTP ${response.status}).`;
    throw new Error(errorMessage);
  }

  return data;
}

export async function getBiteshipTracking(trackingId: string): Promise<BiteshipTrackingResponse> {
  const cleanTrackingId = String(trackingId || '').trim();
  if (!cleanTrackingId) {
    throw new Error('trackingId tidak boleh kosong.');
  }

  const apiKey = getBiteshipApiKey();
  const response = await fetch(`${BITESHIP_BASE_URL}/trackings/${encodeURIComponent(cleanTrackingId)}`, {
    method: 'GET',
    headers: {
      Authorization: apiKey,
      'Content-Type': 'application/json',
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  });

  let data: BiteshipTrackingResponse | null = null;
  try {
    data = (await response.json()) as BiteshipTrackingResponse;
  } catch {
    throw new Error(`Respons pelacakan resi Biteship tidak valid (HTTP ${response.status}).`);
  }

  if (!response.ok || !data?.success) {
    const errorMessage = data?.error || data?.message || `Gagal melacak pengiriman Biteship (HTTP ${response.status}).`;
    throw new Error(errorMessage);
  }

  return data;
}
