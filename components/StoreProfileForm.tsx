'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { generateSlug, isValidSlug, RESERVED_SLUGS, sanitizeAndValidateWhatsApp, validateStoreLogoUrl } from '@/lib/validators';
import { saveStoreProfile } from '@/actions/store';

interface StoreData {
  id?: string;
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

export default function StoreProfileForm({ initialData }: { initialData?: StoreData | null }) {
  const router = useRouter();
  const [formData, setFormData] = useState<StoreData>({
    name: initialData?.name || '',
    slug: initialData?.slug || '',
    description: initialData?.description || '',
    whatsapp_number: initialData?.whatsapp_number || '',
    city: initialData?.city || '',
    origin_postal_code: initialData?.origin_postal_code || '',
    logo_url: initialData?.logo_url || '',
    bank_name: initialData?.bank_name || '',
    bank_account_number: initialData?.bank_account_number || '',
    bank_account_name: initialData?.bank_account_name || '',
    qris_url: initialData?.qris_url || '',
  });

  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [copied, setCopied] = useState(false);

  const baseDomain = process.env.NEXT_PUBLIC_APP_URL || 'kriyamandiri.id';
  const cleanDomain = baseDomain
    .replace(/^https?:\/\//, '')
    .replace(/\/$/, '')
    .trim();
  const publicStoreUrl = `https://${cleanDomain}/${formData.slug || 'nama-toko'}`;

  const handleNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const name = e.target.value;
    if (!initialData?.id) {
      setFormData((prev) => ({
        ...prev,
        name,
        slug: generateSlug(name),
      }));
    } else {
      setFormData((prev) => ({ ...prev, name }));
    }
  };

  const handleCopyLink = () => {
    if (!formData.slug) return;
    navigator.clipboard.writeText(publicStoreUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');

    const cleanSlug = formData.slug.toLowerCase().trim();
    const cleanPostalCode = String(formData.origin_postal_code || '')
      .replace(/\D/g, '')
      .trim();

    if (RESERVED_SLUGS.has(cleanSlug)) {
      setErrorMessage(`Slug "${cleanSlug}" dicadangkan oleh sistem. Silakan gunakan nama tautan lain.`);
      return;
    }

    if (!isValidSlug(cleanSlug)) {
      setErrorMessage('Slug hanya boleh menggunakan huruf kecil, angka, dan tanda strip (-) minimal 3 karakter.');
      return;
    }

    const wa = sanitizeAndValidateWhatsApp(formData.whatsapp_number);
    if (!wa.isValid) {
      setErrorMessage('Nomor WhatsApp tidak valid. Masukkan nomor aktif Anda (contoh: 08123456789).');
      return;
    }

    if (!/^\d{5}$/.test(cleanPostalCode)) {
      setErrorMessage('Kode pos toko wajib diisi dengan 5 digit angka (contoh: 13720).');
      return;
    }

    const logoCheck = validateStoreLogoUrl(formData.logo_url);
    if (!logoCheck.valid) {
      setErrorMessage('URL logo toko tidak valid. Gunakan tautan gambar berawalan https://.');
      return;
    }

    const qrisCheck = validateStoreLogoUrl(formData.qris_url);
    if (!qrisCheck.valid) {
      setErrorMessage('URL gambar QRIS tidak valid. Gunakan tautan gambar berawalan https://.');
      return;
    }

    setLoading(true);

    try {
      const result = await saveStoreProfile(
        {
          ...formData,
          slug: cleanSlug,
          whatsapp_number: wa.formatted,
          origin_postal_code: cleanPostalCode,
        },
        initialData?.id,
      );

      if (!result.success) {
        setErrorMessage(result.error || 'Gagal menyimpan perubahan profil toko.');
        return;
      }

      if (result.store) {
        setFormData({
          id: result.store.id,
          name: result.store.name,
          slug: result.store.slug,
          description: result.store.description,
          whatsapp_number: result.store.whatsapp_number,
          city: result.store.city,
          origin_postal_code: result.store.origin_postal_code,
          logo_url: result.store.logo_url,
          bank_name: result.store.bank_name,
          bank_account_number: result.store.bank_account_number,
          bank_account_name: result.store.bank_account_name,
          qris_url: result.store.qris_url,
        });
      }

      setSuccessMessage(initialData?.id ? 'Profil toko berhasil diperbarui!' : 'Pendaftaran toko berhasil!');
      router.refresh();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Terjadi kesalahan saat menyimpan data toko.';
      setErrorMessage(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className='max-w-2xl mx-auto p-4 sm:p-6 bg-white rounded-xl shadow-sm border border-gray-100'>
      <div className='mb-6'>
        <h1 className='text-xl font-bold text-gray-900'>{initialData?.id ? 'Pengaturan Profil Toko' : 'Daftarkan Toko Anda'}</h1>
        <p className='text-sm text-gray-500'>Lengkapi data toko Anda agar pembeli dapat langsung memesan melalui WhatsApp.</p>
      </div>

      {/* Box Tampilan Tautan Publik Toko */}
      <div className='mb-6 p-3 bg-blue-50 border border-blue-100 rounded-lg'>
        <label className='block text-xs font-semibold text-blue-800 mb-1'>LINK TOKO KATALOG ANDA</label>
        <div className='flex items-center justify-between gap-2'>
          <span className='text-sm font-mono text-blue-900 truncate'>{publicStoreUrl}</span>
          <button type='button' onClick={handleCopyLink} disabled={!formData.slug} className='px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded transition shrink-0'>
            {copied ? 'Tersalin!' : 'Salin Link'}
          </button>
        </div>
      </div>

      {errorMessage && (
        <div role='alert' className='mb-4 p-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg'>
          {errorMessage}
        </div>
      )}

      {successMessage && (
        <div role='status' className='mb-4 p-3 text-sm text-green-700 bg-green-50 border border-green-200 rounded-lg'>
          {successMessage}
        </div>
      )}

      <form onSubmit={handleSubmit} className='space-y-4'>
        {/* Nama Toko */}
        <div>
          <label className='block text-sm font-medium text-gray-700 mb-1'>Nama Toko *</label>
          <input
            type='text'
            required
            maxLength={100}
            value={formData.name}
            onChange={handleNameChange}
            placeholder='Contoh: Kingkong Bootcamp'
            className='w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none text-sm'
          />
        </div>

        {/* Slug / Tautan Toko */}
        <div>
          <label className='block text-sm font-medium text-gray-700 mb-1'>Slug / Tautan Toko Unik *</label>
          <div className='flex rounded-lg shadow-sm'>
            <span className='inline-flex items-center px-3 rounded-l-lg border border-r-0 border-gray-300 bg-gray-50 text-gray-500 text-sm'>{cleanDomain}/</span>

            <input
              type='text'
              required
              value={formData.slug}
              onChange={(e) =>
                setFormData({
                  ...formData,
                  slug: e.target.value.toLowerCase().trim(),
                })
              }
              placeholder='nama-toko'
              className='flex-1 min-w-0 block w-full px-3 py-2 rounded-none rounded-r-lg border border-gray-300 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none text-sm font-mono'
            />
          </div>
          <p className='text-xs text-gray-400 mt-1'>Hanya huruf kecil, angka, dan tanda minus.</p>
        </div>

        {/* Nomor WhatsApp */}
        <div>
          <label className='block text-sm font-medium text-gray-700 mb-1'>Nomor WhatsApp Penjual *</label>
          <input
            type='tel'
            required
            value={formData.whatsapp_number}
            onChange={(e) => setFormData({ ...formData, whatsapp_number: e.target.value })}
            placeholder='Contoh: 081234567890'
            className='w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none text-sm'
          />
          <p className='text-xs text-gray-400 mt-1'>Pesanan dari pembeli di katalog akan langsung dikirimkan ke nomor ini via WhatsApp.</p>
        </div>

        {/* Kota / Lokasi Toko & Kode Pos Toko */}
        <div className='grid grid-cols-1 sm:grid-cols-2 gap-4'>
          <div>
            <label className='block text-sm font-medium text-gray-700 mb-1'>Kota / Lokasi Toko *</label>
            <input
              type='text'
              required
              value={formData.city}
              onChange={(e) => setFormData({ ...formData, city: e.target.value })}
              placeholder='Contoh: Cibubur, Jakarta Timur'
              className='w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none text-sm'
            />
          </div>

          <div>
            <label htmlFor='store-origin-postal-code' className='block text-sm font-medium text-gray-700 mb-1'>
              Kode Pos Toko *
            </label>
            <input
              id='store-origin-postal-code'
              type='text'
              inputMode='numeric'
              pattern='[0-9]*'
              required
              maxLength={5}
              value={formData.origin_postal_code || ''}
              onChange={(e) =>
                setFormData({
                  ...formData,
                  origin_postal_code: e.target.value.replace(/\D/g, '').slice(0, 5),
                })
              }
              placeholder='Contoh: 13720'
              className='w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none text-sm font-mono'
            />
            <p className='text-xs text-gray-400 mt-1'>5 digit kode pos titik penjemputan kurir.</p>
          </div>
        </div>

        {/* Deskripsi Toko */}
        <div>
          <label className='block text-sm font-medium text-gray-700 mb-1'>Deskripsi Singkat (Opsional)</label>
          <textarea
            rows={3}
            value={formData.description}
            onChange={(e) => setFormData({ ...formData, description: e.target.value })}
            placeholder='Contoh: Buka jam 09:00 - 17:00.'
            className='w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none text-sm'
          />
        </div>

        {/* Logo Toko (URL) */}
        <div>
          <label className='block text-sm font-medium text-gray-700 mb-1'>URL Logo Toko (Opsional)</label>
          <input
            type='url'
            value={formData.logo_url}
            onChange={(e) => setFormData({ ...formData, logo_url: e.target.value })}
            placeholder='https://domain.com/logo.jpg'
            className='w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none text-sm'
          />
        </div>

        {/* Bagian Informasi Pembayaran Penjual (Bank & QRIS) */}
        <div className='pt-4 border-t border-gray-200 space-y-4'>
          <div>
            <h2 className='text-sm font-bold text-gray-900'>Informasi Pembayaran Penjual (Opsional)</h2>
            <p className='text-xs text-gray-500 mt-0.5'>
              Nomor rekening dan tautan QRIS ini akan otomatis dicantumkan di pesan WhatsApp pesanan pembeli agar pembayaran langsung masuk ke rekening Anda.
            </p>
          </div>

          <div className='grid grid-cols-1 sm:grid-cols-2 gap-4'>
            <div>
              <label htmlFor='store-bank-name' className='block text-sm font-medium text-gray-700 mb-1'>
                Nama Bank
              </label>
              <input
                id='store-bank-name'
                type='text'
                maxLength={60}
                value={formData.bank_name || ''}
                onChange={(e) => setFormData({ ...formData, bank_name: e.target.value })}
                placeholder='Contoh: BCA / BRI / Mandiri'
                className='w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none text-sm'
              />
            </div>

            <div>
              <label htmlFor='store-bank-account-number' className='block text-sm font-medium text-gray-700 mb-1'>
                Nomor Rekening
              </label>
              <input
                id='store-bank-account-number'
                type='text'
                inputMode='numeric'
                maxLength={40}
                value={formData.bank_account_number || ''}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    bank_account_number: e.target.value.replace(/[^\d\s-]/g, ''),
                  })
                }
                placeholder='Contoh: 1234567890'
                className='w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none text-sm font-mono'
              />
            </div>
          </div>

          <div>
            <label htmlFor='store-bank-account-name' className='block text-sm font-medium text-gray-700 mb-1'>
              Nama Pemilik Rekening (Atas Nama)
            </label>
            <input
              id='store-bank-account-name'
              type='text'
              maxLength={100}
              value={formData.bank_account_name || ''}
              onChange={(e) => setFormData({ ...formData, bank_account_name: e.target.value })}
              placeholder='Contoh: Metha Madethen'
              className='w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none text-sm'
            />
          </div>

          <div>
            <label htmlFor='store-qris-url' className='block text-sm font-medium text-gray-700 mb-1'>
              URL Gambar QRIS (Opsional)
            </label>
            <input
              id='store-qris-url'
              type='url'
              value={formData.qris_url || ''}
              onChange={(e) => setFormData({ ...formData, qris_url: e.target.value })}
              placeholder='https://domain.com/qris-toko.jpg'
              className='w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none text-sm'
            />
            <p className='text-xs text-gray-400 mt-1'>Masukkan tautan gambar QRIS toko Anda berawalan https://.</p>
          </div>
        </div>

        {/* Tombol Simpan */}
        <div className='pt-2'>
          <button
            type='submit'
            disabled={loading}
            className='w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-medium rounded-lg text-sm transition shadow-sm disabled:opacity-50'
          >
            {loading ? 'Menyimpan Data...' : initialData?.id ? 'Simpan Perubahan' : 'Daftarkan Toko'}
          </button>
        </div>
      </form>
    </div>
  );
}
