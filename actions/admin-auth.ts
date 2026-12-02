'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { clearAdminSessionCookie, createAdminSessionCookie, verifyAdminPasswordMatch } from '@/lib/admin-auth';

export interface VerifyAdminPasswordResult {
  success: boolean;
  error?: string;
}

export async function verifyAdminPassword(password: string): Promise<VerifyAdminPasswordResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      success: false,
      error: 'Sesi login berakhir. Silakan login kembali.',
    };
  }

  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const currentUserEmail = user.email?.trim().toLowerCase();

  if (!adminEmail || currentUserEmail !== adminEmail) {
    return {
      success: false,
      error: 'Akun Anda tidak memiliki hak akses administrator.',
    };
  }

  const check = verifyAdminPasswordMatch(password);

  if (check.misconfigured) {
    return {
      success: false,
      error: 'ADMIN_PASSWORD belum dikonfigurasi di environment server (.env.local / Vercel).',
    };
  }

  if (!check.valid) {
    return {
      success: false,
      error: 'Password admin salah. Silakan periksa kembali.',
    };
  }

  await createAdminSessionCookie(user.id);
  revalidatePath('/admin/revenue');

  return { success: true };
}

export async function lockAdminSession(): Promise<void> {
  await clearAdminSessionCookie();
  revalidatePath('/admin/revenue');
}
