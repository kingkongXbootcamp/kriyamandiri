import React from 'react';
import Link from 'next/link';

export interface PublicFooterProps {
  hasFloatingCartBar?: boolean;
}

export default function PublicFooter({ hasFloatingCartBar = false }: PublicFooterProps) {
  const currentYear = new Date().getFullYear();

  return (
    <footer className={`mt-auto border-t border-slate-200 bg-white ${hasFloatingCartBar ? 'pt-5 pb-24 sm:py-5' : 'py-5'}`}>
      <div className='mx-auto flex max-w-5xl flex-col items-center justify-between gap-3 px-4 text-xs text-slate-500 sm:flex-row sm:px-6'>
        <div className='flex flex-wrap items-center justify-center gap-2 text-center sm:justify-start sm:text-left'>
          <span className='font-extrabold text-slate-800'>KRIYAMANDIRI</span>
          <span>•</span>
          <span>Platform Katalog Digital & Logistik UMKM Indonesia</span>
        </div>

        <nav aria-label='Navigasi Footer Publik' className='flex flex-wrap items-center justify-center gap-4 font-semibold text-slate-600'>
          <Link href='/' className='transition hover:text-emerald-700'>
            Beranda
          </Link>
          <Link href='/register' className='transition hover:text-emerald-700'>
            Buka Toko Gratis
          </Link>
          <Link href='/login' className='transition hover:text-emerald-700'>
            Masuk Penjual
          </Link>
        </nav>

        <p className='text-[11px] text-slate-400'>© {currentYear} KRIYAMANDIRI</p>
      </div>
    </footer>
  );
}
