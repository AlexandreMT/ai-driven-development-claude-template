'use client';

import { useRouter } from 'next/navigation';
import { LayoutDashboard } from 'lucide-react';
import { ShellProvider } from '@/shared/context/shell.context';
import { AdminShell } from '@/shared/template/admin-shell.component';
import { SidebarMenu, type SidebarMenuSection } from '@/shared/components/ui/sidebar-menu.component';

/**
 * Application navigation.
 *
 * Navigation routes are application STATE, so they are defined here in the
 * layout — not in shared/. To change the menu (add items or sections, or
 * restructure it), edit NAVIGATION_SECTIONS below.
 * Every `href` must point to a route inside the (private) group. Labels are
 * message keys (`navigation.sections.*`, `navigation.items.*`) present in every
 * `messages/<locale>.json`.
 */
const NAVIGATION_SECTIONS: SidebarMenuSection[] = [
  {
    id: 'main',
    labelKey: 'navigation.sections.main',
    items: [{ id: 'dashboard', labelKey: 'navigation.items.dashboard', href: '/dashboard', icon: LayoutDashboard, match: 'prefix' }],
  },
];

const HOME_ROUTE = '/dashboard';
const LANDING_ROUTE = '/';

export default function PrivateGroupLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();

  return (
    <ShellProvider defaultOpen>
      <AdminShell
        sidebar={<SidebarMenu sections={NAVIGATION_SECTIONS} homeHref={HOME_ROUTE} />}
        logoHref={HOME_ROUTE}
        onLogout={() => router.push(LANDING_ROUTE)}
      >
        {children}
      </AdminShell>
    </ShellProvider>
  );
}
