'use client';

import { RefreshCcw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/shared/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/components/ui/card';
import { Combobox } from '@/shared/components/ui/combobox';
import { cn } from '@/shared/lib/class-name.util';

type DashboardRankingListCardProps = {
  title: string;
  subtitle: string;
  items: Array<{
    id?: string;
    description: string;
    amountLabel: string;
    dateLabel: string;
  }>;
  error: string | null;
  isLoading: boolean;
  selectedLimitValue: string;
  setSelectedLimitValue: (value: string) => void;
  onRefresh: () => Promise<void>;
  accentClassName: string;
  amountClassName: string;
  /** Options such as `DASHBOARD_RANKING_LIMIT_OPTIONS`; `labelKey` is a message with a `{count}` argument. */
  limitOptions: ReadonlyArray<{
    value: string;
    labelKey: string;
    count: number;
  }>;
  /** Shown when the list is empty, e.g. "No tasks for the selected period." */
  emptyMessage: string;
  dateLabelPrefix?: string;
};

export function DashboardRankingListCard({
  title,
  subtitle,
  items,
  error,
  isLoading,
  selectedLimitValue,
  setSelectedLimitValue,
  onRefresh,
  accentClassName,
  amountClassName,
  limitOptions,
  emptyMessage,
  dateLabelPrefix,
}: DashboardRankingListCardProps) {
  const t = useTranslations();
  const refreshLabel = t('components.dashboardCard.refresh', { title });
  const options = limitOptions.map((option) => ({
    value: option.value,
    label: t(option.labelKey, { count: option.count }),
  }));

  return (
    <Card className="relative overflow-hidden border-border bg-linear-to-br from-card via-card/95 to-muted/45 inset-shadow-2xs inset-shadow-foreground/7">
      <div className={cn('pointer-events-none absolute inset-0 opacity-90', accentClassName)} />

      <CardHeader className="relative gap-4 border-b border-border pb-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2">
            <CardTitle className="text-lg font-semibold text-foreground">{title}</CardTitle>
            <p className="max-w-xl text-sm text-muted-foreground">{subtitle}</p>
          </div>

          <div className="flex items-center gap-2">
            <div className="min-w-[140px]">
              <Combobox
                options={options}
                value={selectedLimitValue}
                onChange={setSelectedLimitValue}
                placeholder={t('components.dashboardCard.limitPlaceholder')}
              />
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
        </div>
      </CardHeader>

      <CardContent className="relative pt-6">
        {error ? (
          <div className="rounded-2xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {error}
          </div>
        ) : null}

        {!error ? (
          <div className="space-y-3">
            {isLoading ? (
              <div className="rounded-2xl border border-dashed border-border bg-muted/40 px-4 py-8 text-center text-sm text-muted-foreground">
                {t('components.dashboardCard.loading', { title })}
              </div>
            ) : null}

            {!isLoading && items.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border bg-muted/40 px-4 py-8 text-center text-sm text-muted-foreground">
                {emptyMessage}
              </div>
            ) : null}

            {!isLoading && items.length > 0 ? (
              <div className="space-y-2">
                {items.map((item, index) => (
                  <div
                    key={item.id ?? `${item.description}-${item.dateLabel}-${index}`}
                    className="flex items-center justify-between gap-4 rounded-2xl border border-border bg-muted/40 px-4 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-foreground">
                        {index + 1}. {item.description}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {dateLabelPrefix ? `${dateLabelPrefix}: ` : null}
                        {item.dateLabel}
                      </p>
                    </div>

                    <p className={cn('shrink-0 text-sm font-semibold', amountClassName)}>{item.amountLabel}</p>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
