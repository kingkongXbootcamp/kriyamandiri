'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { PublicProduct, PublicStore } from '@/lib/public-catalog';
import { CartItem } from '@/types/cart';
import { BuyerFieldErrors, BuyerShippingFormData, VerifiedCheckoutDraft } from '@/types/checkout';
import { ShippingErrorStage, ShippingRate } from '@/types/shipping';
import { calculateCartSummary, formatRupiah, loadSingleStoreSessionCart, saveSingleStoreSessionCart, syncCartWithCatalog } from '@/lib/cart-utils';
import { clearSavedBuyerProfile, loadSavedBuyerProfile, saveBuyerProfileWithConsent, saveVerifiedCheckoutDraft, validateBuyerShippingForm } from '@/lib/checkout-validators';
import { getShippingRates } from '@/actions/shipping';
import { createOrder } from '@/actions/orders';
import ShippingSelector from '@/components/ShippingSelector';

interface CheckoutClientProps {
  store: PublicStore;
  products: PublicProduct[];
}

interface CompletedOrderState {
  orderId: string;
  orderCode: string;
  whatsappUrl: string;
  totalAmount: number;
}

export default function CheckoutClient({ store, products }: CheckoutClientProps) {
  const [hydrated, setHydrated] = useState(false);
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [stockNotice, setStockNotice] = useState<string | null>(null);

  // State formulir data pengiriman & kode pos pembeli
  const [formData, setFormData] = useState<BuyerShippingFormData>({
    fullName: '',
    whatsappNumber: '',
    fullAddress: '',
    district: '',
    city: '',
    province: '',
    postalCode: '',
  });
  const [buyerPostalCode, setBuyerPostalCode] = useState('');
  const [orderNotes, setOrderNotes] = useState('');

  // Persetujuan penyimpanan lokal browser (opt-in eksplisit)
  const [rememberBuyerData, setRememberBuyerData] = useState(false);
  const [hasStoredProfile, setHasStoredProfile] = useState(false);

  // State ongkos kirim & kurir Biteship
  const [shippingRates, setShippingRates] = useState<ShippingRate[]>([]);
  const [selectedRate, setSelectedRate] = useState<ShippingRate | null>(null);
  const [resolvedDestinationAreaId, setResolvedDestinationAreaId] = useState<string | undefined>(undefined);
  const [loadingRates, setLoadingRates] = useState(false);
  const [ratesError, setRatesError] = useState<string | null>(null);
  const [ratesErrorStage, setRatesErrorStage] = useState<ShippingErrorStage | null>(null);
  const [lastCheckedRouteKey, setLastCheckedRouteKey] = useState<string>('');

  // State validasi, submit, & pesanan tersimpan
  const [fieldErrors, setFieldErrors] = useState<BuyerFieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [completedOrder, setCompletedOrder] = useState<CompletedOrderState | null>(null);

  // 1. Muat isi keranjang sesi & data pembeli tersimpan (jika pernah disetujui)
  useEffect(() => {
    const { items: sessionItems } = loadSingleStoreSessionCart(store);
    const { validItems, removedUnavailableNames } = syncCartWithCatalog(sessionItems, products);

    setCartItems(validItems);
    saveSingleStoreSessionCart(store, validItems);

    if (removedUnavailableNames.length > 0) {
      setStockNotice(`Produk berikut dihapus otomatis karena stok baru saja habis: ${removedUnavailableNames.join(', ')}.`);
    }

    const savedProfile = loadSavedBuyerProfile();
    if (savedProfile) {
      setFormData({
        fullName: savedProfile.fullName,
        whatsappNumber: savedProfile.whatsappNumber,
        fullAddress: savedProfile.fullAddress,
        district: savedProfile.district,
        city: savedProfile.city,
        province: savedProfile.province,
        postalCode: savedProfile.postalCode || '',
      });
      setBuyerPostalCode(savedProfile.postalCode || '');
      setRememberBuyerData(true);
      setHasStoredProfile(true);
    }

    setHydrated(true);
  }, [store, products]);

  const cartSummary = useMemo(() => calculateCartSummary(cartItems), [cartItems]);

  // Hitung total berat paket (gram) dari seluruh item keranjang (minimal 250 gr)
  const totalWeightGrams = useMemo(() => {
    const total = cartItems.reduce((sum, item) => {
      const unitWeight = typeof item.weight_grams === 'number' && item.weight_grams > 0 ? item.weight_grams : 250;
      return sum + unitWeight * item.quantity;
    }, 0);
    return Math.max(250, total);
  }, [cartItems]);

  // Kalkulasi ongkir & total akhir (subtotal + shipping_cost)
  const shippingCost = selectedRate ? selectedRate.price : 0;
  const finalTotalAmount = cartSummary.subtotalAmount + shippingCost;

  // Fungsi ambil tarif ongkir real-time dari Server Action getShippingRates
  const fetchRatesForAddress = useCallback(
    async (district: string, city: string, province: string, postalCode: string) => {
      const cleanDistrict = district.trim();
      const cleanCity = city.trim();
      const cleanProvince = province.trim();
      const cleanPostalCode = postalCode.replace(/\D/g, '').slice(0, 5);

      if (cleanDistrict.length < 3 || cleanCity.length < 3 || cleanPostalCode.length !== 5) {
        return;
      }

      const originPrimary = (store.origin_area_id || store.origin_postal_code || store.city || '').trim();

      const originFallbacks = [store.origin_postal_code || '', store.origin_address ? `${store.city}, ${store.origin_address}` : '', store.city || ''].filter(Boolean);

      const destinationPrimary = [cleanDistrict, cleanCity, cleanProvince, cleanPostalCode].filter(Boolean).join(', ');

      const destinationFallbacks = [`${cleanDistrict}, ${cleanCity}`, cleanDistrict].filter(Boolean);

      setLoadingRates(true);
      setRatesError(null);
      setRatesErrorStage(null);

      try {
        const result = await getShippingRates(
          originPrimary,
          destinationPrimary,
          totalWeightGrams,
          undefined,
          {
            originPostalCode: store.origin_postal_code || undefined,
            originFallbackQueries: originFallbacks,
            destinationFallbackQueries: destinationFallbacks,
            destinationHints: {
              district: cleanDistrict,
              city: cleanCity,
              province: cleanProvince,
            },
          },
          cleanPostalCode,
        );

        if (!result.success) {
          setShippingRates([]);
          setSelectedRate(null);
          setRatesErrorStage(result.errorStage || null);
          setRatesError(result.error || 'Gagal mengecek tarif pengiriman untuk alamat ini.');
          return;
        }

        setShippingRates(result.rates);
        setResolvedDestinationAreaId(result.resolvedDestinationAreaId);
        setRatesErrorStage(result.rates.length === 0 ? result.errorStage || 'rates' : null);
        setRatesError(result.rates.length === 0 ? result.error || null : null);

        setSelectedRate((prevSelected) => {
          if (result.rates.length === 0) return null;
          if (prevSelected) {
            const stillExists = result.rates.find((r) => r.courier === prevSelected.courier && r.service === prevSelected.service);
            if (stillExists) return stillExists;
          }
          return result.rates[0];
        });
      } catch {
        setShippingRates([]);
        setSelectedRate(null);
        setRatesErrorStage('rates');
        setRatesError('Terjadi gangguan koneksi saat mengambil tarif pengiriman.');
      } finally {
        setLoadingRates(false);
      }
    },
    [store.origin_area_id, store.origin_postal_code, store.origin_address, store.city, totalWeightGrams],
  );

  // Otomatis cek ongkir saat checkout dimuat atau saat kecamatan/kota/kode pos diubah
  useEffect(() => {
    if (!hydrated || cartItems.length === 0) return;

    const cleanDistrict = formData.district.trim();
    const cleanCity = formData.city.trim();
    const cleanProvince = formData.province.trim();
    const cleanPostalCode = buyerPostalCode.replace(/\D/g, '').slice(0, 5);

    if (cleanDistrict.length < 3 || cleanCity.length < 3 || cleanPostalCode.length !== 5) {
      setShippingRates([]);
      setSelectedRate(null);
      setRatesError(null);
      setRatesErrorStage(null);
      setLastCheckedRouteKey('');
      return;
    }

    const routeKey = `${cleanDistrict.toLowerCase()}|${cleanCity.toLowerCase()}|${cleanProvince.toLowerCase()}|${cleanPostalCode}|${totalWeightGrams}`;
    if (routeKey === lastCheckedRouteKey) return;

    const debounceTimer = window.setTimeout(() => {
      setLastCheckedRouteKey(routeKey);
      fetchRatesForAddress(cleanDistrict, cleanCity, cleanProvince, cleanPostalCode);
    }, 600);

    return () => window.clearTimeout(debounceTimer);
  }, [hydrated, cartItems.length, formData.district, formData.city, formData.province, buyerPostalCode, totalWeightGrams, lastCheckedRouteKey, fetchRatesForAddress]);

  const handleFieldChange = (field: keyof BuyerShippingFormData, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
    }
    if (submitError) {
      setSubmitError(null);
    }
  };

  const handlePostalCodeChange = (rawValue: string) => {
    const digitsOnly = rawValue.replace(/\D/g, '').slice(0, 5);
    setBuyerPostalCode(digitsOnly);
    setFormData((prev) => ({ ...prev, postalCode: digitsOnly }));
    if (fieldErrors.postalCode) {
      setFieldErrors((prev) => ({ ...prev, postalCode: undefined }));
    }
    if (submitError) {
      setSubmitError(null);
    }
  };

  const handleToggleConsent = (checked: boolean) => {
    setRememberBuyerData(checked);
    if (!checked && hasStoredProfile) {
      clearSavedBuyerProfile();
      setHasStoredProfile(false);
    }
  };

  const handleForgetSavedData = () => {
    clearSavedBuyerProfile();
    setRememberBuyerData(false);
    setHasStoredProfile(false);
    setFormData({
      fullName: '',
      whatsappNumber: '',
      fullAddress: '',
      district: '',
      city: '',
      province: '',
      postalCode: '',
    });
    setBuyerPostalCode('');
    setShippingRates([]);
    setSelectedRate(null);
    setRatesError(null);
    setRatesErrorStage(null);
    setLastCheckedRouteKey('');
    setFieldErrors({});
  };

  // Simpan pesanan ke database (orders, order_items, shipments) lalu buka WhatsApp
  const handleSendToWhatsApp = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const validation = validateBuyerShippingForm({
      ...formData,
      postalCode: buyerPostalCode,
    });

    if (!validation.isValid) {
      setFieldErrors(validation.errors);
      setSubmitError('Mohon lengkapi dan perbaiki data pengiriman yang ditandai merah.');
      return;
    }

    if (cartSummary.items.length === 0) {
      setSubmitError('Keranjang belanja Anda kosong. Silakan pilih produk terlebih dahulu.');
      return;
    }

    if (!selectedRate) {
      setSubmitError('Silakan pilih layanan kurir pengiriman terlebih dahulu sebelum mengirim pesanan.');
      return;
    }

    setSubmitting(true);

    try {
      const result = await createOrder({
        storeSlug: store.slug,
        buyer: validation.sanitizedData,
        items: cartSummary.items.map((item) => ({
          productId: item.productId,
          variant_id: item.variant_id || null,
          variant_name: item.variant_name || null,
          quantity: item.quantity,
        })),
        selectedRate,
        destinationAreaId: resolvedDestinationAreaId,
        destinationPostalCode: buyerPostalCode,
        notes: orderNotes,
      });

      if (!result.success || !result.orderCode || !result.whatsappUrl) {
        setSubmitError(result.error || 'Gagal menyimpan pesanan. Silakan coba lagi.');
        setSubmitting(false);
        return;
      }

      saveBuyerProfileWithConsent(validation.sanitizedData, rememberBuyerData);
      setHasStoredProfile(rememberBuyerData);

      const draft: VerifiedCheckoutDraft = {
        storeId: store.id,
        storeName: store.name,
        storeSlug: store.slug,
        buyer: validation.sanitizedData,
        items: cartSummary.items.map((item) => {
          const unitWeight = typeof item.weight_grams === 'number' && item.weight_grams > 0 ? item.weight_grams : 250;
          const lineSubtotal = item.subtotal ?? item.price * item.quantity;

          return {
            productId: item.productId,
            variant_id: item.variant_id || null,
            variant_name: item.variant_name || null,
            name: item.name,
            unitPrice: item.price,
            weightGrams: unitWeight,
            quantity: item.quantity,
            subtotal: lineSubtotal,
          };
        }),
        totalQuantity: cartSummary.totalItems,
        totalWeightGrams,
        subtotalAmount: result.subtotalAmount ?? cartSummary.subtotalAmount,
        selectedShippingRate: selectedRate,
        shippingCost: result.shippingCost ?? selectedRate.price,
        totalAmount: result.totalAmount ?? finalTotalAmount,
        destinationAreaId: resolvedDestinationAreaId,
        destinationPostalCode: buyerPostalCode,
        shippingIncluded: true,
        verifiedAt: new Date().toISOString(),
      };
      saveVerifiedCheckoutDraft(draft);

      saveSingleStoreSessionCart(store, []);
      setCartItems([]);

      setCompletedOrder({
        orderId: result.orderId || '',
        orderCode: result.orderCode,
        whatsappUrl: result.whatsappUrl,
        totalAmount: result.totalAmount ?? finalTotalAmount,
      });

      window.open(result.whatsappUrl, '_blank', 'noopener,noreferrer');
    } catch {
      setSubmitError('Terjadi gangguan koneksi saat menyimpan pesanan. Silakan coba lagi.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!hydrated) {
    return (
      <div className='min-h-screen bg-gray-50 flex items-center justify-center p-4'>
        <div className='text-center space-y-2'>
          <div className='w-7 h-7 border-4 border-emerald-600 border-t-transparent rounded-full animate-spin mx-auto' />
          <p className='text-xs font-medium text-gray-500'>Memuat ringkasan pesanan...</p>
        </div>
      </div>
    );
  }

  if (completedOrder) {
    return (
      <div className='min-h-screen bg-gray-50 flex flex-col'>
        <header className='sticky top-0 z-30 bg-white border-b border-gray-200'>
          <div className='max-w-lg mx-auto px-4 h-14 flex items-center justify-between'>
            <Link href={`/${store.slug}`} className='inline-flex items-center gap-1.5 text-xs font-bold text-gray-700 hover:text-emerald-700 transition'>
              <svg className='w-4 h-4' fill='none' stroke='currentColor' viewBox='0 0 24 24'>
                <path strokeLinecap='round' strokeLinejoin='round' strokeWidth={2.2} d='M15 19l-7-7 7-7' />
              </svg>
              <span>Kembali ke Katalog</span>
            </Link>
            <span className='text-xs font-extrabold text-emerald-700 truncate max-w-[160px]'>{store.name}</span>
          </div>
        </header>

        <main className='flex-1 max-w-lg w-full mx-auto p-4 flex items-center justify-center'>
          <div className='w-full bg-white rounded-2xl border border-gray-200 p-6 text-center shadow-sm space-y-4'>
            <div className='w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto'>
              <svg className='w-6 h-6' fill='none' stroke='currentColor' viewBox='0 0 24 24'>
                <path strokeLinecap='round' strokeLinejoin='round' strokeWidth={2.5} d='M5 13l4 4L19 7' />
              </svg>
            </div>

            <div className='space-y-1'>
              <h1 className='text-base font-extrabold text-gray-900'>Pesanan Berhasil Dicatat!</h1>
              <p className='text-xs text-gray-500'>
                Kode Pesanan Anda: <span className='font-mono font-extrabold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded'>{completedOrder.orderCode}</span>
              </p>
              <p className='text-xs font-bold text-gray-800 pt-1'>Total Pembayaran: {formatRupiah(completedOrder.totalAmount)}</p>
            </div>

            <p className='text-xs text-gray-600 leading-relaxed'>Jika WhatsApp tidak terbuka otomatis, tekan tombol di bawah ini untuk mengirim rincian pesanan ke penjual.</p>

            <div className='space-y-2.5 pt-1'>
              <a
                href={completedOrder.whatsappUrl}
                target='_blank'
                rel='noopener noreferrer'
                className='flex items-center justify-center gap-2 w-full py-3.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold rounded-2xl shadow-sm transition'
              >
                <span>Buka WhatsApp Sekarang</span>
              </a>

              <Link
                href={`/${store.slug}`}
                className='flex items-center justify-center w-full py-3 px-4 bg-white hover:bg-gray-50 border border-gray-300 text-gray-700 text-xs font-bold rounded-2xl transition'
              >
                Kembali ke Katalog
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (cartSummary.items.length === 0) {
    return (
      <div className='min-h-screen bg-gray-50 flex flex-col'>
        <header className='sticky top-0 z-30 bg-white border-b border-gray-200'>
          <div className='max-w-lg mx-auto px-4 h-14 flex items-center justify-between'>
            <Link href={`/${store.slug}`} className='inline-flex items-center gap-1.5 text-xs font-bold text-gray-700 hover:text-emerald-700 transition'>
              <svg className='w-4 h-4' fill='none' stroke='currentColor' viewBox='0 0 24 24'>
                <path strokeLinecap='round' strokeLinejoin='round' strokeWidth={2.2} d='M15 19l-7-7 7-7' />
              </svg>
              <span>Kembali ke Katalog</span>
            </Link>
            <span className='text-xs font-bold text-gray-500 truncate max-w-[160px]'>{store.name}</span>
          </div>
        </header>

        <main className='flex-1 max-w-lg w-full mx-auto p-4 flex items-center justify-center'>
          <div className='w-full bg-white rounded-2xl border border-gray-200 p-6 text-center shadow-sm space-y-3'>
            <h1 className='text-base font-extrabold text-gray-900'>Keranjang Belanja Kosong</h1>
            <p className='text-xs text-gray-500 leading-relaxed'>
              Pilih minimal satu produk dari katalog <strong className='text-gray-700'>{store.name}</strong> sebelum mengisi data pengiriman.
            </p>
            <div className='pt-2'>
              <Link href={`/${store.slug}`} className='inline-flex items-center justify-center px-5 py-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition'>
                Kembali ke Katalog
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const isAddressReadyForRates = formData.district.trim().length >= 3 && formData.city.trim().length >= 3 && buyerPostalCode.length === 5;

  return (
    <div className='min-h-screen bg-gray-50 flex flex-col'>
      {/* Header Navigasi Atas dengan Tombol Kembali ke Katalog */}
      <header className='sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-gray-200'>
        <div className='max-w-lg mx-auto px-4 h-14 flex items-center justify-between gap-2'>
          <Link href={`/${store.slug}`} className='inline-flex items-center gap-1.5 text-xs font-bold text-gray-700 hover:text-emerald-700 py-1.5 px-2 -ml-2 rounded-lg hover:bg-gray-100 transition'>
            <svg className='w-4 h-4 shrink-0' fill='none' stroke='currentColor' viewBox='0 0 24 24'>
              <path strokeLinecap='round' strokeLinejoin='round' strokeWidth={2.2} d='M15 19l-7-7 7-7' />
            </svg>
            <span>Kembali ke Katalog</span>
          </Link>

          <span className='text-xs font-extrabold text-emerald-700 truncate max-w-[170px]'>{store.name}</span>
        </div>
      </header>

      {/* Konten Utama Mobile-First */}
      <main className='flex-1 w-full max-w-lg mx-auto px-4 pt-4 pb-12 space-y-4'>
        <div>
          <h1 className='text-lg font-extrabold text-gray-900'>Checkout & Data Pengiriman</h1>
          <p className='text-xs text-gray-500 mt-0.5'>Lengkapi alamat dan kode pos tujuan untuk menghitung ongkos kirim secara akurat.</p>
        </div>

        {stockNotice && (
          <div role='alert' className='bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl p-3 text-xs leading-relaxed'>
            {stockNotice}
          </div>
        )}

        {/* ================= BAGIAN 1: FORMULIR DATA PENGIRIMAN ================= */}
        <section aria-label='Formulir Data Pengiriman' className='bg-white rounded-2xl border border-gray-200 p-4 shadow-sm'>
          <div className='flex items-center justify-between gap-2 mb-3.5'>
            <h2 className='text-sm font-extrabold text-gray-900'>Data Penerima & Alamat Pengiriman</h2>
            {hasStoredProfile && (
              <button type='button' onClick={handleForgetSavedData} className='text-[11px] font-semibold text-rose-600 hover:underline shrink-0'>
                Hapus data tersimpan
              </button>
            )}
          </div>

          <form id='checkout-form' onSubmit={handleSendToWhatsApp} noValidate className='space-y-3.5'>
            {/* 1. Nama Lengkap */}
            <div>
              <label htmlFor='buyer-fullname' className='block text-xs font-bold text-gray-700 mb-1'>
                Nama Lengkap <span className='text-rose-600'>*</span>
              </label>
              <input
                id='buyer-fullname'
                type='text'
                autoComplete='name'
                maxLength={100}
                value={formData.fullName}
                onChange={(e) => handleFieldChange('fullName', e.target.value)}
                placeholder='Contoh: Budi Santoso'
                className={`w-full px-3.5 py-2.5 rounded-xl border text-base sm:text-sm outline-none transition ${
                  fieldErrors.fullName ? 'border-rose-500 bg-rose-50/40 focus:ring-2 focus:ring-rose-500/20' : 'border-gray-300 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20'
                }`}
              />
              {fieldErrors.fullName && <p className='text-[11px] font-medium text-rose-600 mt-1'>{fieldErrors.fullName}</p>}
            </div>

            {/* 2. Nomor WhatsApp */}
            <div>
              <label htmlFor='buyer-whatsapp' className='block text-xs font-bold text-gray-700 mb-1'>
                Nomor WhatsApp Aktif <span className='text-rose-600'>*</span>
              </label>
              <input
                id='buyer-whatsapp'
                type='tel'
                inputMode='tel'
                autoComplete='tel'
                maxLength={20}
                value={formData.whatsappNumber}
                onChange={(e) => handleFieldChange('whatsappNumber', e.target.value)}
                placeholder='Contoh: 081234567890'
                className={`w-full px-3.5 py-2.5 rounded-xl border text-base sm:text-sm outline-none transition ${
                  fieldErrors.whatsappNumber ? 'border-rose-500 bg-rose-50/40 focus:ring-2 focus:ring-rose-500/20' : 'border-gray-300 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20'
                }`}
              />
              {fieldErrors.whatsappNumber && <p className='text-[11px] font-medium text-rose-600 mt-1'>{fieldErrors.whatsappNumber}</p>}
            </div>

            {/* 3. Alamat Lengkap */}
            <div>
              <label htmlFor='buyer-address' className='block text-xs font-bold text-gray-700 mb-1'>
                Alamat Lengkap <span className='text-rose-600'>*</span>
              </label>
              <textarea
                id='buyer-address'
                rows={3}
                autoComplete='street-address'
                maxLength={300}
                value={formData.fullAddress}
                onChange={(e) => handleFieldChange('fullAddress', e.target.value)}
                placeholder='Nama jalan, nomor rumah, RT/RW, kelurahan/desa, atau patokan lokasi'
                className={`w-full px-3.5 py-2.5 rounded-xl border text-base sm:text-sm outline-none transition ${
                  fieldErrors.fullAddress ? 'border-rose-500 bg-rose-50/40 focus:ring-2 focus:ring-rose-500/20' : 'border-gray-300 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20'
                }`}
              />
              {fieldErrors.fullAddress && <p className='text-[11px] font-medium text-rose-600 mt-1'>{fieldErrors.fullAddress}</p>}
            </div>

            {/* 4. Kecamatan */}
            <div>
              <label htmlFor='buyer-district' className='block text-xs font-bold text-gray-700 mb-1'>
                Kecamatan <span className='text-rose-600'>*</span>
              </label>
              <input
                id='buyer-district'
                type='text'
                maxLength={100}
                value={formData.district}
                onChange={(e) => handleFieldChange('district', e.target.value)}
                placeholder='Contoh: Pancoran'
                className={`w-full px-3.5 py-2.5 rounded-xl border text-base sm:text-sm outline-none transition ${
                  fieldErrors.district ? 'border-rose-500 bg-rose-50/40 focus:ring-2 focus:ring-rose-500/20' : 'border-gray-300 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20'
                }`}
              />
              {fieldErrors.district && <p className='text-[11px] font-medium text-rose-600 mt-1'>{fieldErrors.district}</p>}
            </div>

            {/* 5. Kota atau Kabupaten */}
            <div>
              <label htmlFor='buyer-city' className='block text-xs font-bold text-gray-700 mb-1'>
                Kota / Kabupaten <span className='text-rose-600'>*</span>
              </label>
              <input
                id='buyer-city'
                type='text'
                autoComplete='address-level2'
                maxLength={100}
                value={formData.city}
                onChange={(e) => handleFieldChange('city', e.target.value)}
                placeholder='Contoh: Jakarta Selatan'
                className={`w-full px-3.5 py-2.5 rounded-xl border text-base sm:text-sm outline-none transition ${
                  fieldErrors.city ? 'border-rose-500 bg-rose-50/40 focus:ring-2 focus:ring-rose-500/20' : 'border-gray-300 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20'
                }`}
              />
              {fieldErrors.city && <p className='text-[11px] font-medium text-rose-600 mt-1'>{fieldErrors.city}</p>}
            </div>

            {/* 6. Provinsi & 7. Kode Pos (5 Digit) */}
            <div className='grid grid-cols-1 sm:grid-cols-2 gap-3.5'>
              <div>
                <label htmlFor='buyer-province' className='block text-xs font-bold text-gray-700 mb-1'>
                  Provinsi <span className='text-gray-400 font-normal'>(Opsional)</span>
                </label>
                <input
                  id='buyer-province'
                  type='text'
                  autoComplete='address-level1'
                  maxLength={100}
                  value={formData.province}
                  onChange={(e) => handleFieldChange('province', e.target.value)}
                  placeholder='Contoh: DKI Jakarta'
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-base sm:text-sm outline-none transition ${
                    fieldErrors.province ? 'border-rose-500 bg-rose-50/40 focus:ring-2 focus:ring-rose-500/20' : 'border-gray-300 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20'
                  }`}
                />
                {fieldErrors.province && <p className='text-[11px] font-medium text-rose-600 mt-1'>{fieldErrors.province}</p>}
              </div>

              <div>
                <label htmlFor='buyer-postal-code' className='block text-xs font-bold text-gray-700 mb-1'>
                  Kode Pos <span className='text-rose-600'>*</span>
                </label>
                <input
                  id='buyer-postal-code'
                  type='text'
                  inputMode='numeric'
                  pattern='[0-9]*'
                  autoComplete='postal-code'
                  required
                  maxLength={5}
                  value={buyerPostalCode}
                  onChange={(e) => handlePostalCodeChange(e.target.value)}
                  placeholder='Contoh: 12780'
                  className={`w-full px-3.5 py-2.5 rounded-xl border font-mono text-base sm:text-sm outline-none transition ${
                    fieldErrors.postalCode ? 'border-rose-500 bg-rose-50/40 focus:ring-2 focus:ring-rose-500/20' : 'border-gray-300 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20'
                  }`}
                />
                {fieldErrors.postalCode ? (
                  <p className='text-[11px] font-medium text-rose-600 mt-1'>{fieldErrors.postalCode}</p>
                ) : (
                  <p className='text-[11px] text-gray-400 mt-1'>5 digit angka kode pos alamat tujuan.</p>
                )}
              </div>
            </div>

            {/* 8. Catatan Pesanan (Opsional) */}
            <div>
              <label htmlFor='order-notes' className='block text-xs font-bold text-gray-700 mb-1'>
                Catatan untuk Penjual <span className='text-gray-400 font-normal'>(Opsional)</span>
              </label>
              <input
                id='order-notes'
                type='text'
                maxLength={300}
                value={orderNotes}
                onChange={(e) => setOrderNotes(e.target.value)}
                placeholder='Contoh: Pedas sedang, dikirim jam 12 siang'
                className='w-full px-3.5 py-2.5 rounded-xl border border-gray-300 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 text-base sm:text-sm outline-none transition'
              />
            </div>

            {/* Kotak Persetujuan Penyimpanan Data Pembeli di Browser */}
            <div className='p-3 rounded-xl bg-gray-50 border border-gray-200'>
              <label className='flex items-start gap-2.5 cursor-pointer select-none'>
                <input
                  type='checkbox'
                  checked={rememberBuyerData}
                  onChange={(e) => handleToggleConsent(e.target.checked)}
                  className='mt-0.5 w-4 h-4 rounded border-gray-300 text-emerald-600 focus:ring-emerald-500'
                />
                <span className='text-xs text-gray-700 leading-relaxed'>
                  <strong>Simpan data pengiriman di browser ini</strong> agar otomatis terisi saat saya berbelanja lagi. Data hanya disimpan di perangkat Anda.
                </span>
              </label>
            </div>
          </form>
        </section>

        {/* ================= BAGIAN 2: PILIHAN KURIR PENGIRIMAN ================= */}
        <section aria-label='Pilihan Kurir Pengiriman' className='bg-white rounded-2xl border border-gray-200 p-4 shadow-sm space-y-3'>
          <div className='flex items-center justify-between gap-2'>
            <div>
              <h2 className='text-sm font-extrabold text-gray-900'>Pilih Kurir Pengiriman</h2>
              <p className='text-[11px] text-gray-500 mt-0.5'>
                Dikirim dari{' '}
                <strong>
                  {store.city}
                  {store.origin_postal_code ? ` (${store.origin_postal_code})` : ''}
                </strong>{' '}
                - Estimasi berat <strong>{totalWeightGrams} gr</strong>
              </p>
            </div>

            {isAddressReadyForRates && (
              <button
                type='button'
                disabled={loadingRates}
                onClick={() => fetchRatesForAddress(formData.district, formData.city, formData.province, buyerPostalCode)}
                className='text-xs font-bold text-emerald-700 hover:text-emerald-800 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 px-2.5 py-1.5 rounded-xl transition shrink-0'
              >
                {loadingRates ? 'Mengecek...' : 'Refresh Ongkir'}
              </button>
            )}
          </div>

          {!isAddressReadyForRates ? (
            <div className='p-3.5 rounded-xl bg-gray-50 border border-dashed border-gray-300 text-xs text-gray-600 leading-relaxed'>
              Isi <strong>Kecamatan</strong>, <strong>Kota / Kabupaten</strong>, dan <strong>Kode Pos (5 digit)</strong> di atas untuk melihat daftar kurir dan tarif ongkos kirim secara real-time.
            </div>
          ) : (
            <ShippingSelector
              shippingRates={shippingRates}
              selectedRate={selectedRate}
              onSelectRate={(rate) => {
                setSelectedRate(rate);
                if (submitError) setSubmitError(null);
              }}
              isLoading={loadingRates}
              error={ratesError}
              errorStage={ratesErrorStage}
              onRetry={() => fetchRatesForAddress(formData.district, formData.city, formData.province, buyerPostalCode)}
            />
          )}
        </section>

        {/* ================= BAGIAN 3: RINGKASAN PESANAN & TOTAL AKHIR ================= */}
        <section aria-label='Ringkasan Pesanan' className='bg-white rounded-2xl border border-gray-200 p-4 shadow-sm space-y-3'>
          <div className='flex items-center justify-between border-b border-gray-100 pb-2.5'>
            <h2 className='text-sm font-extrabold text-gray-900'>Ringkasan Pesanan</h2>
            <span className='text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full'>{cartSummary.totalItems} Barang</span>
          </div>

          <ul className='divide-y divide-gray-100'>
            {cartSummary.items.map((item) => {
              const itemKey = `${item.productId}-${item.variant_id || 'default'}`;
              const lineSubtotal = item.subtotal ?? item.price * item.quantity;

              return (
                <li key={itemKey} className='py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-3'>
                  <div className='flex items-start gap-2.5 min-w-0 flex-1'>
                    <div className='w-11 h-11 rounded-lg bg-gray-100 border border-gray-200 overflow-hidden shrink-0'>
                      {item.image_url ? (
                        <img src={item.image_url} alt={item.name} className='w-full h-full object-cover' />
                      ) : (
                        <div className='w-full h-full flex items-center justify-center text-[9px] text-gray-400 text-center px-0.5'>Produk</div>
                      )}
                    </div>

                    <div className='min-w-0 flex-1'>
                      <p className='text-xs font-bold text-gray-900 line-clamp-2 leading-snug'>{item.name}</p>
                      {item.variant_name && (
                        <span className='mt-0.5 inline-block rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800'>Varian: {item.variant_name}</span>
                      )}
                      <p className='text-[11px] text-gray-500 mt-0.5'>
                        {item.quantity} × {formatRupiah(item.price)}
                      </p>
                    </div>
                  </div>

                  <span className='text-xs font-extrabold text-gray-900 shrink-0'>{formatRupiah(lineSubtotal)}</span>
                </li>
              );
            })}
          </ul>

          <div className='pt-3 border-t border-gray-200 space-y-2 text-xs'>
            <div className='flex items-center justify-between text-gray-600'>
              <span>Subtotal Barang ({cartSummary.totalItems} barang)</span>
              <span className='font-bold text-gray-900'>{formatRupiah(cartSummary.subtotalAmount)}</span>
            </div>

            <div className='flex items-center justify-between text-gray-600'>
              <span className='truncate pr-2'>
                Ongkos Kirim
                {selectedRate ? ` (${selectedRate.courier_name} ${selectedRate.service_name})` : ''}
              </span>
              <span className='font-bold text-gray-900 shrink-0'>{selectedRate ? formatRupiah(shippingCost) : 'Pilih kurir dahulu'}</span>
            </div>

            <div className='flex items-center justify-between text-sm pt-2 border-t border-dashed border-gray-200'>
              <span className='font-extrabold text-gray-900'>Total Akhir</span>
              <span className='text-base font-extrabold text-emerald-700'>{formatRupiah(finalTotalAmount)}</span>
            </div>
          </div>

          {submitError && (
            <div role='alert' className='p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium leading-relaxed'>
              {submitError}
            </div>
          )}

          <div className='pt-2 space-y-2.5'>
            <button
              type='submit'
              form='checkout-form'
              disabled={submitting || loadingRates}
              className='w-full py-3.5 px-4 bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] disabled:opacity-50 text-white text-sm font-extrabold rounded-2xl shadow-sm transition flex items-center justify-center gap-2'
            >
              <svg className='w-4 h-4 shrink-0' fill='currentColor' viewBox='0 0 24 24'>
                <path d='M20.52 3.48A11.86 11.86 0 0012.07 0C5.49 0 .16 5.33.16 11.9c0 2.1.55 4.15 1.59 5.95L0 24l6.33-1.66a11.87 11.87 0 005.74 1.46h.01c6.58 0 11.92-5.34 11.92-11.91 0-3.18-1.24-6.17-3.48-8.41zM12.08 21.8h-.01a9.87 9.87 0 01-5.03-1.38l-.36-.21-3.76.98 1-3.66-.24-.38a9.86 9.86 0 01-1.51-5.25c0-5.45 4.44-9.89 9.9-9.89 2.64 0 5.12 1.03 6.99 2.9a9.82 9.82 0 012.89 7c0 5.46-4.44 9.89-9.87 9.89zm5.43-7.41c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.16-.17.2-.35.22-.64.07-.3-.15-1.26-.46-2.39-1.48-.88-.79-1.48-1.76-1.65-2.06-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.61-.92-2.21-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48 0 1.46 1.07 2.88 1.21 3.07.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35z' />
              </svg>
              <span>{submitting ? 'Menyimpan Pesanan...' : 'Kirim ke WhatsApp'}</span>
            </button>

            <Link
              href={`/${store.slug}`}
              className='flex items-center justify-center w-full py-3 px-4 bg-white hover:bg-gray-50 border border-gray-300 text-gray-700 text-xs font-bold rounded-2xl transition'
            >
              Kembali ke Katalog
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
