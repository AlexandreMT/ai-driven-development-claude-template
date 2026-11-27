import { getTranslations } from 'next-intl/server';
import { Card } from '@/shared/components/ui/card';

/**
 * Example dashboard (route `/dashboard`, private group).
 *
 * Rendered inside the AdminShell (see the private group layout). It is an open
 * route — there is no auth guard. Replace the cards with real widgets.
 */
export default async function DashboardPage() {
  const t = await getTranslations();
  const metrics = [t('dashboard.metrics.a'), t('dashboard.metrics.b'), t('dashboard.metrics.c')];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{t('dashboard.title')}</h1>
        <p className="text-muted-foreground">{t('dashboard.description')}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {metrics.map((title) => (
          <Card key={title} className="p-6">
            <p className="text-sm text-muted-foreground">{title}</p>
            <p className="mt-2 text-3xl font-semibold">—</p>
          </Card>
        ))}
      </div>
    </div>
  );
}
