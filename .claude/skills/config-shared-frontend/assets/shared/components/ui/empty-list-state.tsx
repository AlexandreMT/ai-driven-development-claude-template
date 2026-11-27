import Image from 'next/image';
import { useTranslations } from 'next-intl';

type EmptyListStateProps = {
  title: string;
  subtitle: string;
  imageAlt?: string;
};

export function EmptyListState({ title, subtitle, imageAlt }: EmptyListStateProps) {
  const t = useTranslations();

  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <div className="w-full max-w-4xl">
        <Image
          src="/illustrations/empty-list-dark.svg"
          alt={imageAlt ?? t('components.emptyListState.imageAlt')}
          width={1200}
          height={700}
          priority
          className="mx-auto h-auto w-full max-w-2xl object-contain"
        />
      </div>

      <div className="space-y-1">
        <h3 className="bg-gradient-to-r from-foreground via-foreground/80 to-muted-foreground bg-clip-text text-xl font-black text-transparent md:text-2xl">
          {title}
        </h3>
        <p className="text-sm text-muted-foreground md:text-base">{subtitle}</p>
      </div>
    </div>
  );
}
