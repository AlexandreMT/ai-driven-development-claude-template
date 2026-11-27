'use client';

import type { ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { cn } from '@/shared/lib/class-name.util';

type ChartValue = string | number | null | undefined;
type ChartDatum = object;

type ComposedBarLineChartProps<TData extends ChartDatum> = {
  data: TData[];
  xKey: keyof TData & string;
  barKey: keyof TData & string;
  lineKey: keyof TData & string;
  barLabel?: string;
  lineLabel?: string;
  barColor?: string;
  lineColor?: string;
  height?: number;
  className?: string;
  emptyState?: ReactNode;
  xAxisTickFormatter?: (value: ChartValue) => string;
  tooltipLabelFormatter?: (value: ChartValue) => string;
  valueFormatter?: (value: number, dataKey: string) => string;
};

function ChartEmptyState() {
  const t = useTranslations();

  return (
    <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-border bg-muted/40 text-sm text-muted-foreground">
      {t('components.chart.empty')}
    </div>
  );
}

export function ComposedBarLineChart<TData extends ChartDatum>({
  data,
  xKey,
  barKey,
  lineKey,
  barLabel,
  lineLabel,
  barColor = 'var(--chart-1)',
  lineColor = 'var(--chart-2)',
  height = 320,
  className,
  emptyState = <ChartEmptyState />,
  xAxisTickFormatter,
  tooltipLabelFormatter,
  valueFormatter,
}: ComposedBarLineChartProps<TData>) {
  const t = useTranslations();
  const locale = useLocale();
  const formatValue = (value: number, dataKey: string) => {
    if (valueFormatter) {
      return valueFormatter(value, dataKey);
    }

    return new Intl.NumberFormat(locale).format(value);
  };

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
        <ComposedChart data={data} margin={{ top: 8, right: 8, left: 4, bottom: 4 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
          <XAxis
            axisLine={false}
            dataKey={xKey as string}
            minTickGap={24}
            tickLine={false}
            tickMargin={10}
            tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
            tickFormatter={xAxisTickFormatter ? (value) => xAxisTickFormatter(value as ChartValue) : undefined}
          />
          <YAxis
            axisLine={false}
            tickLine={false}
            tickMargin={10}
            tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
            tickFormatter={(value: number) => formatValue(value, '')}
            width={80}
          />
          <Tooltip
            contentStyle={{
              border: '1px solid var(--border)',
              borderRadius: '16px',
              backgroundColor: 'var(--popover)',
              color: 'var(--popover-foreground)',
            }}
            wrapperClassName="shadow-xl"
            cursor={{ fill: 'var(--muted)', fillOpacity: 0.4 }}
            formatter={(value, name) => {
              const numericValue = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : 0;

              return [formatValue(Number.isFinite(numericValue) ? numericValue : 0, String(name)), String(name)];
            }}
            labelFormatter={(value) =>
              tooltipLabelFormatter ? tooltipLabelFormatter(value as ChartValue) : String(value)
            }
            wrapperStyle={{ outline: 'none' }}
          />
          <Legend
            verticalAlign="top"
            height={32}
            wrapperStyle={{ fontSize: '12px', color: 'var(--muted-foreground)' }}
          />
          <Bar dataKey={barKey as string} fill={barColor} name={barLabel ?? t('components.chart.bars')} radius={[10, 10, 4, 4]} maxBarSize={40} />
          <Line
            dataKey={lineKey as string}
            dot={{ r: 4, fill: lineColor, strokeWidth: 0 }}
            activeDot={{ r: 5, fill: lineColor, strokeWidth: 0 }}
            name={lineLabel ?? t('components.chart.line')}
            stroke={lineColor}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={3}
            type="monotone"
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
