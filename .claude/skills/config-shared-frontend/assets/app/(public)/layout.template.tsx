'use client';

import { usePathname } from 'next/navigation';
import { LocaleSwitcher } from '@/shared/components/ui/locale-switcher.component';
import { PublicBoxedLayout } from '@/shared/template/public-boxed-layout.component';

const LOCALE_SWITCHER_CLASS = 'fixed right-4 top-4 z-50';

export default function PublicGroupLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAuthRoute = pathname === '/join' || pathname.startsWith('/join/');

  if (isAuthRoute) {
    return (
      <>
        <LocaleSwitcher className={LOCALE_SWITCHER_CLASS} />
        {children}
      </>
    );
  }

  return (
    <PublicBoxedLayout>
      <LocaleSwitcher className={LOCALE_SWITCHER_CLASS} />
      {children}
    </PublicBoxedLayout>
  );
}
