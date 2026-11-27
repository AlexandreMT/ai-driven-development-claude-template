import Link from 'next/link';
import { ArrowRight, LayoutDashboard } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { AppLogo } from '@/shared/components/branding/app-logo.component';
import { Button } from '@/shared/components/ui/button';
import { LocaleSwitcher } from '@/shared/components/ui/locale-switcher.component';

/**
 * Example landing page (root route `/`).
 *
 * Simple hero with two paths: sign in (authentication) and open the dashboard.
 * Replace the copy and the CTA with the real product content.
 */
export default async function LandingPage() {
  const t = await getTranslations();

  return (
    <main className="relative min-h-screen overflow-hidden bg-black text-foreground">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(245,158,11,0.18),transparent_45%),radial-gradient(circle_at_bottom_right,rgba(255,255,255,0.06),transparent_40%)]" />

      <div className="relative mx-auto flex min-h-screen w-full max-w-5xl flex-col px-6 py-8">
        <header className="flex items-center justify-between">
          <AppLogo size="md" priority />
          <div className="flex items-center gap-2">
            <LocaleSwitcher />
            <Button asChild variant="ghost">
              <Link href="/join">{t('landing.signIn')}</Link>
            </Button>
          </div>
        </header>

        <section className="flex flex-1 flex-col items-center justify-center gap-8 py-16 text-center">
          <span className="rounded-full border border-white/10 bg-white/5 px-4 py-1.5 text-xs font-medium uppercase tracking-[0.18em] text-zinc-400">
            {t('landing.badge')}
          </span>

          <h1 className="max-w-3xl text-4xl font-bold leading-tight tracking-tight sm:text-6xl">
            {t('landing.title')}
          </h1>

          <p className="max-w-2xl text-lg text-muted-foreground">{t('landing.description')}</p>

          <div className="flex flex-col items-center gap-3 sm:flex-row">
            <Button asChild size="lg">
              <Link href="/dashboard">
                <LayoutDashboard className="size-4" />
                {t('landing.openDashboard')}
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link href="/join">
                {t('landing.goToSignIn')}
                <ArrowRight className="size-4" />
              </Link>
            </Button>
          </div>
        </section>
      </div>
    </main>
  );
}
