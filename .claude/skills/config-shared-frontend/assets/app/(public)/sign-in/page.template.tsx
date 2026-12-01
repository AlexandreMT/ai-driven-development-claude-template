import Link from 'next/link';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { AppLogo } from '@/shared/components/branding/app-logo.component';
import { Button } from '@/shared/components/ui/button';
import { Card } from '@/shared/components/ui/card';

/**
 * Example authentication screen (route `/sign-in`).
 *
 * No form yet — only the screen skeleton with its navigation paths: back to
 * the landing page and on to the dashboard.
 * Replace the content with the real login form once it is defined.
 */
export default async function AuthPage() {
  const t = await getTranslations();

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-6 text-foreground">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,color-mix(in_oklab,var(--primary)_16%,transparent),transparent_45%)]" />

      <Card className="relative w-full max-w-md border-border bg-card/80 p-8 backdrop-blur-xl">
        <div className="flex flex-col items-center gap-6 text-center">
          <AppLogo size="lg" priority />

          <div className="space-y-1">
            <h1 className="text-2xl font-semibold">{t('signIn.title')}</h1>
            <p className="text-sm text-muted-foreground">{t('signIn.description')}</p>
          </div>

          <div className="flex w-full flex-col gap-3">
            <Button asChild>
              <Link href="/dashboard">
                {t('signIn.goToDashboard')}
                <ArrowRight className="size-4" />
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/">
                <ArrowLeft className="size-4" />
                {t('common.back')}
              </Link>
            </Button>
          </div>
        </div>
      </Card>
    </main>
  );
}
