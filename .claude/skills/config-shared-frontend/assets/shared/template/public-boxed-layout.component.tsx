type PublicBoxedLayoutProps = {
  children: React.ReactNode;
};

export function PublicBoxedLayout({ children }: PublicBoxedLayoutProps) {
  return (
    <main className="relative min-h-screen overflow-hidden bg-background text-foreground">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,color-mix(in_oklab,var(--primary)_22%,transparent),transparent_45%),radial-gradient(circle_at_bottom_right,color-mix(in_oklab,var(--muted)_60%,transparent),transparent_40%)]" />
      <div className="relative mx-auto flex min-h-screen w-full max-w-screen-2xl flex-col px-6 py-6 sm:py-8">
        {children}
      </div>
    </main>
  );
}
