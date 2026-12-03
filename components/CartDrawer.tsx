'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { ArrowRight, ImageOff, Minus, Plus, ShoppingBag, Trash2, X } from 'lucide-react';
import { CartSummary } from '@/types/cart';
import { formatRupiah } from '@/lib/cart-utils';

export interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  storeName: string;
  storeSlug: string;
  summary: CartSummary;
  onIncreaseQty: (productId: string, variantId?: string | null) => void;
  onDecreaseQty: (productId: string, variantId?: string | null) => void;
  onRemoveItem: (productId: string, variantId?: string | null) => void;
  onClearCart: () => void;
}

export default function CartDrawer({ isOpen, onClose, storeName, storeSlug, summary, onIncreaseQty, onDecreaseQty, onRemoveItem, onClearCart }: CartDrawerProps) {
  // Tutup drawer dengan tombol Escape & kunci scroll halaman saat terbuka
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const checkoutHref = `/${encodeURIComponent(storeSlug)}/checkout`;

  return (
    <div
      role='dialog'
      aria-modal='true'
      aria-labelledby='cart-drawer-title'
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className='fixed inset-0 z-[9990] flex flex-col justify-end bg-slate-900/60 backdrop-blur-[1px] sm:items-center sm:justify-center sm:p-4'
    >
      <div onClick={(e) => e.stopPropagation()} className='flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-2xl sm:rounded-3xl'>
        {/* Header Drawer Keranjang */}
        <div className='flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3.5'>
          <div className='flex min-w-0 items-center gap-2.5'>
            <div className='flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700'>
              <ShoppingBag className='h-4 w-4' />
            </div>
            <div className='min-w-0'>
              <h2 id='cart-drawer-title' className='text-sm font-extrabold text-slate-900'>
                Keranjang Belanja
              </h2>
              <p className='truncate text-[11px] text-slate-500'>{storeName}</p>
            </div>
          </div>

          <div className='flex items-center gap-1.5'>
            {summary.items.length > 0 && (
              <button type='button' onClick={onClearCart} className='rounded-lg px-2.5 py-1.5 text-xs font-bold text-rose-600 transition hover:bg-rose-50'>
                Kosongkan
              </button>
            )}
            <button
              type='button'
              onClick={onClose}
              aria-label='Tutup keranjang belanja'
              className='flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-700 transition hover:bg-slate-200'
            >
              <X className='h-4 w-4' />
            </button>
          </div>
        </div>

        {/* Daftar Item & Varian di Keranjang */}
        <div className='flex-1 space-y-2.5 overflow-y-auto overscroll-contain p-4'>
          {summary.items.length === 0 ? (
            <div className='flex h-48 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center'>
              <ShoppingBag className='h-7 w-7 text-slate-300' />
              <p className='mt-2 text-xs font-bold text-slate-700'>Keranjang masih kosong</p>
              <p className='mt-0.5 text-[11px] text-slate-500'>Pilih produk atau varian di katalog untuk mulai memesan.</p>
            </div>
          ) : (
            summary.items.map((item) => {
              const itemKey = `${item.productId}-${item.variant_id || 'default'}`;
              const lineSubtotal = item.subtotal ?? item.price * item.quantity;

              return (
                <div key={itemKey} className='flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-3'>
                  {/* Thumbnail Produk */}
                  <div className='h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-white'>
                    {item.image_url ? (
                      <img src={item.image_url} alt={item.name} className='h-full w-full object-cover' />
                    ) : (
                      <div className='flex h-full w-full items-center justify-center text-slate-300'>
                        <ImageOff className='h-4 w-4' />
                      </div>
                    )}
                  </div>

                  {/* Detail Nama Produk, Varian & Kontrol Kuantitas */}
                  <div className='min-w-0 flex-1'>
                    <div className='flex items-start justify-between gap-2'>
                      <div className='min-w-0'>
                        <h3 className='truncate text-xs font-extrabold text-slate-900 sm:text-sm'>{item.name}</h3>

                        {item.variant_name && (
                          <span className='mt-1 inline-block rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800'>Varian: {item.variant_name}</span>
                        )}

                        <p className='mt-1 text-[11px] font-medium text-slate-500'>{formatRupiah(item.price)} / barang</p>
                      </div>

                      <button
                        type='button'
                        onClick={() => onRemoveItem(item.productId, item.variant_id)}
                        aria-label={`Hapus ${item.name}`}
                        className='flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600'
                      >
                        <Trash2 className='h-4 w-4' />
                      </button>
                    </div>

                    <div className='mt-2.5 flex items-center justify-between gap-2'>
                      <div className='inline-flex items-center rounded-xl border border-slate-200 bg-white p-0.5 shadow-2xs'>
                        <button
                          type='button'
                          onClick={() => onDecreaseQty(item.productId, item.variant_id)}
                          aria-label={`Kurangi jumlah ${item.name}`}
                          className='flex h-7 w-7 items-center justify-center rounded-lg text-slate-700 transition hover:bg-slate-100'
                        >
                          <Minus className='h-3.5 w-3.5' />
                        </button>
                        <span className='min-w-[28px] text-center text-xs font-extrabold text-slate-900'>{item.quantity}</span>
                        <button
                          type='button'
                          onClick={() => onIncreaseQty(item.productId, item.variant_id)}
                          aria-label={`Tambah jumlah ${item.name}`}
                          className='flex h-7 w-7 items-center justify-center rounded-lg text-emerald-700 transition hover:bg-emerald-50'
                        >
                          <Plus className='h-3.5 w-3.5' />
                        </button>
                      </div>

                      <p className='text-xs font-extrabold text-slate-900 sm:text-sm'>{formatRupiah(lineSubtotal)}</p>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Ringkasan & Tombol Lanjut ke Checkout */}
        {summary.items.length > 0 && (
          <div className='shrink-0 space-y-3 border-t border-slate-200 bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))]'>
            <div className='space-y-1.5 text-xs'>
              <div className='flex items-center justify-between text-slate-600'>
                <span>Subtotal ({summary.totalItems} barang)</span>
                <span className='font-semibold text-slate-900'>{formatRupiah(summary.subtotalAmount)}</span>
              </div>
              <div className='flex items-center justify-between border-t border-dashed border-slate-200 pt-2 text-sm'>
                <span className='font-bold text-slate-800'>Total Harga Barang</span>
                <span className='font-extrabold text-emerald-700'>{formatRupiah(summary.totalAmount)}</span>
              </div>
            </div>

            <Link
              href={checkoutHref}
              onClick={onClose}
              className='flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-extrabold text-white shadow-sm transition hover:bg-emerald-700 active:scale-[0.99]'
            >
              <span>Lanjut ke Checkout & Ongkir</span>
              <ArrowRight className='h-4 w-4' />
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
