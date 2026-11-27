import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveLocale } from '../assets/src/i18n/resolve-locale.ts';

test('falls back to the default for unknown, empty or removed locales', () => {
  assert.equal(resolveLocale('en', ['pt-BR', 'en'], 'pt-BR'), 'en');
  assert.equal(resolveLocale('es', ['pt-BR', 'en'], 'pt-BR'), 'pt-BR');
  assert.equal(resolveLocale(undefined, ['pt-BR'], 'pt-BR'), 'pt-BR');
  assert.equal(resolveLocale('', ['en'], 'en'), 'en');
});
