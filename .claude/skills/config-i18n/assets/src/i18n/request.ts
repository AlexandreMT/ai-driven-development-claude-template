import { cookies } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';
import { DEFAULT_LOCALE, LOCALE_COOKIE, LOCALES, type AppLocale } from './locales';
import { MESSAGES } from './messages';
import { resolveLocale } from './resolve-locale';

export default getRequestConfig(async () => {
  const cookieStore = await cookies();
  const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE)?.value, LOCALES, DEFAULT_LOCALE) as AppLocale;

  return { locale, messages: MESSAGES[locale] };
});
