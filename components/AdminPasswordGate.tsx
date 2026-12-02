'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { lockAdminSession, verifyAdminPassword } from '@/actions/admin-auth';

interface AdminPasswordGateProps {
  adminEmail: string;
}

export default function AdminPasswordGate({ adminEmail }: AdminPasswordGateProps) {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!password.trim()) {
      setErrorMessage('Masukkan password admin terlebih dahulu.');
      return;
    }

    setLoading(true);
    try {
      const result = await verifyAdminPassword(password);
      if (!result.success) {
        setErrorMessage(result.error || 'Password admin tidak sesuai. Silakan coba lagi.');
        setLoading(false);
        return;
      }

      setPassword('');
      router.refresh();
    } catch {
      setErrorMessage('Terjadi gangguan koneksi saat memverifikasi password admin.');
      setLoading(false);
    }
  };

  return (
    <div className='min-h-screen bg-slate-50 flex flex-col'>
      <header className='sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur'>
        <div className='mx-auto flex h-14 max-w-md items-center justify-between px-4'>
          <Link href='/dashboard' className='inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 transition hover:text-emerald-700'>
            <ArrowLeft className='h-4 w-4' />
            <span>Kembali ke Dashboard</span>
          </Link>

          <span className='inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800'>
            <ShieldCheck className='h-3.5 w-3.5 text-emerald-700' />
            <span>Proteksi Admin</span>
          </span>
        </div>
      </header>

      <main className='flex-1 flex items-center justify-center p-4'>
        <div className='w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5'>
          <div className='text-center space-y-1.5'>
            <div className='mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700'>
              <Lock className='h-6 w-6' />
            </div>
            <h1 className='text-lg font-extrabold text-slate-900 pt-1'>Verifikasi Password Admin</h1>
            <p className='text-xs text-slate-500 leading-relaxed'>
              Login terverifikasi sebagai <strong className='text-slate-700'>{adminEmail}</strong>. Masukkan password admin untuk membuka laporan pendapatan komisi platform.
            </p>
          </div>

          {errorMessage && (
            <div role='alert' className='rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700 leading-relaxed'>
              {errorMessage}
            </div>
          )}

          <form onSubmit={handleSubmit} className='space-y-4'>
            <div>
              <label htmlFor='admin-password-input' className='block text-xs font-bold text-slate-700 mb-1.5'>
                Password Admin
              </label>
              <div className='relative'>
                <input
                  id='admin-password-input'
                  type={showPassword ? 'text' : 'password'}
                  autoComplete='current-password'
                  autoFocus
                  required
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder='Masukkan password admin...'
                  className='w-full rounded-xl border border-slate-300 bg-white pl-3.5 pr-11 py-2.5 text-base sm:text-sm text-slate-900 outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20'
                />
                <button
                  type='button'
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                  className='absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700'
                >
                  {showPassword ? <EyeOff className='h-4 w-4' /> : <Eye className='h-4 w-4' />}
                </button>
              </div>
            </div>

            <button
              type='submit'
              disabled={loading}
              className='w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] disabled:opacity-50 py-3 px-4 text-sm font-extrabold text-white shadow-xs transition'
            >
              {loading ? 'Memverifikasi...' : 'Buka Dashboard Revenue'}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}

export function AdminLockButton() {
  const router = useRouter();
  const [locking, setLocking] = useState(false);

  const handleLock = async () => {
    setLocking(true);
    try {
      await lockAdminSession();
      router.refresh();
    } finally {
      setLocking(false);
    }
  };

  return (
    <button
      type='button'
      onClick={handleLock}
      disabled={locking}
      title='Kunci kembali halaman admin'
      className='inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 px-3 py-1.5 text-xs font-bold text-slate-700 transition'
    >
      <Lock className='h-3.5 w-3.5 text-slate-600' />
      <span>{locking ? 'Mengunci...' : 'Kunci Admin'}</span>
    </button>
  );
}
