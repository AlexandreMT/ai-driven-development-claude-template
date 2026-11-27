import type { ReactNode } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/components/ui/card';
import { cn } from '@/shared/lib/class-name.util';

type MetricCardProps = {
  title: ReactNode;
  subtitle?: ReactNode;
  value: ReactNode;
  icon?: ReactNode;
  iconColorClassName?: string;
  className?: string;
  overlayClassName?: string;
  headerClassName?: string;
  contentClassName?: string;
  titleClassName?: string;
  subtitleClassName?: string;
  valueClassName?: string;
  iconContainerClassName?: string;
};

export function MetricCard({
  title,
  subtitle,
  value,
  icon,
  iconColorClassName,
  className,
  overlayClassName,
  headerClassName,
  contentClassName,
  titleClassName,
  subtitleClassName,
  valueClassName,
  iconContainerClassName,
}: MetricCardProps) {
  return (
    <Card
      className={cn(
        'relative overflow-hidden border border-border bg-linear-to-br from-card via-card/95 to-muted/45 inset-shadow-2xs inset-shadow-foreground/7',
        className,
      )}
    >
      <div
        className={cn(
          'pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_120%_120%,color-mix(in_oklab,var(--primary)_12%,transparent),transparent_52%)]',
          overlayClassName,
        )}
      />

      <CardHeader className={cn('relative space-y-0 pb-0.5', headerClassName)}>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-1">
            <CardTitle className={cn('truncate text-[15px] font-semibold text-foreground', titleClassName)}>
              {title}
            </CardTitle>
            {subtitle ? (
              <p className={cn('truncate text-xs leading-snug text-muted-foreground', subtitleClassName)}>{subtitle}</p>
            ) : null}
          </div>

          {icon ? (
            <span
              className={cn(
                'shrink-0 rounded-xl border border-border bg-muted/40 p-3 text-muted-foreground [&_svg]:size-7',
                iconColorClassName,
                iconContainerClassName,
              )}
            >
              {icon}
            </span>
          ) : null}
        </div>
      </CardHeader>

      <CardContent className={cn('relative -mt-3', contentClassName)}>
        <p className={cn('text-2xl md:text-3xl font-black tracking-tight text-foreground', valueClassName)}>{value}</p>
      </CardContent>
    </Card>
  );
}
