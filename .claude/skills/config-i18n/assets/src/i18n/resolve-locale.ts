export function resolveLocale(
  candidate: string | undefined,
  locales: readonly string[],
  defaultLocale: string,
): string {
  return candidate !== undefined && locales.includes(candidate) ? candidate : defaultLocale;
}
