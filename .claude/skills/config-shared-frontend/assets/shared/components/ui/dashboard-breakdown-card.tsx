'use client';

import { RefreshCcw } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/shared/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/components/ui/card';
import { PieBreakdownChart } from '@/shared/components/ui/pie-breakdown-chart';
import { cn } from '@/shared/lib/class-name.util';

type DashboardBreakdownCardProps = {
  title: string;
  subtitle: string;
  items: Array<{
    label: string;
    totalAmount: number;
    amountLabel: string;
    color: string;
  }>;
  error: string | null;
  isLoading: boolean;
  /** Shown when there is nothing to chart, e.g. "No data for the selected period." */
  emptyMessage: string;
  onRefresh: () => Promise<void>;
  accentClassName: string;
  /** Formats chart values; defaults to the current locale's number format. */
  valueFormatter?: (value: number) => string;
};

export function DashboardBreakdownCard({
  title,
  subtitle,
  items,
  error,
  isLoading,
  emptyMessage,
  onRefresh,
  accentClassName,
  valueFormatter,
}: DashboardBreakdownCardProps) {
  const t = useTranslations();
  const locale = useLocale();
  const formatValue = valueFormatter ?? new Intl.NumberFormat(locale).format;
  const refreshLabel = t('components.dashboardCard.refresh', { title });

  return (
    <Card className="relative overflow-hidden border-border bg-linear-to-br from-card via-card/95 to-muted/45 inset-shadow-2xs inset-shadow-foreground/7">
      <div className={cn('pointer-events-none absolute inset-0 opacity-90', accentClassName)} />

      <CardHeader className="relative gap-4 border-b border-border pb-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2">
            <CardTitle className="text-lg font-semibold text-foreground">{title}</CardTitle>
            <p className="max-w-xl text-sm text-muted-foreground">{subtitle}</p>
          </div>

          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => void onRefresh()}
            disabled={isLoading}
            aria-label={refreshLabel}
            title={refreshLabel}
            className="border-border bg-muted/40 text-foreground hover:bg-muted"
          >
            <RefreshCcw className="size-4" />
          </Button>
        </div>
      </CardHeader>

      <CardContent className="relative space-y-5 pt-6">
        {error ? (
          <div className="rounded-2xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {error}
          </div>
        ) : null}

        {!error ? (
          <>
            <PieBreakdownChart
              data={items.map((item) => ({
                label: item.label,
                value: item.totalAmount,
                color: item.color,
              }))}
              height={340}
              showLegend={false}
              valueFormatter={formatValue}
              emptyState={
                <div className="flex h-full items-center justify-center rounded-2xl border border-dashed border-border bg-muted/40 px-6 text-sm text-muted-foreground">
                  {isLoading ? t('components.dashboardCard.loading', { title }) : emptyMessage}
                </div>
              }
            />

            {!isLoading && items.length > 0 ? (
              <div className="space-y-2">
                {items.slice(0, 6).map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between gap-4 rounded-2xl border border-border bg-muted/40 px-4 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className="size-3 shrink-0 rounded-full"
                        style={{ backgroundColor: item.color }}
                        aria-hidden="true"
                      />
                      <p className="truncate text-sm font-medium text-foreground">{item.label}</p>
                    </div>

                    <p className="shrink-0 text-sm font-semibold text-foreground/90">{item.amountLabel}</p>
                  </div>
                ))}
              </div>
            ) : null}
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
