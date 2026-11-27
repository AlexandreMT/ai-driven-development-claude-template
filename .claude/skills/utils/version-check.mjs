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
// A skill script that stops for a version decision exits with this code; the bootstrap reports it
// as `DECISION <stepId>` (exit 4 as well).
export const DECISION_EXIT_CODE = 4;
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

// `npm view <name>@<range> version` lists the versions npm matches; one call per range.
function rangeEvaluator(view) {
  const matches = new Map();
  const matching = (name, range) => {
    const key = `${name}@${range}`;
    if (!matches.has(key)) matches.set(key, view(key, 'version').then((found) => [found ?? []].flat()));
    return matches.get(key);
  };
  const accepts = async (name, range, version) => ANY_RANGE.has(range.trim()) || (await matching(name, range)).includes(version);
  return { matching, accepts };
}

function groupIndex(set, groups) {
  const groupOf = new Map();
  for (const group of groups) {
    const members = group.filter((name) => set.includes(name));
    for (const name of members) groupOf.set(name, members);
  }
  return groupOf;
}

// `name` at `version` declares `peer` in `peerRange`, which rejects `peerVersion`. The options keep
// one side and move the other, or keep both; `ceiling` is the newest release `name` may take.
async function peerConflict({ view, ranges, together }, { name, version, peer, peerRange, peerVersion, ceiling }) {
  const options = [];

  const compatiblePeer = newest(await ranges.matching(peer, peerRange));
  if (compatiblePeer) {
    options.push({
      id: 'peer-compatible',
      label: `Keep ${name} ${version} and use ${peer} ${compatiblePeer}, the newest ${peer} inside "${peerRange}"`,
      changes: together(peer, compatiblePeer),
    });
  }

  const releases = [(await view(`${name}@<=${ceiling}`, ['version', 'peerDependencies'])) ?? []]
    .flat()
    .map((entry) => (typeof entry === 'string' ? { version: entry } : entry))
    .filter((entry) => isStableVersion(entry.version) && entry.version !== version)
    .sort((a, b) => compareVersions(b.version, a.version));
  for (const entry of releases) {
    const range = entry.peerDependencies?.[peer];
    if (range && (await ranges.accepts(peer, range, peerVersion))) {
      options.push({
        id: 'dependent-compatible',
        label: `Keep ${peer} ${peerVersion} and use ${name} ${entry.version}, the newest ${name} that accepts it`,
        changes: together(name, entry.version),
      });
      break;
    }
  }

  options.push({
    id: 'force-latest',
    label: `Keep ${name} ${version} and ${peer} ${peerVersion} anyway; the install or the build may fail`,
    changes: {},
  });
  return { kind: 'peer', package: name, version, peer, peerRange, peerLatest: peerVersion, options };
}

// Every pair where a package's peer range rejects the version its peer has in `versions`.
// `involves` limits the check to pairs where one side is in it.
async function findPeerConflicts(context, { set, versions, peers, ceilings, groupOf, involves }) {
  const found = [];
  for (const name of set) {
    for (const [peer, peerRange] of Object.entries(peers[name] ?? {})) {
      if (peer === name || !set.includes(peer) || groupOf.get(name)?.includes(peer)) continue;
      if (involves && !involves.includes(name) && !involves.includes(peer)) continue;
      if (await context.ranges.accepts(peer, peerRange, versions[peer])) continue;
      found.push({ name, version: versions[name], peer, peerRange, peerVersion: versions[peer], ceiling: ceilings[name] });
    }
  }
  return mapLimit(found, VIEW_CONCURRENCY, (pair) => peerConflict(context, pair));
}

function checkContext(view, set, groups) {
  const groupOf = groupIndex(set, groups);
  const together = (name, version) => Object.fromEntries((groupOf.get(name) ?? [name]).map((member) => [member, version]));
  return { view, ranges: rangeEvaluator(view), together, groupOf };
}

const peersAt = (view, names, versions) =>
  mapLimit(names, VIEW_CONCURRENCY, async (name) => [name, (await view(`${name}@${versions[name]}`, 'peerDependencies')) ?? {}]);

export async function checkVersions(names, { view = npmView, groups = [] } = {}) {
  const set = [...new Set(names)];
  const context = checkContext(view, set, groups);
  const latest = Object.fromEntries(
    await mapLimit(set, VIEW_CONCURRENCY, async (name) => [name, await latestStableVersion(name, { view })]),
  );
  // A group takes the lowest of its members' latest releases, so every member has it.
  const resolved = Object.fromEntries(
    set.map((name) => [name, (context.groupOf.get(name) ?? [name]).map((member) => latest[member]).sort(compareVersions)[0]]),
  );
  const peers = Object.fromEntries(await peersAt(view, set, resolved));
  const conflicts = await findPeerConflicts(context, { set, versions: resolved, peers, ceilings: resolved, groupOf: context.groupOf });
  return { resolved, peers, conflicts };
}

// The decided table changed since its last check: check the peers of the packages whose versions
// changed again. A new conflict joins the list undecided; one already recorded for the same
// versions keeps its decision.
export async function recheckDecided(state, { view = npmView, groups = [] } = {}) {
  const set = Object.keys(state.decided);
  const changed = set.filter((name) => state.decided[name] !== state.verified?.[name]);
  const context = checkContext(view, set, groups);
  const stale = set.filter((name) => changed.includes(name) || !state.peers?.[name]);
  const peers = { ...state.peers, ...Object.fromEntries(await peersAt(view, stale, state.decided)) };
  const found = await findPeerConflicts(context, {
    set,
    versions: state.decided,
    peers,
    ceilings: state.resolved,
    groupOf: context.groupOf,
    involves: changed,
  });

  const conflicts = [...state.conflicts];
  const decisions = { ...state.decisions };
  for (const conflict of found) {
    const index = conflicts.findIndex((recorded) => conflictKey(recorded) === conflictKey(conflict));
    if (index === -1) conflicts.push(conflict);
    else if (conflicts[index].version !== conflict.version || conflicts[index].peerLatest !== conflict.peerLatest) {
      conflicts[index] = conflict;
      delete decisions[conflictKey(conflict)];
    }
  }
  const next = { ...state, peers, conflicts, decisions };
  const decided = decideVersions(next);
  return { ...next, decided, verified: undecidedConflicts(next).length === 0 && sameTable(decided, state.decided) ? decided : state.verified };
}

const sameTable = (a = {}, b = {}) => Object.keys({ ...a, ...b }).every((name) => a[name] === b[name]);

// A package a scaffolder declared in a workspace, whose range rejects the decided version. The
// workspace keeps the template's range unless the user chooses to align it.
export async function findScaffoldConflicts(workspaces, decided, { view = npmView } = {}) {
  const ranges = rangeEvaluator(view);
  const conflicts = [];
  for (const { workspace, pkg } of workspaces) {
    for (const group of ['dependencies', 'devDependencies']) {
      for (const [name, declaredRange] of Object.entries(pkg[group] ?? {})) {
        if (!decided[name] || (await ranges.accepts(name, declaredRange, decided[name]))) continue;
        conflicts.push({
          kind: 'scaffold',
          workspace,
          package: name,
          declaredRange,
          decided: decided[name],
          options: [
            {
              id: 'keep-scaffold',
              label: `Keep ${name} "${declaredRange}" in ${workspace}, the range its template was published with`,
              changes: {},
            },
            {
              id: 'align',
              label: `Install ${name} ${decided[name]} in ${workspace}; the template may not build with it`,
              changes: {},
            },
          ],
        });
      }
    }
  }
  return conflicts;
}

// Adds the conflicts whose key is not recorded yet.
export function mergeConflicts(state, found) {
  const known = new Set(state.conflicts.map(conflictKey));
  const added = found.filter((conflict) => !known.has(conflictKey(conflict)));
  return added.length === 0 ? state : { ...state, conflicts: [...state.conflicts, ...added] };
}

// `<package>><peer>` for a peer conflict, `<workspace>:<package>` for a scaffold one.
export const conflictKey = (conflict) =>
  conflict.kind === 'scaffold' ? `${conflict.workspace}:${conflict.package}` : `${conflict.package}>${conflict.peer}`;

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
// decisions that still match a conflict are kept. Once every conflict is decided, the versions
// the decisions changed are checked again, until that finds nothing new.
export async function ensureVersionCheck({ rootDir, names, groups = [], view = npmView, now = () => new Date().toISOString() }) {
  const recorded = await readVersionCheck(rootDir);
  let state = recorded;
  if (!recorded || !names.every((name) => name in recorded.resolved)) {
    const { resolved, peers, conflicts } = await checkVersions(names, { view, groups });
    const keys = new Map(conflicts.map((conflict) => [conflictKey(conflict), conflict]));
    const decisions = Object.fromEntries(
      Object.entries(recorded?.decisions ?? {}).filter(([key, optionId]) => keys.get(key)?.options.some((option) => option.id === optionId)),
    );
    const checked = { checkedAt: now(), resolved, peers, conflicts, decisions, verified: resolved };
    state = { ...checked, decided: decideVersions(checked) };
  }
  while (undecidedConflicts(state).length === 0 && !sameTable(state.decided, state.verified)) {
    state = await recheckDecided(state, { view, groups });
  }
  if (state !== recorded) await writeVersionCheck(rootDir, state);
  return state;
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

async function readJsonIfExists(file) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error(`Cannot read ${file}: ${error.message}`);
  }
}

// The root package.json and every workspace's (`<dir>/*` patterns), root first.
async function projectManifests(rootDir) {
  const root = await readJsonIfExists(path.join(rootDir, 'package.json'));
  if (!root) return [];
  const manifests = [root];
  for (const pattern of root.workspaces ?? []) {
    if (!pattern.endsWith('/*')) continue;
    const dir = path.join(rootDir, pattern.slice(0, -2));
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries.filter((item) => item.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
      const pkg = await readJsonIfExists(path.join(dir, entry.name, 'package.json'));
      if (pkg) manifests.push(pkg);
    }
  }
  return manifests;
}

async function declaredRange(rootDir, name) {
  for (const pkg of await projectManifests(rootDir)) {
    const range = pkg.dependencies?.[name] ?? pkg.devDependencies?.[name];
    if (range) return range;
  }
  return undefined;
}

// For a package added after the bootstrap: the range the project already declares for it, else
// the decided table, else the standard failure.
export async function projectRange(rootDir, name) {
  const range = await declaredRange(rootDir, name);
  if (range) return range;
  return `^${(await decidedSpec(rootDir, name)).slice(name.length + 1)}`;
}

export async function projectSpec(rootDir, name) {
  const range = await declaredRange(rootDir, name);
  return range ? `${name}@${range}` : decidedSpec(rootDir, name);
}
