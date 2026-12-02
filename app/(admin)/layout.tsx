import React from 'react';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';

export const metadata = {
  title: 'Admin Platform | KRIYAMANDIRI',
  robots: {
    index: false,
    follow: false,
  },
};

export default async function AdminRootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login?redirectTo=/admin/revenue');
  }

  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const currentUserEmail = user.email?.trim().toLowerCase();

  if (!adminEmail || currentUserEmail !== adminEmail) {
    redirect('/dashboard');
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 antialiased">
      {children}
    </div>
  );
}