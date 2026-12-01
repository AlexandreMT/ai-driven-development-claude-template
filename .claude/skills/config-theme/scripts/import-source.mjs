#!/usr/bin/env node
// Copies a local style source (a folder or an image file) into .docs/design-system/<name> and
// stores that project-relative path as theme.source, so the project keeps the material its
// theme came from. The original stays where it is. The source path is read from the stored
// answers, never from the command line, so free text never passes through a shell.
import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadSkillConfig } from '../../utils/resolve-skill-config.mjs';

export const DESIGN_SYSTEM_DIR = '.docs/design-system';
// Never copied: installs, VCS data and Finder metadata.
const SKIPPED_NAMES = new Set(['node_modules', '.git', '.DS_Store']);

const toPosix = (value) => value.split(path.sep).join('/');

// True when `child` is `parent` itself or somewhere below it.
const isWithin = (parent, child) => {
  const relative = path.relative(parent, child);
  return !relative.startsWith('..') && !path.isAbsolute(relative);
};

// { status: 'imported' | 'already' | 'skipped', source, reason? }
export async function importStyleSource({ rootDir }) {
  const { configPaths, raw } = await loadSkillConfig(rootDir);
  const repo = raw.repo && typeof raw.repo === 'object' ? raw.repo : {};
  const theme = repo.defaults?.theme;
  if (theme?.mode !== 'source' || typeof theme.source !== 'string' || !theme.source.trim()) {
    return { status: 'skipped', reason: 'the theme answer is not a source' };
  }
  const source = theme.source.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(source)) {
    return { status: 'skipped', source, reason: 'the source is a URL, not a local file or folder' };
  }
  const resolved = path.resolve(rootDir, source);
  if (!existsSync(resolved)) {
    return { status: 'skipped', source, reason: 'the source is not a local file or folder' };
  }

  const designDir = path.join(rootDir, DESIGN_SYSTEM_DIR);
  let target;
  if (isWithin(designDir, resolved)) {
    target = resolved;
  } else if (isWithin(resolved, designDir)) {
    throw new Error(`${source} holds ${DESIGN_SYSTEM_DIR}, so it cannot be copied into it; point theme.source at the folder or file that has the style`);
  } else {
    target = path.join(designDir, path.basename(resolved));
    if (existsSync(target)) {
      throw new Error(`${toPosix(path.relative(rootDir, target))} already exists; move it aside or point theme.source at it`);
    }
    await fs.mkdir(designDir, { recursive: true });
    await fs.cp(resolved, target, {
      recursive: true,
      errorOnExist: true,
      force: false,
      filter: (file) => !SKIPPED_NAMES.has(path.basename(file)),
    });
  }

  const relative = toPosix(path.relative(rootDir, target));
  const status = target === resolved ? 'already' : 'imported';
  if (relative !== source) {
    const next = { ...repo, defaults: { ...repo.defaults, theme: { ...theme, source: relative } } };
    await fs.writeFile(configPaths.repoConfigPath, `${JSON.stringify(next, null, 2)}\n`);
  }
  return { status, source: relative };
}

async function main() {
  const result = await importStyleSource({ rootDir: process.cwd() });
  if (result.status === 'skipped') console.log(`[config-theme] nothing to import: ${result.reason}`);
  else if (result.status === 'already') console.log(`[config-theme] the style source is already in the project: ${result.source}`);
  else console.log(`[config-theme] style source copied to ${result.source}; theme.source now points there`);
  console.log(`SOURCE ${result.source ?? ''}`.trimEnd());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.log(`ERROR ${error.message}`);
    process.exit(1);
  });
}
