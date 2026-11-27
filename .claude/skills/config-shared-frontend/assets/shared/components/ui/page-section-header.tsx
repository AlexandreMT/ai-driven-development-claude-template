import type { ReactNode } from 'react';
import { Badge } from '@/shared/components/ui/badge';
import { cn } from '@/shared/lib/class-name.util';

type PageSectionHeaderProps = {
  badge: ReactNode;
  title: string;
  subtitle?: string;
  aside?: ReactNode;
  className?: string;
  contentClassName?: string;
  titleClassName?: string;
  subtitleClassName?: string;
};

export function PageSectionHeader({
  badge,
  title,
  subtitle,
  aside,
  className,
  contentClassName,
  titleClassName,
  subtitleClassName,
}: PageSectionHeaderProps) {
  return (
    <header className={cn('space-y-2', className)}>
      <Badge variant="secondary" className="px-2.5 py-1 text-[13px] font-semibold">
        {badge}
      </Badge>

      <div
        className={cn(
          aside ? 'flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between' : 'space-y-1',
          contentClassName,
        )}
      >
        <div className="space-y-1 flex flex-col">
          <h2
            className={cn(
              'inline-block w-fit self-start bg-linear-to-r from-foreground to-muted-foreground bg-clip-text text-2xl font-bold tracking-tight text-transparent',
              titleClassName,
            )}
          >
            {title}
          </h2>

          {subtitle ? <p className={cn('text-muted-foreground text-sm', subtitleClassName)}>{subtitle}</p> : null}
        </div>

        {aside ? <div className="shrink-0">{aside}</div> : null}
      </div>
    </header>
  );
}
