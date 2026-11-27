import { promises as fs } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { BACKEND_PACKAGES, ROOT_DEV_PACKAGES, SCAFFOLDED_PACKAGES } from '../config-project/scripts/project-dependencies.mjs';
import { DEV_DEPENDENCIES as SHARED_DEV_DEPENDENCIES } from '../config-shared-package/scripts/apply.mjs';
import { FRONTEND_UI_PACKAGES } from '../config-shared-frontend/scripts/apply.mjs';
import { I18N_PACKAGES } from '../config-i18n/scripts/apply.mjs';
import { MODULE_TEST_DEPENDENCIES } from '../config-new-module/scripts/module-test-dependencies.mjs';
import { compareVersions, isStableVersion, latestStableVersion, npmView } from './npm-versions.mjs';

// /new-project resolves the latest stable release of every package the kit installs, checks each
// one's peerDependencies against the others, and lets the user decide each conflict. The decided
// table is the only source of versions for the kit's installs (`decidedSpec`).

const require = createRequire(import.meta.url);
const { databasePackages } = require('../config-prisma/scripts/init-prisma-backend.js');
const { requiredBackendDependencies, requiredBackendDevDependencies } = require('../config-shared-backend/scripts/apply.js');

export const VERSION_CHECK_PATH = '.claude/skills/.env/version-check.json';
const VIEW_CONCURRENCY = 8;
const ANY_RANGE = new Set(['', '*', 'x', 'X']);

// Every package the kit ends up with for these answers, the scaffolders' included.
export function planPackageSet(answers) {
  const names = [
    ...ROOT_DEV_PACKAGES,
    ...BACKEND_PACKAGES,
    ...SCAFFOLDED_PACKAGES.frontend,
    ...SCAFFOLDED_PACKAGES.backend,
    ...SHARED_DEV_DEPENDENCIES,
    ...databasePackages().dependencies,
    ...databasePackages().devDependencies,
    ...requiredBackendDependencies(answers.auth),
    ...requiredBackendDevDependencies(answers.auth),
    ...FRONTEND_UI_PACKAGES,
    ...I18N_PACKAGES,
    ...MODULE_TEST_DEPENDENCIES,
  ];
  return [...new Set(names)];
}

// Packages released together that must share one version.
export function planVersionGroups() {
  return [databasePackages().prisma];
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

const newest = (versions) => versions.filter(isStableVersion).sort(compareVersions).at(-1);

export async function checkVersions(names, { view = npmView, groups = [] } = {}) {
  const set = [...new Set(names)];
  const groupOf = new Map();
  for (const group of groups) {
    const members = group.filter((name) => set.includes(name));
    for (const name of members) groupOf.set(name, members);
  }
  const together = (name, version) => Object.fromEntries((groupOf.get(name) ?? [name]).map((member) => [member, version]));

  // `npm view <name>@<range> version` lists the versions npm matches; one call per range.
  const matches = new Map();
  const matching = (name, range) => {
    const key = `${name}@${range}`;
    if (!matches.has(key)) matches.set(key, view(key, 'version').then((found) => [found ?? []].flat()));
    return matches.get(key);
  };
  const accepts = async (name, range, version) => ANY_RANGE.has(range.trim()) || (await matching(name, range)).includes(version);

  const latest = Object.fromEntries(
    await mapLimit(set, VIEW_CONCURRENCY, async (name) => [name, await latestStableVersion(name, { view })]),
  );
  // A group takes the lowest of its members' latest releases, so every member has it.
  const resolved = Object.fromEntries(
    set.map((name) => [name, (groupOf.get(name) ?? [name]).map((member) => latest[member]).sort(compareVersions)[0]]),
  );
  const peers = Object.fromEntries(
    await mapLimit(set, VIEW_CONCURRENCY, async (name) => [name, (await view(`${name}@${resolved[name]}`, 'peerDependencies')) ?? {}]),
  );

  const found = [];
  for (const name of set) {
    for (const [peer, peerRange] of Object.entries(peers[name])) {
      if (peer === name || !set.includes(peer) || groupOf.get(name)?.includes(peer)) continue;
      if (await accepts(peer, peerRange, resolved[peer])) continue;
      found.push({ name, peer, peerRange });
    }
  }

  const conflicts = await mapLimit(found, VIEW_CONCURRENCY, async ({ name, peer, peerRange }) => {
    const version = resolved[name];
    const peerLatest = resolved[peer];
    const options = [];

    const peerVersion = newest(await matching(peer, peerRange));
    if (peerVersion) {
      options.push({
        id: 'peer-compatible',
        label: `Keep ${name} ${version} and use ${peer} ${peerVersion}, the newest ${peer} inside "${peerRange}"`,
        changes: together(peer, peerVersion),
      });
    }

    const older = [(await view(`${name}@<${version}`, ['version', 'peerDependencies'])) ?? []]
      .flat()
      .map((entry) => (typeof entry === 'string' ? { version: entry } : entry))
      .filter((entry) => isStableVersion(entry.version))
      .sort((a, b) => compareVersions(b.version, a.version));
    for (const entry of older) {
      const range = entry.peerDependencies?.[peer];
      if (range && (await accepts(peer, range, peerLatest))) {
        options.push({
          id: 'dependent-compatible',
          label: `Keep ${peer} ${peerLatest} and use ${name} ${entry.version}, the newest ${name} that accepts it`,
          changes: together(name, entry.version),
        });
        break;
      }
    }

    options.push({
      id: 'force-latest',
      label: `Keep ${name} ${version} and ${peer} ${peerLatest} anyway; the install or the build may fail`,
      changes: {},
    });
    return { package: name, version, peer, peerRange, peerLatest, options };
  });

  return { resolved, conflicts };
}

export const conflictKey = (conflict) => `${conflict.package}>${conflict.peer}`;

// `resolved` with the changes of every chosen option applied, in conflict order.
export function decideVersions({ resolved, conflicts, decisions }) {
  const decided = { ...resolved };
  for (const conflict of conflicts) {
    const option = conflict.options.find((candidate) => candidate.id === decisions[conflictKey(conflict)]);
    if (option) Object.assign(decided, option.changes);
  }
  return decided;
}

export function undecidedConflicts(state) {
  return state.conflicts.filter((conflict) => !conflict.options.some((option) => option.id === state.decisions[conflictKey(conflict)]));
}

export function recordDecisions(state, decisions) {
  for (const [key, optionId] of Object.entries(decisions)) {
    const conflict = state.conflicts.find((candidate) => conflictKey(candidate) === key);
    if (!conflict) {
      const known = state.conflicts.map(conflictKey).join(', ') || 'none';
      throw new Error(`no version conflict "${key}" (conflicts: ${known})`);
    }
    if (!conflict.options.some((option) => option.id === optionId)) {
      throw new Error(`"${optionId}" is not an option for ${key} (options: ${conflict.options.map((option) => option.id).join(', ')})`);
    }
  }
  const next = { ...state, decisions: { ...state.decisions, ...decisions } };
  return { ...next, decided: decideVersions(next) };
}

// `name  version  (latest X)` for every package the decided table keeps below its latest release.
export function versionTable(state) {
  const rows = Object.keys(state.decided)
    .filter((name) => state.decided[name] !== state.resolved[name])
    .sort()
    .map((name) => [name, state.decided[name], `(latest ${state.resolved[name]})`]);
  const widths = [0, 1].map((column) => Math.max(0, ...rows.map((row) => row[column].length)));
  return rows.map(([name, version, latest]) => `${name.padEnd(widths[0])}  ${version.padEnd(widths[1])}  ${latest}`);
}

export async function readVersionCheck(rootDir) {
  try {
    return JSON.parse(await fs.readFile(path.join(rootDir, VERSION_CHECK_PATH), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error(`Cannot read ${VERSION_CHECK_PATH}: ${error.message}`);
  }
}

export async function writeVersionCheck(rootDir, state) {
  const file = path.join(rootDir, VERSION_CHECK_PATH);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temp, `${JSON.stringify(state, null, 2)}\n`);
  await fs.rename(temp, file);
}

// The recorded table is kept, so a resumed bootstrap installs what the user approved. The check
// runs again only when there is no table, or the answers now need packages it does not cover;
// decisions that still match a conflict are kept.
export async function ensureVersionCheck({ rootDir, names, groups = [], view = npmView, now = () => new Date().toISOString() }) {
  const recorded = await readVersionCheck(rootDir);
  if (recorded && names.every((name) => name in recorded.resolved)) return recorded;

  const { resolved, conflicts } = await checkVersions(names, { view, groups });
  const keys = new Map(conflicts.map((conflict) => [conflictKey(conflict), conflict]));
  const decisions = Object.fromEntries(
    Object.entries(recorded?.decisions ?? {}).filter(([key, optionId]) => keys.get(key)?.options.some((option) => option.id === optionId)),
  );
  const state = { checkedAt: now(), resolved, conflicts, decisions };
  const complete = { ...state, decided: decideVersions(state) };
  await writeVersionCheck(rootDir, complete);
  return complete;
}

// `name@<decided version>` for an install; never a guess.
export async function decidedSpecs(rootDir, names) {
  const state = await readVersionCheck(rootDir);
  return names.map((name) => {
    const version = state?.decided?.[name];
    if (!version) throw new Error(`${name} has no decided version; run /new-project`);
    return `${name}@${version}`;
  });
}

export async function decidedSpec(rootDir, name) {
  return (await decidedSpecs(rootDir, [name]))[0];
}
