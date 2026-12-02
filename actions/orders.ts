'use server';

import { randomUUID } from 'crypto';
import { revalidatePath } from 'next/cache';
import { createClient } from '@supabase/supabase-js';
import { sanitizeAndValidateWhatsApp } from '@/lib/validators';
import { isValidIndonesianPostalCode, validateBuyerShippingForm } from '@/lib/checkout-validators';
import { reduceStock } from '@/actions/stock';
import { ServerCartItemInput } from '@/types/cart';
import { BuyerShippingFormData } from '@/types/checkout';
import { ShippingRate } from '@/types/shipping';

// Komisi monetisasi pengiriman platform KRIYAMANDIRI (Rp 1.000 flat per pesanan)
const PLATFORM_FEE_FLAT = 1000;

export interface CreateOrderInput {
  storeSlug: string;
  buyer: BuyerShippingFormData;
  items: ServerCartItemInput[];
  selectedRate: ShippingRate;
  destinationAreaId?: string;
  destinationPostalCode?: string;
  notes?: string;
}

export interface CreateOrderResult {
  success: boolean;
  orderId?: string;
  orderCode?: string;
  whatsappUrl?: string;
  subtotalAmount?: number;
  shippingCost?: number;
  platformFee?: number;
  totalAmount?: number;
  error?: string;
}

interface VerifiedOrderItemSnapshot {
  product_id: string;
  product_name: string;
  unit_price: number;
  weight_grams: number;
  quantity: number;
  subtotal: number;
}

function createPublicServerSupabase() {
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

function formatRupiahText(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
}

function generateOrderCode(): string {
  const now = new Date();
  const wibOffsetMs = 7 * 60 * 60 * 1000;
  const wibDate = new Date(now.getTime() + wibOffsetMs);

  const year = wibDate.getUTCFullYear();
  const month = String(wibDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(wibDate.getUTCDate()).padStart(2, '0');
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);

  return `KM-${year}${month}${day}-${randomSuffix}`;
}

function buildWhatsAppOrderMessage(params: {
  storeName: string;
  orderCode: string;
  buyer: BuyerShippingFormData;
  destinationPostalCode: string;
  items: VerifiedOrderItemSnapshot[];
  subtotalAmount: number;
  selectedRate: ShippingRate;
  shippingCost: number;
  platformFee: number;
  totalAmount: number;
  notes?: string;
  bankName?: string | null;
  bankAccountNumber?: string | null;
  bankAccountName?: string | null;
  qrisUrl?: string | null;
}): string {
  const {
    storeName,
    orderCode,
    buyer,
    destinationPostalCode,
    items,
    subtotalAmount,
    selectedRate,
    shippingCost,
    platformFee,
    totalAmount,
    notes,
    bankName,
    bankAccountNumber,
    bankAccountName,
    qrisUrl,
  } = params;

  const itemLines = items.map((item, index) => `${index + 1}. ${item.product_name} (${item.quantity}x @ ${formatRupiahText(item.unit_price)}) = ${formatRupiahText(item.subtotal)}`);

  const fullDestination = [buyer.fullAddress, `Kec. ${buyer.district}`, buyer.city, buyer.province, destinationPostalCode].filter(Boolean).join(', ');

  const lines: string[] = [
    `Halo *${storeName}*, saya ingin memesan melalui katalog *KRIYAMANDIRI*:`,
    '',
    `*Kode Pesanan:* ${orderCode}`,
    '',
    '*Daftar Pesanan:*',
    ...itemLines,
    '',
    `*Subtotal Barang:* ${formatRupiahText(subtotalAmount)}`,
    `*Kurir:* ${selectedRate.courier_name} - ${selectedRate.service_name} (${selectedRate.estimated_delivery})`,
    `*Ongkos Kirim:* ${formatRupiahText(shippingCost)}`,
    ...(platformFee > 0 ? [`*Biaya Layanan Platform:* ${formatRupiahText(platformFee)}`] : []),
    `*Total Pembayaran:* ${formatRupiahText(totalAmount)}`,
    '',
    '*Data Penerima:*',
    `Nama: ${buyer.fullName}`,
    `No. WhatsApp: ${buyer.whatsappNumber}`,
    `Alamat: ${fullDestination}`,
  ];

  if (notes && notes.trim().length > 0) {
    lines.push(`Catatan: ${notes.trim()}`);
  }

  // Sisipkan informasi rekening bank & QRIS penjual jika sudah diisi di Profil Toko
  const cleanBankName = String(bankName || '').trim();
  const cleanAccountNumber = String(bankAccountNumber || '').trim();
  const cleanAccountName = String(bankAccountName || '').trim();
  const cleanQrisUrl = String(qrisUrl || '').trim();

  if (cleanBankName || cleanAccountNumber || cleanAccountName || cleanQrisUrl) {
    lines.push('', '*Informasi Pembayaran Penjual:*');
    if (cleanBankName) lines.push(`Bank: ${cleanBankName}`);
    if (cleanAccountNumber) lines.push(`No. Rekening: ${cleanAccountNumber}`);
    if (cleanAccountName) lines.push(`Atas Nama: ${cleanAccountName}`);
    if (cleanQrisUrl) lines.push(`QRIS Toko: ${cleanQrisUrl}`);
  }

  lines.push('', 'Mohon konfirmasi ketersediaan & detail pembayarannya. Terima kasih!');

  return lines.join('\n');
}

export async function createOrder(input: CreateOrderInput): Promise<CreateOrderResult> {
  const rawPostalCode = input.destinationPostalCode || input.buyer?.postalCode || '';
  const cleanDestinationPostalCode = String(rawPostalCode).replace(/\D/g, '').trim();

  if (!isValidIndonesianPostalCode(cleanDestinationPostalCode)) {
    return {
      success: false,
      error: 'Kode pos pengiriman wajib diisi (5 digit angka).',
    };
  }

  // 1. Validasi data formulir pembeli termasuk kode pos
  const buyerValidation = validateBuyerShippingForm({
    ...input.buyer,
    postalCode: cleanDestinationPostalCode,
  });

  if (!buyerValidation.isValid) {
    const firstFieldError = Object.values(buyerValidation.errors).find(Boolean);
    return {
      success: false,
      error: firstFieldError || 'Data pengiriman belum lengkap. Mohon periksa kembali formulir Anda.',
    };
  }

  // 2. Validasi keranjang & kurir terpilih
  if (!Array.isArray(input.items) || input.items.length === 0) {
    return {
      success: false,
      error: 'Keranjang belanja kosong. Silakan pilih produk terlebih dahulu.',
    };
  }

  if (!input.selectedRate || !input.selectedRate.courier || !input.selectedRate.service || !Number.isFinite(Number(input.selectedRate.price)) || Number(input.selectedRate.price) < 0) {
    return {
      success: false,
      error: 'Silakan pilih layanan kurir pengiriman terlebih dahulu.',
    };
  }

  const supabase = createPublicServerSupabase();
  if (!supabase) {
    return {
      success: false,
      error: 'Konfigurasi server database tidak tersedia.',
    };
  }

  // 3. Ambil data toko, nomor WhatsApp resmi, serta info pembayaran (bank & QRIS)
  const cleanSlug = decodeURIComponent(input.storeSlug || '')
    .toLowerCase()
    .trim();

  const { data: store, error: storeError } = await supabase
    .from('stores')
    .select('id, name, slug, whatsapp_number, city, bank_name, bank_account_number, bank_account_name, qris_url')
    .eq('slug', cleanSlug)
    .maybeSingle();

  if (storeError || !store) {
    console.error('[CREATE_ORDER_STORE_ERROR]', {
      slug: cleanSlug,
      error: storeError,
    });
    return {
      success: false,
      error: 'Toko tujuan tidak ditemukan.',
    };
  }

  const storeWa = sanitizeAndValidateWhatsApp(store.whatsapp_number || '');
  if (!storeWa.isValid) {
    return {
      success: false,
      error: 'Nomor WhatsApp penjual belum diatur dengan valid.',
    };
  }

  // 4. Gabungkan kuantitas & verifikasi harga + berat + stok produk langsung dari database
  const quantityMap = new Map<string, number>();
  for (const item of input.items) {
    const qty = Math.floor(Number(item.quantity));
    if (!item.productId || !Number.isFinite(qty) || qty < 1 || qty > 999) {
      return {
        success: false,
        error: 'Jumlah produk dalam keranjang tidak valid.',
      };
    }
    quantityMap.set(item.productId, (quantityMap.get(item.productId) || 0) + qty);
  }

  const productIds = Array.from(quantityMap.keys());
  const { data: dbProducts, error: productsError } = await supabase
    .from('products')
    .select('id, name, price, weight_grams, stock_quantity, is_active, is_available')
    .eq('store_id', store.id)
    .in('id', productIds);

  if (productsError || !dbProducts) {
    console.error('[CREATE_ORDER_PRODUCTS_ERROR]', {
      storeId: store.id,
      error: productsError,
    });
    return {
      success: false,
      error: 'Gagal memverifikasi daftar produk dari database.',
    };
  }

  const dbProductMap = new Map(dbProducts.map((p) => [p.id, p]));
  const itemSnapshots: VerifiedOrderItemSnapshot[] = [];
  let subtotalAmount = 0;
  let totalWeightGrams = 0;

  for (const [productId, quantity] of quantityMap.entries()) {
    const dbProduct = dbProductMap.get(productId);

    if (!dbProduct || !dbProduct.is_active) {
      return {
        success: false,
        error: 'Salah satu produk sudah tidak tersedia di katalog toko ini.',
      };
    }

    if (!dbProduct.is_available) {
      return {
        success: false,
        error: `Maaf, stok produk "${dbProduct.name}" baru saja habis.`,
      };
    }

    const currentStock = Number(dbProduct.stock_quantity) || 0;
    if (currentStock > 0 && currentStock < quantity) {
      return {
        success: false,
        error: `Maaf, stok "${dbProduct.name}" tersisa ${currentStock} unit.`,
      };
    }

    const unitPrice = Math.max(0, Math.round(Number(dbProduct.price) || 0));
    const unitWeight = Number(dbProduct.weight_grams) > 0 ? Math.round(Number(dbProduct.weight_grams)) : 250;
    const itemSubtotal = unitPrice * quantity;

    subtotalAmount += itemSubtotal;
    totalWeightGrams += unitWeight * quantity;

    itemSnapshots.push({
      product_id: dbProduct.id,
      product_name: dbProduct.name,
      unit_price: unitPrice,
      weight_grams: unitWeight,
      quantity,
      subtotal: itemSubtotal,
    });
  }

  // 5. Hitung ongkos kirim, komisi flat Rp 1.000 per pesanan, dan total akhir
  const shippingCost = Math.max(0, Math.round(Number(input.selectedRate.price) || 0));
  const platformFee = PLATFORM_FEE_FLAT;
  const totalAmount = subtotalAmount + shippingCost + platformFee;
  const safeTotalWeight = Math.max(250, totalWeightGrams);
  const cleanNotes = String(input.notes || '')
    .trim()
    .slice(0, 300);

  // 6. Insert ke tabel public.orders
  const orderId = randomUUID();
  let orderCode = generateOrderCode();
  let orderInserted = false;

  for (let attempt = 0; attempt < 3; attempt++) {
    const { error: insertOrderError } = await supabase.from('orders').insert({
      id: orderId,
      order_code: orderCode,
      store_id: store.id,
      buyer_name: buyerValidation.sanitizedData.fullName,
      buyer_whatsapp: buyerValidation.sanitizedData.whatsappNumber,
      shipping_address: buyerValidation.sanitizedData.fullAddress,
      shipping_district: buyerValidation.sanitizedData.district,
      shipping_city: buyerValidation.sanitizedData.city,
      shipping_province: buyerValidation.sanitizedData.province || null,
      destination_area_id: input.destinationAreaId || null,
      destination_postal_code: cleanDestinationPostalCode,
      subtotal_amount: subtotalAmount,
      shipping_cost: shippingCost,
      platform_fee: platformFee,
      total_amount: totalAmount,
      status: 'pending',
      notes: cleanNotes || null,
    });

    if (!insertOrderError) {
      orderInserted = true;
      break;
    }

    if (insertOrderError.code === '23505') {
      orderCode = generateOrderCode();
      continue;
    }

    console.error('[CREATE_ORDER_INSERT_ERROR]', {
      orderId,
      orderCode,
      code: insertOrderError.code,
      message: insertOrderError.message,
      details: insertOrderError.details,
    });

    return {
      success: false,
      error: `Gagal menyimpan pesanan ke database (${insertOrderError.message}).`,
    };
  }

  if (!orderInserted) {
    return {
      success: false,
      error: 'Gagal membuat kode pesanan unik. Silakan coba lagi.',
    };
  }

  // 7. Insert snapshot item ke tabel public.order_items
  const orderItemRows = itemSnapshots.map((snapshot) => ({
    order_id: orderId,
    product_id: snapshot.product_id,
    product_name: snapshot.product_name,
    unit_price: snapshot.unit_price,
    weight_grams: snapshot.weight_grams,
    quantity: snapshot.quantity,
    subtotal: snapshot.subtotal,
  }));

  const { error: insertItemsError } = await supabase.from('order_items').insert(orderItemRows);

  if (insertItemsError) {
    console.error('[CREATE_ORDER_ITEMS_ERROR]', {
      orderId,
      code: insertItemsError.code,
      message: insertItemsError.message,
      details: insertItemsError.details,
    });

    return {
      success: false,
      error: `Gagal menyimpan rincian produk pesanan (${insertItemsError.message}).`,
    };
  }

  // 8. Insert data kurir terpilih ke tabel public.shipments dengan platform_commission
  const { error: insertShipmentError } = await supabase.from('shipments').insert({
    order_id: orderId,
    store_id: store.id,
    provider: 'biteship',
    courier_company: input.selectedRate.courier,
    courier_type: input.selectedRate.service,
    courier_name: `${input.selectedRate.courier_name} - ${input.selectedRate.service_name}`,
    estimated_delivery: input.selectedRate.estimated_delivery || null,
    total_weight_grams: safeTotalWeight,
    shipping_cost: shippingCost,
    platform_commission: platformFee,
    shipment_status: 'quote_selected',
  });

  if (insertShipmentError) {
    console.error('[CREATE_ORDER_SHIPMENT_ERROR]', {
      orderId,
      code: insertShipmentError.code,
      message: insertShipmentError.message,
      details: insertShipmentError.details,
    });

    return {
      success: false,
      error: `Gagal menyimpan data kurir pengiriman (${insertShipmentError.message}).`,
    };
  }

  // 9. Catat audit pendapatan komisi ke tabel public.platform_revenue
  const { error: insertRevenueError } = await supabase.from('platform_revenue').insert({
    order_id: orderId,
    amount: platformFee,
  });

  if (insertRevenueError) {
    console.warn('[CREATE_ORDER_REVENUE_AUDIT_WARN]', {
      orderId,
      code: insertRevenueError.code,
      message: insertRevenueError.message,
    });
  }

  // 10. Sinkronisasi stok produk & catat pergerakan stok keluar (stock_movements)
  for (const snapshot of itemSnapshots) {
    const stockResult = await reduceStock(snapshot.product_id, snapshot.quantity, orderId);
    if (!stockResult.success) {
      console.warn('[CREATE_ORDER_STOCK_SYNC_WARN]', {
        orderId,
        productId: snapshot.product_id,
        quantity: snapshot.quantity,
        error: stockResult.error,
      });
    }
  }

  // 11. Susun pesan & URL WhatsApp resmi penjual beserta rekening & QRIS
  const whatsappMessage = buildWhatsAppOrderMessage({
    storeName: store.name,
    orderCode,
    buyer: buyerValidation.sanitizedData,
    destinationPostalCode: cleanDestinationPostalCode,
    items: itemSnapshots,
    subtotalAmount,
    selectedRate: input.selectedRate,
    shippingCost,
    platformFee,
    totalAmount,
    notes: cleanNotes,
    bankName: store.bank_name,
    bankAccountNumber: store.bank_account_number,
    bankAccountName: store.bank_account_name,
    qrisUrl: store.qris_url,
  });

  const whatsappUrl = `https://wa.me/${storeWa.formatted}?text=${encodeURIComponent(whatsappMessage)}`;

  revalidatePath('/');
  revalidatePath(`/${store.slug}`);
  revalidatePath('/dashboard');
  revalidatePath('/dashboard/orders');
  revalidatePath('/dashboard/products');
  revalidatePath('/admin/revenue');

  return {
    success: true,
    orderId,
    orderCode,
    whatsappUrl,
    subtotalAmount,
    shippingCost,
    platformFee,
    totalAmount,
  };
}
