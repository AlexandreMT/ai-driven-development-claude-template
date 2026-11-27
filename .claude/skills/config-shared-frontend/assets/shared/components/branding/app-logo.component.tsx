import { Boxes, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@/shared/lib/class-name.util';

// ── Configuration ─────────────────────────────────────────────────────────────
// APP_NAME is written from the project display name; replace MarkIcon with the icon you want.
const APP_NAME = 'App';
const MarkIcon: LucideIcon = Boxes;

type LogoSize = 'sm' | 'md' | 'lg';

const markSizeClasses: Record<LogoSize, string> = {
  sm: 'size-7',
  md: 'size-9',
  lg: 'size-11',
};

const iconSizeClasses: Record<LogoSize, string> = {
  sm: 'size-4',
  md: 'size-5',
  lg: 'size-6',
};

const textSizeClasses: Record<LogoSize, string> = {
  sm: 'text-base',
  md: 'text-xl',
  lg: 'text-2xl',
};

const gapClasses: Record<LogoSize, string> = {
  sm: 'gap-2',
  md: 'gap-2.5',
  lg: 'gap-3',
};

// ── Types ─────────────────────────────────────────────────────────────────────

type AppLogoMarkProps = {
  size?: LogoSize;
  className?: string;
  priority?: boolean;
};

type AppWordmarkProps = {
  size?: LogoSize;
  className?: string;
};

type AppLogoProps = {
  size?: LogoSize;
  className?: string;
  markClassName?: string;
  textClassName?: string;
  showMark?: boolean;
  showText?: boolean;
  withText?: boolean;
  priority?: boolean;
};

// ── Components ───────────────────────────────────────────────────────────────

export function AppLogoMark({ size = 'md', className }: AppLogoMarkProps) {
  const t = useTranslations();

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground',
        markSizeClasses[size],
        className,
      )}
      aria-label={t('components.appLogo.label', { name: APP_NAME })}
      role="img"
    >
      <MarkIcon className={iconSizeClasses[size]} strokeWidth={1.5} aria-hidden />
    </span>
  );
}

export function AppWordmark({ size = 'md', className }: AppWordmarkProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center font-black leading-none normal-case tracking-normal',
        textSizeClasses[size],
        className,
      )}
    >
      {APP_NAME}
    </span>
  );
}

export function AppLogo({
  size = 'md',
  className,
  markClassName,
  textClassName,
  showMark = true,
  showText,
  withText = true,
  priority = false,
}: AppLogoProps) {
  const shouldShowText = showText ?? withText;

  return (
    <span className={cn('inline-flex items-center', gapClasses[size], className)}>
      {showMark ? <AppLogoMark size={size} className={markClassName} priority={priority} /> : null}
      {shouldShowText ? <AppWordmark size={size} className={textClassName} /> : null}
    </span>
  );
}
