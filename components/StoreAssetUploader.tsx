'use client';

import React, { useRef, useState } from 'react';
import { AlertCircle, Camera, CheckCircle2, ImageIcon, Loader2, QrCode, RefreshCw, Trash2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

export type StoreAssetType = 'logo' | 'qris';

export interface StoreAssetUploaderProps {
  type: StoreAssetType;
  currentUrl?: string;
  onUploadSuccess: (url: string) => void;
  onRemove?: () => void;
}

const MAX_COMPRESSED_BYTES = 1024 * 1024; // 1 MB
const MAX_RAW_INPUT_BYTES = 15 * 1024 * 1024; // 15 MB batas file mentah dari kamera HP

function formatFileSizeKB(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${Math.round(bytes / 1024)} KB`;
}

/**
 * Mengompres gambar menjadi WebP <= 1 MB langsung di browser menggunakan HTML5 Canvas.
 * Untuk QRIS, resolusi maksimum dijaga hingga 1200px agar kode QR tetap tajam terbaca scanner.
 */
async function compressImageToWebP(file: File, assetType: StoreAssetType): Promise<Blob> {
  const imageUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('File gambar tidak dapat dibaca. Pilih foto lain.'));
      el.src = imageUrl;
    });

    const maxDimension = assetType === 'qris' ? 1200 : 720;
    let targetWidth = img.naturalWidth || img.width;
    let targetHeight = img.naturalHeight || img.height;

    if (targetWidth > maxDimension || targetHeight > maxDimension) {
      if (targetWidth >= targetHeight) {
        targetHeight = Math.round((targetHeight * maxDimension) / targetWidth);
        targetWidth = maxDimension;
      } else {
        targetWidth = Math.round((targetWidth * maxDimension) / targetHeight);
        targetHeight = maxDimension;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, targetWidth);
    canvas.height = Math.max(1, targetHeight);

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser tidak mendukung pemrosesan gambar.');
    }

    // Beri latar putih solid untuk QRIS agar kode QR transparan tidak menjadi hitam
    if (assetType === 'qris') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    // Turunkan kualitas secara bertahap sampai ukuran <= 1 MB
    let quality = assetType === 'qris' ? 0.9 : 0.85;
    let resultBlob: Blob | null = null;

    while (quality >= 0.4) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/webp', quality));

      if (!blob) {
        throw new Error('Gagal mengonversi gambar ke format WebP.');
      }

      resultBlob = blob;
      if (blob.size <= MAX_COMPRESSED_BYTES) {
        break;
      }

      quality -= 0.1;
    }

    // Jika pada kualitas 0.4 masih > 1 MB, perkecil dimensi 75%
    if (resultBlob && resultBlob.size > MAX_COMPRESSED_BYTES) {
      const smallerCanvas = document.createElement('canvas');
      smallerCanvas.width = Math.max(1, Math.round(canvas.width * 0.75));
      smallerCanvas.height = Math.max(1, Math.round(canvas.height * 0.75));
      const smallCtx = smallerCanvas.getContext('2d');

      if (smallCtx) {
        if (assetType === 'qris') {
          smallCtx.fillStyle = '#FFFFFF';
          smallCtx.fillRect(0, 0, smallerCanvas.width, smallerCanvas.height);
        }
        smallCtx.drawImage(canvas, 0, 0, smallerCanvas.width, smallerCanvas.height);

        const fallbackBlob = await new Promise<Blob | null>((resolve) => smallerCanvas.toBlob((b) => resolve(b), 'image/webp', 0.75));

        if (fallbackBlob) {
          resultBlob = fallbackBlob;
        }
      }
    }

    if (!resultBlob || resultBlob.size > MAX_COMPRESSED_BYTES) {
      throw new Error('Ukuran gambar terlalu besar setelah dikompres. Gunakan foto lain yang lebih ringan.');
    }

    return resultBlob;
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}

export default function StoreAssetUploader({ type, currentUrl = '', onUploadSuccess, onRemove }: StoreAssetUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [statusText, setStatusText] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [compressedInfo, setCompressedInfo] = useState<string>('');

  const isLogo = type === 'logo';
  const titleLabel = isLogo ? 'Logo Toko' : 'Gambar QRIS Toko';
  const helperText = isLogo ? 'Format foto persegi disarankan. Otomatis dikompres ke WebP (maks 1 MB).' : 'Upload foto / screenshot kode QRIS toko Anda. Otomatis dikompres ke WebP (maks 1 MB).';

  const handleTriggerFilePicker = () => {
    if (isUploading) return;
    setErrorMessage('');
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset input value agar memilih file yang sama ulang tetap memicu onChange
    e.target.value = '';

    if (!file) return;

    setErrorMessage('');
    setCompressedInfo('');

    if (!file.type.startsWith('image/')) {
      setErrorMessage('File yang dipilih harus berupa gambar (JPG, PNG, WebP).');
      return;
    }

    if (file.size > MAX_RAW_INPUT_BYTES) {
      setErrorMessage('Ukuran file foto maksimal 15 MB.');
      return;
    }

    setIsUploading(true);
    setStatusText('Mengompres gambar...');

    try {
      const compressedBlob = await compressImageToWebP(file, type);

      setStatusText('Mengunggah ke server...');
      const supabase = createClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError || !user) {
        throw new Error('Sesi login berakhir. Silakan login kembali.');
      }

      const filePath = `${user.id}/${type}-${Date.now()}.webp`;

      const { error: uploadError } = await supabase.storage.from('store-assets').upload(filePath, compressedBlob, {
        contentType: 'image/webp',
        cacheControl: '3600',
        upsert: false,
      });

      if (uploadError) {
        throw new Error(`Gagal mengunggah gambar (${uploadError.message}). Pastikan bucket store-assets sudah aktif.`);
      }

      const { data: publicUrlData } = supabase.storage.from('store-assets').getPublicUrl(filePath);

      if (!publicUrlData?.publicUrl) {
        throw new Error('Gagal mendapatkan tautan publik gambar.');
      }

      setCompressedInfo(`Terkompres ${formatFileSizeKB(compressedBlob.size)} (WebP)`);
      onUploadSuccess(publicUrlData.publicUrl);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Terjadi kesalahan saat mengunggah gambar.';
      setErrorMessage(message);
    } finally {
      setIsUploading(false);
      setStatusText('');
    }
  };

  const handleRemoveAsset = () => {
    setErrorMessage('');
    setCompressedInfo('');
    if (onRemove) {
      onRemove();
    } else {
      onUploadSuccess('');
    }
  };

  return (
    <div className='space-y-2'>
      <div className='flex items-center justify-between'>
        <span className='block text-sm font-medium text-gray-700'>{titleLabel} (Opsional)</span>
        {compressedInfo && (
          <span className='inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700'>
            <CheckCircle2 className='h-3 w-3' />
            {compressedInfo}
          </span>
        )}
      </div>

      {/* Input File Tersembunyi (mendukung Galeri & Kamera HP) */}
      <input ref={fileInputRef} type='file' accept='image/*' onChange={handleFileChange} disabled={isUploading} aria-label={`Upload ${titleLabel}`} className='hidden' />

      {currentUrl ? (
        <div className='flex flex-col gap-3 rounded-xl border border-gray-200 bg-gray-50/70 p-3 sm:flex-row sm:items-center'>
          {/* Preview Gambar */}
          <div className={`relative shrink-0 overflow-hidden rounded-xl border border-gray-200 bg-white ${isLogo ? 'h-20 w-20' : 'h-28 w-28'}`}>
            <img src={currentUrl} alt={`Preview ${titleLabel}`} className='h-full w-full object-contain' />
          </div>

          {/* Info & Tombol Ganti / Hapus */}
          <div className='min-w-0 flex-1 space-y-2'>
            <p className='text-xs font-semibold text-gray-800'>{isLogo ? 'Logo toko siap ditampilkan' : 'Gambar QRIS siap dikirim ke pembeli'}</p>
            <p className='text-[11px] text-gray-500'>{helperText}</p>

            <div className='flex flex-wrap items-center gap-2 pt-0.5'>
              <button
                type='button'
                onClick={handleTriggerFilePicker}
                disabled={isUploading}
                className='inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-bold text-gray-800 transition hover:bg-gray-100 disabled:opacity-50'
              >
                {isUploading ? (
                  <>
                    <Loader2 className='h-3.5 w-3.5 animate-spin text-emerald-600' />
                    <span>{statusText || 'Memproses...'}</span>
                  </>
                ) : (
                  <>
                    <RefreshCw className='h-3.5 w-3.5 text-emerald-600' />
                    <span>Ganti Foto</span>
                  </>
                )}
              </button>

              <button
                type='button'
                onClick={handleRemoveAsset}
                disabled={isUploading}
                className='inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50'
              >
                <Trash2 className='h-3.5 w-3.5' />
                <span>Hapus</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <button
          type='button'
          onClick={handleTriggerFilePicker}
          disabled={isUploading}
          className='flex w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-gray-300 bg-gray-50/60 px-4 py-5 text-center transition hover:border-emerald-500 hover:bg-emerald-50/40 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60'
        >
          {isUploading ? (
            <>
              <div className='flex h-11 w-11 items-center justify-center rounded-full bg-emerald-100 text-emerald-700'>
                <Loader2 className='h-5 w-5 animate-spin' />
              </div>
              <p className='text-xs font-bold text-emerald-800'>{statusText || 'Mengompres & mengunggah...'}</p>
            </>
          ) : (
            <>
              <div className='flex h-11 w-11 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200'>
                {isLogo ? <ImageIcon className='h-5 w-5' /> : <QrCode className='h-5 w-5' />}
              </div>
              <div>
                <span className='inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-700'>
                  <Camera className='h-3.5 w-3.5' />
                  <span>{isLogo ? 'Pilih Foto Logo dari Galeri / Kamera' : 'Upload Foto QRIS dari Galeri / Kamera'}</span>
                </span>
                <p className='mt-1 text-[11px] text-gray-500'>{helperText}</p>
              </div>
            </>
          )}
        </button>
      )}

      {errorMessage && (
        <div role='alert' className='flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs font-medium text-rose-700'>
          <AlertCircle className='mt-0.5 h-4 w-4 shrink-0 text-rose-600' />
          <span>{errorMessage}</span>
        </div>
      )}
    </div>
  );
}
