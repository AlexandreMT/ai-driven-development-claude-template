'use client';

import type { ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { cn } from '@/shared/lib/class-name.util';

type PieBreakdownChartDatum = {
  label: string;
  value: number;
  color?: string;
};

type PieBreakdownChartProps = {
  data: PieBreakdownChartDatum[];
  height?: number;
  className?: string;
  emptyState?: ReactNode;
  valueFormatter?: (value: number) => string;
  showLegend?: boolean;
  showPercentageInTooltip?: boolean;
};

// Slices without their own color cycle through the theme's chart tokens.
const DEFAULT_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'];

function ChartEmptyState() {
  const t = useTranslations();

  return (
    <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-border bg-muted/40 text-sm text-muted-foreground">
      {t('components.chart.empty')}
    </div>
  );
}

export function PieBreakdownChart({
  data,
  height = 320,
  className,
  emptyState = <ChartEmptyState />,
  valueFormatter,
  showLegend = true,
  showPercentageInTooltip = false,
}: PieBreakdownChartProps) {
  const locale = useLocale();
  const formatValue = (value: number) => {
    if (valueFormatter) {
      return valueFormatter(value);
    }

    return new Intl.NumberFormat(locale).format(value);
  };

  const totalValue = data.reduce((total, item) => total + item.value, 0);
  const percentFormatter = new Intl.NumberFormat(locale, {
    style: 'percent',
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

  if (data.length === 0) {
    return (
      <div className={className} style={{ height }}>
        {emptyState}
      </div>
    );
  }

  return (
    <div className={cn('w-full', className)} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Tooltip
            contentStyle={{
              border: '1px solid var(--border)',
              borderRadius: '16px',
              backgroundColor: 'var(--popover)',
              color: 'var(--popover-foreground)',
            }}
            wrapperClassName="shadow-xl"
            formatter={(value, name, item) => {
              const numericValue = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : 0;

              const safeValue = Number.isFinite(numericValue) ? numericValue : 0;
              const share = totalValue > 0 ? safeValue / totalValue : 0;

              return [
                showPercentageInTooltip
                  ? `${formatValue(safeValue)} • ${percentFormatter.format(share)}`
                  : formatValue(safeValue),
                String(name ?? item?.name ?? ''),
              ];
            }}
            wrapperStyle={{ outline: 'none' }}
          />
          {showLegend ? (
            <Legend
              verticalAlign="bottom"
              align="center"
              iconType="circle"
              wrapperStyle={{ fontSize: '12px', color: 'var(--muted-foreground)' }}
            />
          ) : null}
          <Pie
            data={data}
            dataKey="value"
            nameKey="label"
            innerRadius={72}
            outerRadius={108}
            paddingAngle={2}
            cornerRadius={8}
            stroke="var(--card)"
            strokeWidth={1}
          >
            {data.map((item, index) => (
              <Cell key={`${item.label}-${index}`} fill={item.color ?? DEFAULT_COLORS[index % DEFAULT_COLORS.length]} />
            ))}
          </Pie>
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}
