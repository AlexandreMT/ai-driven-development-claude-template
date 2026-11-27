import { promises as fs } from 'node:fs';
import path from 'node:path';
import { loadSkillConfig } from './resolve-skill-config.mjs';

const REQUIRED_FIELDS = ['displayName', 'locales', 'defaultLocale', 'auth', 'theme'];
const ANSWER_FIELDS = ['displayName', 'slug', 'namespace', 'locales', 'defaultLocale', 'auth', 'theme'];
const LOCALE_PATTERN = /^[a-z]{2,3}(-[A-Z]{2})?$/;

export function deriveSlug(displayName) {
  const slug = String(displayName ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  if (!slug) {
    throw new Error(`Cannot derive a slug from "${displayName}"; pass one with --slug.`);
  }
  return slug;
}

export function normalizeLocale(input) {
  const [language, region, ...rest] = String(input ?? '').trim().replace(/_/g, '-').split('-');
  const normalized =
    rest.length === 0 && language !== undefined
      ? region === undefined
        ? language.toLowerCase()
        : `${language.toLowerCase()}-${region.toUpperCase()}`
      : '';
  if (!LOCALE_PATTERN.test(normalized)) {
    throw new Error(`Invalid locale "${input}"; use a code like en or pt-BR.`);
  }
  return normalized;
}

function isUnset(value) {
  return value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);
}

export function validateAnswers(input) {
  const missing = REQUIRED_FIELDS.filter((field) => isUnset(input[field]));
  const errors = [];

  const displayName = typeof input.displayName === 'string' ? input.displayName.trim() : input.displayName;
  if (!missing.includes('displayName') && (typeof displayName !== 'string' || !displayName)) {
    errors.push('displayName must be a non-empty string');
  }

  let slug = input.slug;
  if (isUnset(slug) && typeof displayName === 'string' && displayName) {
    try {
      slug = deriveSlug(displayName);
    } catch (error) {
      errors.push(error.message);
    }
  } else if (!isUnset(slug) && !/^[a-z0-9]+$/.test(slug)) {
    errors.push(`slug "${slug}" must match /^[a-z0-9]+$/`);
  }
  const namespace = isUnset(input.namespace) ? (slug ? `@${slug}` : undefined) : input.namespace;

  let locales = [];
  if (!missing.includes('locales')) {
    if (!Array.isArray(input.locales)) {
      errors.push('locales must be a list');
    } else {
      for (const raw of input.locales) {
        try {
          const locale = normalizeLocale(raw);
          if (!locales.includes(locale)) locales.push(locale);
        } catch (error) {
          errors.push(error.message);
        }
      }
    }
  }

  let defaultLocale;
  if (!missing.includes('defaultLocale')) {
    try {
      defaultLocale = normalizeLocale(input.defaultLocale);
      if (locales.length > 0 && !locales.includes(defaultLocale)) {
        errors.push(`defaultLocale "${defaultLocale}" is not in locales (${locales.join(', ')})`);
      }
    } catch (error) {
      errors.push(error.message);
    }
  }

  if (!missing.includes('auth') && input.auth !== 'jwt' && input.auth !== 'none') {
    errors.push(`auth must be "jwt" or "none" (got "${input.auth}")`);
  }

  let theme;
  if (!missing.includes('theme')) {
    const mode = input.theme?.mode;
    if (mode !== 'default' && mode !== 'source') {
      errors.push(`theme.mode must be "default" or "source" (got "${mode}")`);
    } else if (mode === 'source') {
      if (isUnset(input.theme.source)) errors.push('theme.source is required when theme.mode is "source"');
      else theme = { mode, source: input.theme.source };
    } else {
      theme = { mode };
    }
  }

  if (missing.length > 0 || errors.length > 0) {
    return { answers: null, missing, errors };
  }
  return {
    answers: { displayName, slug, namespace, locales, defaultLocale, auth: input.auth, theme },
    missing,
    errors,
  };
}

export async function readProjectAnswers(rootDir) {
  const { defaults } = await loadSkillConfig(rootDir);
  const answers = {};
  for (const field of ANSWER_FIELDS) {
    if (!isUnset(defaults[field])) answers[field] = defaults[field];
  }
  if (answers.slug === undefined && typeof answers.namespace === 'string' && answers.namespace.startsWith('@')) {
    answers.slug = answers.namespace.slice(1);
  }
  return answers;
}

export async function writeProjectAnswers(rootDir, answers) {
  const { configPaths, raw } = await loadSkillConfig(rootDir);
  const current = raw.repo && typeof raw.repo === 'object' ? raw.repo : {};
  const currentDefaults = current.defaults && typeof current.defaults === 'object' ? current.defaults : {};
  const { slug, ...storedAnswers } = answers;
  const next = {
    ...current,
    defaults: {
      ...currentDefaults,
      ...storedAnswers,
      namespace: `@${slug}`,
    },
  };
  await fs.mkdir(path.dirname(configPaths.repoConfigPath), { recursive: true });
  await fs.writeFile(configPaths.repoConfigPath, `${JSON.stringify(next, null, 2)}\n`);
}

export async function requireProjectAnswer(rootDir, field) {
  const answers = await readProjectAnswers(rootDir);
  if (isUnset(answers[field])) {
    throw new Error(`${field} is not set in .claude/skills/.env/skills.config.json; run /new-project`);
  }
  return answers[field];
}
