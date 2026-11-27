import path from 'node:path';
import { listLocaleFiles, setMessageIfMissing } from '../../utils/message-files.mjs';

const ICON_RULES = [
  { icon: 'ShieldCheck', keywords: ['auth', 'permission', 'access', 'role', 'security'] },
  { icon: 'Users', keywords: ['user', 'member', 'people', 'team'] },
  { icon: 'Settings', keywords: ['setting', 'config', 'preference'] },
  { icon: 'FileText', keywords: ['report', 'document', 'file'] },
];

const DEFAULT_ICON = 'Boxes';

/** `'project-tasks'` -> `'Project Tasks'`. The label is a default; the agent translates it per locale. */
export function toMenuLabel(moduleName) {
  return moduleName
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ');
}

/** Lucide component name chosen by generic keyword rules; falls back to `Boxes`. */
export function resolveMenuIcon(moduleName) {
  const name = moduleName.toLowerCase();
  const rule = ICON_RULES.find(({ keywords }) => keywords.some((keyword) => name.includes(keyword)));
  return rule ? rule.icon : DEFAULT_ICON;
}

function parseSpecifiers(raw) {
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

// Index of the `]` closing the array opened at `openIndex`, skipping quoted strings; -1 when unbalanced.
function findMatchingBracket(source, openIndex) {
  if (source[openIndex] !== '[') return -1;
  let depth = 0;
  let quote = '';
  for (let i = openIndex; i < source.length; i += 1) {
    const ch = source[i];
    if (quote) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
    } else if (ch === '[') {
      depth += 1;
    } else if (ch === ']') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function ensureLucideIconImport(source, iconComponent) {
  // `[^{}]*` keeps the match inside a single import statement.
  const importRegex = /import\s*\{([^{}]*)\}\s*from\s*['"]lucide-react['"];/m;
  const match = source.match(importRegex);
  if (!match) {
    const importLine = `import { ${iconComponent} } from 'lucide-react';`;
    const firstImport = source.match(/^import .*$/m);
    if (!firstImport) return `${importLine}\n${source}`;
    const insertAt = firstImport.index + firstImport[0].length;
    return `${source.slice(0, insertAt)}\n${importLine}${source.slice(insertAt)}`;
  }

  const specifiers = new Set(parseSpecifiers(match[1]));
  if (specifiers.has(iconComponent)) return source;
  specifiers.add(iconComponent);
  const sorted = Array.from(specifiers).sort((a, b) => a.localeCompare(b));
  return source.replace(importRegex, `import { ${sorted.join(', ')} } from 'lucide-react';`);
}

/**
 * Appends the module to the first section of `NAVIGATION_SECTIONS` (labels are message keys).
 * Idempotent on `href`; structural problems come back as `risk` and leave the source untouched.
 */
export function addNavigationEntry(source, moduleName, icon) {
  const skipped = (risk) => ({ source, added: false, ...(risk ? { risk } : {}) });

  const navMatch = source.match(/const\s+NAVIGATION_SECTIONS\s*(?::[^=]*)?=\s*\[/m);
  if (!navMatch) return skipped('NAVIGATION_SECTIONS not found; menu registration skipped.');

  // The match ends exactly at the `[` opening the array (the `[` of the type annotation sits before `=`).
  const navOpen = navMatch.index + navMatch[0].length - 1;
  const navClose = findMatchingBracket(source, navOpen);
  if (navClose === -1) return skipped('Malformed NAVIGATION_SECTIONS; menu registration skipped.');

  const href = `/${moduleName}`;
  const escapedHref = href.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  if (new RegExp(`href:\\s*['"]${escapedHref}['"]`).test(source.slice(navOpen, navClose + 1))) {
    return skipped();
  }

  const itemsKey = source.indexOf('items', navOpen);
  if (itemsKey === -1 || itemsKey > navClose) {
    return skipped("No section with 'items' in NAVIGATION_SECTIONS; menu registration skipped.");
  }
  const itemsOpen = source.indexOf('[', itemsKey);
  const itemsClose = findMatchingBracket(source, itemsOpen);
  if (itemsOpen === -1 || itemsClose === -1 || itemsClose > navClose) {
    return skipped("Malformed 'items' array in NAVIGATION_SECTIONS; menu registration skipped.");
  }

  const newItem = `{ id: '${moduleName}', labelKey: 'navigation.items.${moduleName}', href: '${href}', icon: ${icon}, match: 'prefix' }`;
  const inner = source.slice(itemsOpen + 1, itemsClose).replace(/\s+$/, '');
  const needsComma = inner.trim().length > 0 && !inner.trim().endsWith(',');
  const rebuilt = `${inner}${needsComma ? ',' : ''}\n      ${newItem},\n    `;

  const updated = ensureLucideIconImport(
    source.slice(0, itemsOpen + 1) + rebuilt + source.slice(itemsClose),
    icon,
  );
  return { source: updated, added: true };
}

/** Dashboard component source; the title comes from the `navigation.items.<module>` message, never a literal. */
export function renderDashboardComponent(componentName, moduleName) {
  return `import { useTranslations } from 'next-intl';
import { EmptyDashboardState } from '@/shared/components/ui/empty-dashboard-state';

export function ${componentName}() {
  const t = useTranslations();

  return <EmptyDashboardState moduleName={t('navigation.items.${moduleName}')} />;
}
`;
}

/**
 * Adds `navigation.items.<module>` to every locale file where it is missing. The dashboard always
 * reads this key, so it is written whether or not the menu entry was added; no locale file is a risk.
 */
export async function writeNavigationMessages({ frontendDir, moduleName, logger }) {
  const messageKey = `navigation.items.${moduleName}`;
  const locales = await listLocaleFiles(frontendDir);
  if (locales.length === 0) {
    logger.risk(`No locale files in ${path.join(frontendDir, 'messages')}; add ${messageKey} to each one by hand`);
    return;
  }
  const changedFiles = [];
  for (const locale of locales) {
    const messagesPath = path.join(frontendDir, 'messages', `${locale}.json`);
    if (await setMessageIfMissing(messagesPath, messageKey, toMenuLabel(moduleName))) changedFiles.push(messagesPath);
  }
  if (changedFiles.length > 0) logger.ai(`review/translate ${messageKey} in ${changedFiles.join(', ')}`);
}
