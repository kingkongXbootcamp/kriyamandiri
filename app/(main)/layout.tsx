import React from 'react';
import PublicFooter from '@/components/PublicFooter';

export default function MainPublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className='flex min-h-screen flex-col bg-slate-50'>
      <div className='flex-1 flex flex-col'>{children}</div>
      <PublicFooter />
    </div>
  );
}
