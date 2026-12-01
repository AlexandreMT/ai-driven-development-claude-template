'use client';

import { usePathname } from 'next/navigation';
import { LocaleSwitcher } from '@/shared/components/ui/locale-switcher.component';
import { PublicBoxedLayout } from '@/shared/template/public-boxed-layout.component';

const LOCALE_SWITCHER_CLASS = 'fixed right-4 top-4 z-50';
const AUTH_ROUTES = ['/sign-in', '/sign-up'];

export default function PublicGroupLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAuthRoute = AUTH_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));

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
