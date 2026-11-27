import Image from 'next/image';
import { useTranslations } from 'next-intl';

type EmptyDashboardStateProps = {
  moduleName?: string;
};

export function EmptyDashboardState({ moduleName }: EmptyDashboardStateProps) {
  const normalizedModuleName = moduleName?.trim();
  const t = useTranslations();

  return (
    <section className="flex min-h-[calc(100vh-9rem)] w-full items-center justify-center">
      <article className="w-full max-w-5xl bg-transparent p-2 md:p-4">
        <div className="mb-3 text-center md:mb-4">
          <h1 className="text-2xl font-black tracking-tight text-foreground md:text-4xl">
            {normalizedModuleName
              ? t.rich('components.emptyDashboardState.moduleTitle', {
                  name: normalizedModuleName,
                  highlight: (chunks) => (
                    <span className="bg-gradient-to-r from-foreground via-foreground/80 to-muted-foreground bg-clip-text text-transparent">
                      {chunks}
                    </span>
                  ),
                })
              : t('components.emptyDashboardState.emptyTitle')}
          </h1>
          <p className="text-sm text-muted-foreground md:text-base">
            {t('components.emptyDashboardState.description')}
          </p>
        </div>

        <div className="mx-auto w-full max-w-270">
          <Image
            src="/illustrations/empty-dashboard-dark.svg"
            alt={t('components.emptyDashboardState.imageAlt')}
            width={1600}
            height={1000}
            priority
            className="mx-auto h-auto max-h-[56vh] w-full object-contain"
          />
        </div>
      </article>
    </section>
  );
}
