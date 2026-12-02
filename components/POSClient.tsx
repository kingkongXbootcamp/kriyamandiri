'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, ArrowLeft, Banknote, Building2, CheckCircle2, ImageOff, Minus, Package, Plus, Printer, QrCode, Receipt, Search, ShoppingCart, Store, Trash2, X } from 'lucide-react';
import { createTransaction, CreatePosTransactionResult, PosPaymentMethod } from '@/actions/pos';

export interface PosProductItem {
  id: string;
  name: string;
  price: number;
  stock_quantity: number;
  is_available: boolean;
  image_url: string | null;
}

interface POSClientProps {
  store: {
    id: string;
    name: string;
    slug: string;
    city: string;
  };
  products: PosProductItem[];
}

interface CartEntry {
  product: PosProductItem;
  quantity: number;
}

type StockFilter = 'all' | 'available' | 'low';

const PAYMENT_OPTIONS: Array<{
  id: PosPaymentMethod;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'cash',
    label: 'Cash',
    description: 'Tunai di kasir',
    icon: Banknote,
  },
  {
    id: 'qris',
    label: 'QRIS',
    description: 'Scan e-wallet / m-banking',
    icon: QrCode,
  },
  {
    id: 'transfer',
    label: 'Transfer',
    description: 'Transfer rekening bank',
    icon: Building2,
  },
];

function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Math.max(0, Math.round(amount || 0)));
}

function formatReceiptDateTime(isoString?: string): string {
  try {
    const date = isoString ? new Date(isoString) : new Date();
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return '-';
  }
}

export default function POSClient({ store, products }: POSClientProps) {
  const router = useRouter();

  // State pencarian & filter produk
  const [searchQuery, setSearchQuery] = useState('');
  const [stockFilter, setStockFilter] = useState<StockFilter>('all');

  // State keranjang kasir
  const [cart, setCart] = useState<Record<string, number>>({});
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  // State pembayaran
  const [paymentMethod, setPaymentMethod] = useState<PosPaymentMethod>('cash');
  const [cashReceivedInput, setCashReceivedInput] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // State struk setelah transaksi berhasil
  const [completedReceipt, setCompletedReceipt] = useState<CreatePosTransactionResult | null>(null);

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  // Produk yang dianggap habis total (stok 0 dan ditandai tidak tersedia)
  const isProductOutOfStock = (product: PosProductItem): boolean => {
    return product.stock_quantity === 0 && !product.is_available;
  };

  // Daftar produk terfilter
  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return products.filter((product) => {
      if (q && !product.name.toLowerCase().includes(q)) {
        return false;
      }

      if (stockFilter === 'available') {
        return !isProductOutOfStock(product);
      }

      if (stockFilter === 'low') {
        return product.stock_quantity > 0 && product.stock_quantity <= 5;
      }

      return true;
    });
  }, [products, searchQuery, stockFilter]);

  // Item keranjang terstruktur + hitung subtotal & total kuantitas
  const { cartEntries, totalItemsCount, subtotalAmount } = useMemo(() => {
    const entries: CartEntry[] = [];
    let count = 0;
    let subtotal = 0;

    for (const [productId, quantity] of Object.entries(cart)) {
      if (quantity <= 0) continue;
      const product = productMap.get(productId);
      if (!product) continue;

      entries.push({ product, quantity });
      count += quantity;
      subtotal += product.price * quantity;
    }

    return {
      cartEntries: entries,
      totalItemsCount: count,
      subtotalAmount: subtotal,
    };
  }, [cart, productMap]);

  // Kalkulasi uang tunai & kembalian
  const parsedCashReceived = useMemo(() => {
    const digitsOnly = cashReceivedInput.replace(/\D/g, '');
    if (!digitsOnly) return undefined;
    return Number(digitsOnly);
  }, [cashReceivedInput]);

  const cashChangeAmount = useMemo(() => {
    if (paymentMethod !== 'cash' || parsedCashReceived === undefined) {
      return null;
    }
    return parsedCashReceived - subtotalAmount;
  }, [paymentMethod, parsedCashReceived, subtotalAmount]);

  // Tambah item ke keranjang kasir
  const handleAddToCart = (product: PosProductItem) => {
    if (isProductOutOfStock(product)) return;

    setErrorMessage(null);
    setCart((prev) => {
      const currentQty = prev[product.id] || 0;
      if (product.stock_quantity > 0 && currentQty >= product.stock_quantity) {
        setErrorMessage(`Stok "${product.name}" hanya tersisa ${product.stock_quantity} unit.`);
        return prev;
      }
      return {
        ...prev,
        [product.id]: currentQty + 1,
      };
    });
  };

  // Ubah kuantitas item (+1 / -1)
  const handleUpdateQuantity = (productId: string, delta: number) => {
    const product = productMap.get(productId);
    if (!product) return;

    setErrorMessage(null);
    setCart((prev) => {
      const currentQty = prev[productId] || 0;
      const nextQty = currentQty + delta;

      if (nextQty <= 0) {
        const updated = { ...prev };
        delete updated[productId];
        return updated;
      }

      if (product.stock_quantity > 0 && nextQty > product.stock_quantity) {
        setErrorMessage(`Maksimal stok "${product.name}" adalah ${product.stock_quantity} unit.`);
        return prev;
      }

      return {
        ...prev,
        [productId]: nextQty,
      };
    });
  };

  // Hapus item tertentu dari keranjang
  const handleRemoveItem = (productId: string) => {
    setErrorMessage(null);
    setCart((prev) => {
      const updated = { ...prev };
      delete updated[productId];
      return updated;
    });
  };

  // Kosongkan keranjang
  const handleClearCart = () => {
    setCart({});
    setCashReceivedInput('');
    setErrorMessage(null);
  };

  // Eksekusi transaksi kasir (Server Action createTransaction)
  const handleCheckoutPos = async () => {
    if (cartEntries.length === 0 || isSubmitting) return;

    setErrorMessage(null);

    if (paymentMethod === 'cash' && parsedCashReceived !== undefined && parsedCashReceived < subtotalAmount) {
      setErrorMessage('Nominal uang tunai kurang dari total belanja.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await createTransaction({
        items: cartEntries.map((entry) => ({
          productId: entry.product.id,
          quantity: entry.quantity,
        })),
        paymentMethod,
        cashReceived: paymentMethod === 'cash' ? parsedCashReceived : undefined,
      });

      if (!result.success) {
        setErrorMessage(result.error || 'Transaksi gagal diproses. Silakan coba lagi.');
        setIsSubmitting(false);
        return;
      }

      // Reset keranjang, tutup drawer mobile, tampilkan struk, dan segarkan stok produk
      setCart({});
      setCashReceivedInput('');
      setMobileCartOpen(false);
      setCompletedReceipt(result);
      router.refresh();
    } catch {
      setErrorMessage('Terjadi gangguan jaringan saat menyimpan transaksi kasir.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Panel isi keranjang kasir (dipakai ulang untuk sidebar desktop & drawer mobile)
  const renderCartContent = () => (
    <div className='flex h-full flex-col'>
      {/* Header Keranjang */}
      <div className='flex items-center justify-between border-b border-slate-200 px-4 py-3.5'>
        <div className='flex items-center gap-2'>
          <div className='flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700'>
            <ShoppingCart className='h-4 w-4' />
          </div>
          <div>
            <h2 className='text-sm font-extrabold text-slate-900'>Keranjang Kasir</h2>
            <p className='text-[11px] text-slate-500'>{totalItemsCount} item dipilih</p>
          </div>
        </div>

        <div className='flex items-center gap-1.5'>
          {cartEntries.length > 0 && (
            <button type='button' onClick={handleClearCart} className='rounded-lg px-2.5 py-1.5 text-xs font-bold text-rose-600 transition hover:bg-rose-50'>
              Reset
            </button>
          )}
          <button
            type='button'
            onClick={() => setMobileCartOpen(false)}
            aria-label='Tutup keranjang kasir'
            className='flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 lg:hidden'
          >
            <X className='h-5 w-5' />
          </button>
        </div>
      </div>

      {/* Daftar Item Keranjang */}
      <div className='flex-1 space-y-2.5 overflow-y-auto p-4'>
        {cartEntries.length === 0 ? (
          <div className='flex h-48 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center'>
            <ShoppingCart className='h-7 w-7 text-slate-300' />
            <p className='mt-2 text-xs font-bold text-slate-700'>Belum ada item di keranjang</p>
            <p className='mt-0.5 text-[11px] text-slate-500'>Ketuk kartu produk di sebelah kiri untuk menambahkan pesanan.</p>
          </div>
        ) : (
          cartEntries.map(({ product, quantity }) => (
            <div key={product.id} className='rounded-xl border border-slate-200 bg-slate-50/60 p-3'>
              <div className='flex items-start justify-between gap-2'>
                <div className='min-w-0 flex-1'>
                  <p className='truncate text-xs font-extrabold text-slate-900 sm:text-sm'>{product.name}</p>
                  <p className='mt-0.5 text-[11px] font-medium text-slate-500'>{formatRupiah(product.price)} / unit</p>
                </div>

                <button
                  type='button'
                  onClick={() => handleRemoveItem(product.id)}
                  aria-label={`Hapus ${product.name}`}
                  className='flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600'
                >
                  <Trash2 className='h-4 w-4' />
                </button>
              </div>

              <div className='mt-2.5 flex items-center justify-between'>
                <div className='inline-flex items-center rounded-xl border border-slate-200 bg-white p-0.5 shadow-2xs'>
                  <button
                    type='button'
                    onClick={() => handleUpdateQuantity(product.id, -1)}
                    aria-label='Kurangi jumlah'
                    className='flex h-8 w-8 items-center justify-center rounded-lg text-slate-700 transition hover:bg-slate-100 active:scale-95'
                  >
                    <Minus className='h-3.5 w-3.5' />
                  </button>
                  <span className='min-w-[32px] text-center text-xs font-extrabold text-slate-900'>{quantity}</span>
                  <button
                    type='button'
                    onClick={() => handleUpdateQuantity(product.id, 1)}
                    disabled={product.stock_quantity > 0 && quantity >= product.stock_quantity}
                    aria-label='Tambah jumlah'
                    className='flex h-8 w-8 items-center justify-center rounded-lg text-emerald-700 transition hover:bg-emerald-50 active:scale-95 disabled:opacity-40'
                  >
                    <Plus className='h-3.5 w-3.5' />
                  </button>
                </div>

                <p className='text-xs font-extrabold text-slate-900 sm:text-sm'>{formatRupiah(product.price * quantity)}</p>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Bagian Pembayaran & Tombol Bayar */}
      <div className='space-y-3.5 border-t border-slate-200 bg-white p-4'>
        {/* Pilihan Metode Pembayaran */}
        <div>
          <label className='mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-500'>Metode Pembayaran</label>
          <div className='grid grid-cols-3 gap-2'>
            {PAYMENT_OPTIONS.map((option) => {
              const Icon = option.icon;
              const isSelected = paymentMethod === option.id;

              return (
                <button
                  key={option.id}
                  type='button'
                  onClick={() => {
                    setPaymentMethod(option.id);
                    setErrorMessage(null);
                  }}
                  className={`flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2 text-xs font-extrabold transition ${
                    isSelected ? 'border-emerald-600 bg-emerald-50 text-emerald-800 shadow-2xs' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Icon className={`h-4 w-4 ${isSelected ? 'text-emerald-700' : 'text-slate-500'}`} />
                  <span>{option.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Input Uang Tunai & Kembalian (Khusus Cash) */}
        {paymentMethod === 'cash' && cartEntries.length > 0 && (
          <div className='space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3'>
            <div className='flex items-center justify-between'>
              <label htmlFor='pos-cash-received' className='text-xs font-bold text-slate-700'>
                Uang Diterima (Opsional)
              </label>
              <button
                type='button'
                onClick={() => setCashReceivedInput(String(subtotalAmount))}
                className='rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-200'
              >
                Uang Pas
              </button>
            </div>

            <input
              id='pos-cash-received'
              type='text'
              inputMode='numeric'
              value={parsedCashReceived !== undefined ? parsedCashReceived.toLocaleString('id-ID') : ''}
              onChange={(e) => {
                setCashReceivedInput(e.target.value.replace(/\D/g, ''));
                if (errorMessage) setErrorMessage(null);
              }}
              placeholder='Contoh: 100.000'
              className='h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20'
            />

            <div className='flex flex-wrap gap-1.5'>
              {[20000, 50000, 100000].map((nominal) => (
                <button
                  key={nominal}
                  type='button'
                  onClick={() => setCashReceivedInput(String(nominal))}
                  className='rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:border-emerald-400 hover:text-emerald-700'
                >
                  {formatRupiah(nominal)}
                </button>
              ))}
            </div>

            {cashChangeAmount !== null && (
              <div className='flex items-center justify-between border-t border-slate-200 pt-2 text-xs'>
                <span className='font-semibold text-slate-600'>Kembalian:</span>
                <span className={`font-extrabold ${cashChangeAmount < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                  {cashChangeAmount < 0 ? `Kurang ${formatRupiah(Math.abs(cashChangeAmount))}` : formatRupiah(cashChangeAmount)}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Pesan Error */}
        {errorMessage && (
          <div role='alert' className='flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-xs font-medium text-rose-700'>
            <AlertCircle className='mt-0.5 h-4 w-4 shrink-0 text-rose-600' />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Ringkasan Subtotal & Total */}
        <div className='space-y-1 border-t border-slate-100 pt-2'>
          <div className='flex items-center justify-between text-xs text-slate-500'>
            <span>Subtotal ({totalItemsCount} item)</span>
            <span className='font-semibold text-slate-700'>{formatRupiah(subtotalAmount)}</span>
          </div>
          <div className='flex items-center justify-between text-base font-extrabold text-slate-900'>
            <span>Total Bayar</span>
            <span className='text-emerald-700'>{formatRupiah(subtotalAmount)}</span>
          </div>
        </div>

        {/* Tombol Bayar Utama */}
        <button
          type='button'
          onClick={handleCheckoutPos}
          disabled={cartEntries.length === 0 || isSubmitting}
          className='flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-extrabold text-white shadow-xs transition hover:bg-emerald-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50'
        >
          <Receipt className='h-4 w-4' />
          <span>{isSubmitting ? 'Memproses Pembayaran...' : `Bayar • ${formatRupiah(subtotalAmount)}`}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className='pb-24 lg:pb-6'>
      {/* Header Atas POS */}
      <div className='mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs'>
        <div className='flex items-center gap-3'>
          <Link
            href='/dashboard'
            aria-label='Kembali ke Dashboard'
            className='flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 transition hover:bg-slate-100'
          >
            <ArrowLeft className='h-4 w-4' />
          </Link>
          <div>
            <div className='flex items-center gap-2'>
              <h1 className='text-base font-extrabold text-slate-900 sm:text-lg'>Kasir POS Offline</h1>
              <span className='rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 border border-emerald-200'>Stok Sinkron</span>
            </div>
            <p className='text-xs text-slate-500'>
              {store.name}
              {store.city ? ` • ${store.city}` : ''}
            </p>
          </div>
        </div>

        {/* Search Input & Filter Cepat */}
        <div className='flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center'>
          <div className='relative flex-1 sm:w-64'>
            <Search className='pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400' />
            <input
              type='text'
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder='Cari produk di kasir...'
              className='h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-8 text-sm text-slate-900 outline-none transition focus:border-emerald-600 focus:bg-white focus:ring-2 focus:ring-emerald-600/20'
            />
            {searchQuery && (
              <button type='button' onClick={() => setSearchQuery('')} aria-label='Hapus pencarian' className='absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700'>
                <X className='h-3.5 w-3.5' />
              </button>
            )}
          </div>

          <div className='flex items-center gap-1.5'>
            {(
              [
                { id: 'all', label: 'Semua' },
                { id: 'available', label: 'Tersedia' },
                { id: 'low', label: 'Stok ≤ 5' },
              ] as Array<{ id: StockFilter; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type='button'
                onClick={() => setStockFilter(tab.id)}
                className={`min-h-[36px] rounded-xl px-3 text-xs font-bold transition ${
                  stockFilter === tab.id ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Layout Split Screen: Grid Produk (Kiri) & Keranjang Kasir (Kanan Desktop) */}
      <div className='grid grid-cols-1 gap-5 lg:grid-cols-12'>
        {/* Kolom Grid Produk */}
        <div className='lg:col-span-7 xl:col-span-8'>
          {products.length === 0 ? (
            <div className='rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-2xs'>
              <Package className='mx-auto h-8 w-8 text-slate-300' />
              <h2 className='mt-3 text-sm font-extrabold text-slate-900'>Belum ada produk di toko Anda</h2>
              <p className='mt-1 text-xs text-slate-500'>Tambahkan produk terlebih dahulu agar bisa dijual melalui Kasir POS.</p>
              <Link
                href='/dashboard/products/new'
                className='mt-4 inline-flex min-h-[42px] items-center justify-center rounded-xl bg-emerald-600 px-4 text-xs font-extrabold text-white hover:bg-emerald-700'
              >
                + Tambah Produk
              </Link>
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className='rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-2xs'>
              <p className='text-sm font-bold text-slate-800'>Produk tidak ditemukan</p>
              <p className='mt-1 text-xs text-slate-500'>Coba ubah kata kunci pencarian atau filter stok.</p>
            </div>
          ) : (
            <div className='grid grid-cols-2 gap-3 sm:grid-cols-3'>
              {filteredProducts.map((product) => {
                const outOfStock = isProductOutOfStock(product);
                const qtyInCart = cart[product.id] || 0;
                const isLowStock = product.stock_quantity > 0 && product.stock_quantity <= 5;

                return (
                  <button
                    key={product.id}
                    type='button'
                    onClick={() => handleAddToCart(product)}
                    disabled={outOfStock}
                    className={`group relative flex flex-col overflow-hidden rounded-2xl border text-left transition active:scale-[0.98] ${
                      outOfStock
                        ? 'cursor-not-allowed border-slate-200 bg-slate-100/70 opacity-65'
                        : qtyInCart > 0
                          ? 'border-emerald-500 bg-emerald-50/25 shadow-sm ring-1 ring-emerald-500/30'
                          : 'border-slate-200 bg-white shadow-2xs hover:border-emerald-400 hover:shadow-sm'
                    }`}
                  >
                    {/* Thumbnail Produk */}
                    <div className='relative aspect-[4/3] w-full overflow-hidden bg-slate-100'>
                      {product.image_url ? (
                        <img
                          src={product.image_url}
                          alt={product.name}
                          loading='lazy'
                          className={`h-full w-full object-cover transition-transform duration-200 group-hover:scale-105 ${outOfStock ? 'grayscale' : ''}`}
                        />
                      ) : (
                        <div className='flex h-full w-full items-center justify-center text-slate-300'>
                          <ImageOff className='h-6 w-6' />
                        </div>
                      )}

                      {/* Badge Kuantitas di Keranjang */}
                      {qtyInCart > 0 && (
                        <span className='absolute right-2 top-2 flex h-7 min-w-[28px] items-center justify-center rounded-full bg-emerald-600 px-2 text-xs font-extrabold text-white shadow-sm'>
                          {qtyInCart}x
                        </span>
                      )}

                      {/* Badge Stok Tersisa */}
                      <span
                        className={`absolute bottom-2 left-2 rounded-lg px-2 py-0.5 text-[10px] font-extrabold shadow-2xs ${
                          outOfStock ? 'bg-rose-600 text-white' : isLowStock ? 'bg-amber-500 text-white' : 'bg-slate-900/80 text-white backdrop-blur-xs'
                        }`}
                      >
                        {outOfStock ? 'Stok Habis' : product.stock_quantity > 0 ? `Stok: ${product.stock_quantity}` : 'Tersedia'}
                      </span>
                    </div>

                    {/* Nama & Harga */}
                    <div className='flex flex-1 flex-col justify-between p-3'>
                      <h3 className='line-clamp-2 text-xs font-bold leading-snug text-slate-900 sm:text-sm'>{product.name}</h3>
                      <p className='mt-2 text-sm font-extrabold text-emerald-700'>{formatRupiah(product.price)}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Kolom Keranjang Kasir (Desktop Sticky Sidebar) */}
        <aside className='hidden lg:col-span-5 lg:block xl:col-span-4'>
          <div className='sticky top-20 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm'>{renderCartContent()}</div>
        </aside>
      </div>

      {/* Bottom Bar Keranjang Melayang (Khusus Mobile & Tablet < lg) */}
      <div className='fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 p-3 backdrop-blur lg:hidden'>
        <div className='mx-auto flex max-w-3xl items-center justify-between gap-3'>
          <button
            type='button'
            onClick={() => setMobileCartOpen(true)}
            className='flex min-h-[48px] flex-1 items-center justify-between rounded-xl bg-emerald-600 px-4 py-2.5 text-white shadow-sm transition hover:bg-emerald-700 active:scale-[0.99]'
          >
            <div className='flex items-center gap-2.5'>
              <div className='relative flex h-8 w-8 items-center justify-center rounded-lg bg-white/15'>
                <ShoppingCart className='h-4 w-4' />
                {totalItemsCount > 0 && (
                  <span className='absolute -right-1.5 -top-1.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-amber-400 px-1 text-[10px] font-extrabold text-slate-900'>
                    {totalItemsCount}
                  </span>
                )}
              </div>
              <div className='text-left'>
                <span className='block text-[11px] font-medium text-emerald-100'>Keranjang Kasir</span>
                <span className='block text-sm font-extrabold'>{formatRupiah(subtotalAmount)}</span>
              </div>
            </div>

            <span className='rounded-lg bg-white/20 px-3 py-1.5 text-xs font-extrabold'>Lihat & Bayar</span>
          </button>
        </div>
      </div>

      {/* Drawer Keranjang Mobile / Tablet */}
      {mobileCartOpen && (
        <div role='dialog' aria-modal='true' aria-label='Keranjang Kasir' className='fixed inset-0 z-50 flex flex-col justify-end bg-slate-900/50 backdrop-blur-xs lg:hidden'>
          <div className='max-h-[90vh] w-full overflow-hidden rounded-t-3xl bg-white shadow-xl'>{renderCartContent()}</div>
        </div>
      )}

      {/* Modal Struk Sederhana Setelah Transaksi Berhasil */}
      {completedReceipt && (
        <div role='dialog' aria-modal='true' aria-label='Struk Transaksi Kasir' className='fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs'>
          <div className='w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl'>
            {/* Header Sukses */}
            <div className='bg-emerald-600 px-5 py-4 text-center text-white'>
              <CheckCircle2 className='mx-auto h-9 w-9 text-emerald-100' />
              <h2 className='mt-1.5 text-base font-extrabold'>Pembayaran Berhasil!</h2>
              <p className='text-xs text-emerald-100'>Stok produk otomatis diperbarui</p>
            </div>

            {/* Isi Struk Thermal */}
            <div className='space-y-3 p-5 text-xs text-slate-700'>
              <div className='border-b border-dashed border-slate-300 pb-3 text-center'>
                <div className='flex items-center justify-center gap-1.5 font-extrabold text-slate-900 text-sm'>
                  <Store className='h-4 w-4 text-emerald-600' />
                  <span>{store.name}</span>
                </div>
                {store.city && <p className='mt-0.5 text-[11px] text-slate-500'>{store.city}</p>}
                <p className='mt-1 font-mono text-[11px] text-slate-500'>
                  ID: {completedReceipt.transactionId?.slice(0, 8).toUpperCase()} • {formatReceiptDateTime(completedReceipt.createdAt)}
                </p>
              </div>

              {/* Rincian Item Struk */}
              <div className='max-h-48 space-y-2 overflow-y-auto border-b border-dashed border-slate-300 pb-3'>
                {(completedReceipt.items || []).map((item, idx) => (
                  <div key={`${item.product_id}-${idx}`} className='flex items-start justify-between gap-2'>
                    <div>
                      <p className='font-bold text-slate-900'>{item.product_name}</p>
                      <p className='text-[11px] text-slate-500'>
                        {item.quantity} x {formatRupiah(item.unit_price)}
                      </p>
                    </div>
                    <p className='font-bold text-slate-900'>{formatRupiah(item.subtotal)}</p>
                  </div>
                ))}
              </div>

              {/* Total & Metode Bayar */}
              <div className='space-y-1.5'>
                <div className='flex items-center justify-between text-sm font-extrabold text-slate-900'>
                  <span>Total Bayar</span>
                  <span className='text-emerald-700'>{formatRupiah(completedReceipt.totalAmount || 0)}</span>
                </div>

                <div className='flex items-center justify-between text-xs text-slate-600'>
                  <span>Metode Pembayaran</span>
                  <span className='rounded-md bg-slate-100 px-2 py-0.5 font-extrabold uppercase text-slate-800'>{completedReceipt.paymentMethod || 'CASH'}</span>
                </div>

                {completedReceipt.cashReceived !== undefined && (
                  <>
                    <div className='flex items-center justify-between text-xs text-slate-600'>
                      <span>Tunai Diterima</span>
                      <span className='font-bold text-slate-800'>{formatRupiah(completedReceipt.cashReceived)}</span>
                    </div>
                    <div className='flex items-center justify-between text-xs font-extrabold text-emerald-700'>
                      <span>Kembalian</span>
                      <span>{formatRupiah(completedReceipt.changeAmount || 0)}</span>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Tombol Aksi Struk */}
            <div className='grid grid-cols-2 gap-2.5 border-t border-slate-200 bg-slate-50 p-4'>
              <button
                type='button'
                onClick={() => window.print()}
                className='flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-extrabold text-slate-700 transition hover:bg-slate-100'
              >
                <Printer className='h-4 w-4' />
                <span>Cetak Struk</span>
              </button>

              <button
                type='button'
                onClick={() => setCompletedReceipt(null)}
                className='flex min-h-[44px] items-center justify-center rounded-xl bg-emerald-600 px-3 text-xs font-extrabold text-white transition hover:bg-emerald-700'
              >
                Transaksi Baru
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
