'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BarChart3, Calculator, LayoutDashboard, Package, Store } from 'lucide-react';

const NAV_ITEMS = [
  {
    label: 'Dashboard',
    href: '/dashboard',
    Icon: LayoutDashboard,
  },
  {
    label: 'Kasir',
    href: '/dashboard/pos',
    Icon: Calculator,
  },
  {
    label: 'Laporan',
    href: '/dashboard/reports',
    Icon: BarChart3,
  },
  {
    label: 'Produk',
    href: '/dashboard/products',
    Icon: Package,
  },
  {
    label: 'Profil Toko',
    href: '/dashboard/profile',
    Icon: Store,
  },
];

function checkIsActive(pathname: string, href: string): boolean {
  if (href === '/dashboard') {
    return pathname === '/dashboard';
  }
  return pathname.startsWith(href);
}

/**
 * Navigasi Top Header untuk layar tablet & desktop (>= 640px)
 */
export function DesktopSellerNav() {
  const pathname = usePathname();

  return (
    <nav aria-label='Navigasi Desktop Penjual' className='hidden items-center gap-1 sm:flex'>
      {NAV_ITEMS.map(({ label, href, Icon }) => {
        const isActive = checkIsActive(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-colors ${
              isActive ? 'bg-emerald-50 text-emerald-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Icon className='h-4 w-4 shrink-0' />
            <span>{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/**
 * Bottom Navigation Bar ergonomis ibu jari untuk layar ponsel (< 640px)
 */
export default function SellerNavigation() {
  const pathname = usePathname();

  return (
    <nav aria-label='Menu Navigasi Bawah Penjual' className='fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-sm sm:hidden'>
      <div className='mx-auto flex h-16 max-w-lg items-center justify-around px-1'>
        {NAV_ITEMS.map(({ label, href, Icon }) => {
          const isActive = checkIsActive(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              className={`flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-1 px-0.5 text-[10px] transition-colors ${
                isActive ? 'font-bold text-emerald-600' : 'font-medium text-slate-500 hover:text-slate-900'
              }`}
            >
              <Icon className='h-5 w-5 shrink-0' />
              <span className='max-w-full truncate'>{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
