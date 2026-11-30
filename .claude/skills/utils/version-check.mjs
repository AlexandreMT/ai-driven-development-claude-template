import { promises as fs } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { BACKEND_PACKAGES, ROOT_DEV_PACKAGES } from '../config-project/scripts/project-dependencies.mjs';
import { DEV_DEPENDENCIES as SHARED_DEV_DEPENDENCIES } from '../config-shared-package/scripts/apply.mjs';
import { FRONTEND_UI_PACKAGES } from '../config-shared-frontend/scripts/apply.mjs';
import { I18N_PACKAGES } from '../config-i18n/scripts/apply.mjs';
import { MODULE_TEST_DEPENDENCIES } from '../config-new-module/scripts/module-test-dependencies.mjs';
import { compareVersions, isStableVersion, latestStableVersion, npmView } from './npm-versions.mjs';

// The scaffolders (create-turbo, create-next-app, the Nest CLI, each at @latest) publish a set that
// works together: what they installed is a fact, recorded as `scaffold` and never questioned.
// After they ran, config-project resolves every package the kit adds to the latest stable release
// and checks the peerDependencies both ways inside each workspace (kit on kit, kit on scaffold,
// scaffold on kit). A conflict is the user's decision; a decision can only move a kit package.
// The one exception is a scaffold tool's peer (SCAFFOLD_TOOL_PEERS): the scaffolders are separate
// templates, so one can install a peer that another one's tooling rejects; that conflict's
// decision can move the scaffold's peer (`scaffoldOverrides`).
// The decided table is the only source of versions for the kit's installs (`decidedSpec`).

const require = createRequire(import.meta.url);
const { databasePackages } = require('../config-prisma/scripts/init-prisma-backend.js');
const { requiredBackendDependencies, requiredBackendDevDependencies } = require('../config-shared-backend/scripts/apply.js');

export const VERSION_CHECK_PATH = '.claude/skills/.env/version-check.json';
// A skill script that stops for a version decision exits with this code; the bootstrap reports it
// as `DECISION <stepId>` (exit 4 as well).
export const DECISION_EXIT_CODE = 4;
const VIEW_CONCURRENCY = 8;
const MAX_SETTLE_ROUNDS = 20;
const ANY_RANGE = new Set(['', '*', 'x', 'X']);
const DEFAULT_PATHS = { frontend: 'apps/frontend', backend: 'apps/backend', shared: 'packages/shared' };

// The packages the kit adds, by the workspace each skill installs them in.
export function planPackageTargets(answers, paths = DEFAULT_PATHS) {
  const db = databasePackages();
  const targets = {
    '.': ROOT_DEV_PACKAGES,
    [paths.backend]: [
      ...BACKEND_PACKAGES,
      ...db.dependencies,
      ...db.devDependencies,
      ...requiredBackendDependencies(answers.auth),
      ...requiredBackendDevDependencies(answers.auth),
    ],
    [paths.frontend]: [...FRONTEND_UI_PACKAGES, ...I18N_PACKAGES],
    [paths.shared]: [...SHARED_DEV_DEPENDENCIES, ...MODULE_TEST_DEPENDENCIES],
  };
  return Object.fromEntries(Object.entries(targets).map(([workspace, names]) => [workspace, [...new Set(names)]]));
}

// Packages released together that must share one version.
export function planVersionGroups() {
  return [databasePackages().prisma];
}

// Tools a scaffold package brings in as its own dependency (`via` declares `tool`), whose peer the
// scaffolds check nowhere else. npm hoists the tool to the root, so it loads `peer` from the root
// workspace when the root declares it (else from the workspace that declares `via`). Example:
// create-turbo puts typescript in the root, and the typescript-eslint that create-next-app's
// eslint-config-next brings refuses to load with a typescript outside its peer range, so the
// frontend lint fails. A conflict found here may move that scaffold peer (`scaffoldOverrides`).
export const SCAFFOLD_TOOL_PEERS = [{ via: 'eslint-config-next', tool: 'typescript-eslint', peer: 'typescript' }];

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
const unique = (items) => [...new Set(items)];
const sameTable = (a = {}, b = {}) => Object.keys({ ...a, ...b }).every((name) => a[name] === b[name]);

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

function checkContext(view, kitNames, groups, toolPeers = SCAFFOLD_TOOL_PEERS) {
  const groupOf = new Map();
  for (const group of groups) {
    const members = group.filter((name) => kitNames.includes(name));
    for (const name of members) groupOf.set(name, members);
  }
  const together = (name, version) => Object.fromEntries((groupOf.get(name) ?? [name]).map((member) => [member, version]));
  return { view, ranges: rangeEvaluator(view), groupOf, together, toolPeers };
}

const kitNamesOf = (targets) => unique(Object.values(targets).flat());

// `name` at `version` declares `peer` in `peerRange`, which rejects `peerVersion`. Options move
// only kit packages: the peer to the newest release inside the range, or the dependent to its
// newest release (up to `ceiling`, its latest) that accepts the peer; or both stay.
async function peerConflict({ view, ranges, together }, pair) {
  const { workspace, name, version, peer, peerRange, peerVersion, ceiling, nameFixed, peerFixed, via } = pair;
  const options = [];

  const compatiblePeer = peerFixed ? undefined : newest(await ranges.matching(peer, peerRange));
  if (compatiblePeer) {
    options.push({
      id: 'peer-compatible',
      label: `Keep ${name} ${version} and use ${peer} ${compatiblePeer}, the newest ${peer} inside "${peerRange}"`,
      changes: together(peer, compatiblePeer),
    });
  }

  if (!nameFixed) {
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
  }

  options.push({
    id: 'force-latest',
    label: `Keep ${name} ${version} and ${peer} ${peerVersion} anyway: writes legacy-peer-deps=true to the project .npmrc so npm installs both; the build, the lint or the tests may fail. The choice can be changed with --redecide until verify passes`,
    changes: {},
  });
  const scaffold = [...(nameFixed ? [name] : []), ...(peerFixed ? [peer] : [])];
  return { kind: 'peer', workspace, package: name, version, peer, peerRange, peerVersion, scaffold, ...(via ? { via } : {}), options };
}

// In each workspace, every pair where a package's peer range rejects the version its peer has
// there, unless both are scaffold facts. `involves` limits the check to pairs with one side in it.
// `peers` (keyed `name@version`) is a cache this fills.
async function findConflicts(context, { facts, targets, versions, resolved, peers, involves }) {
  const peersOf = async (name, version) => {
    const key = `${name}@${version}`;
    if (!(key in peers)) peers[key] = (await context.view(key, 'peerDependencies')) ?? {};
    return peers[key];
  };
  const presentIn = (workspace) => ({
    ...(facts[workspace] ?? {}),
    ...Object.fromEntries((targets[workspace] ?? []).map((name) => [name, versions[name]])),
  });
  const found = [];
  const seen = new Set();
  for (const workspace of unique([...Object.keys(facts), ...Object.keys(targets)])) {
    const fixed = facts[workspace] ?? {};
    const present = presentIn(workspace);
    const names = Object.keys(present);
    await mapLimit(names, VIEW_CONCURRENCY, (name) => peersOf(name, present[name]));
    for (const name of names) {
      for (const [peer, peerRange] of Object.entries(peers[`${name}@${present[name]}`])) {
        if (peer === name || !(peer in present) || (peer in fixed && name in fixed)) continue;
        if (context.groupOf.get(name)?.includes(peer)) continue;
        if (involves && !involves.includes(name) && !involves.includes(peer)) continue;
        const key = `${name}>${peer}`;
        if (seen.has(key) || (await context.ranges.accepts(peer, peerRange, present[peer]))) continue;
        seen.add(key);
        found.push({
          workspace,
          name,
          version: present[name],
          peer,
          peerRange,
          peerVersion: present[peer],
          ceiling: resolved[name] ?? present[name],
          nameFixed: name in fixed,
          peerFixed: peer in fixed,
        });
      }
    }
  }
  found.push(...(await findToolConflicts(context, { facts, presentIn, peersOf, involves, seen })));
  return mapLimit(found, VIEW_CONCURRENCY, (pair) => peerConflict(context, pair));
}

// The SCAFFOLD_TOOL_PEERS pairs whose peer range rejects the peer the tool loads. The tool is at
// the newest release of the range `via` declares for it (what npm installs). The tool is a
// scaffold fact; its peer may move, even when the scaffold installed it.
async function findToolConflicts(context, { facts, presentIn, peersOf, involves, seen }) {
  const found = [];
  for (const { via, tool, peer } of context.toolPeers) {
    const viaWorkspace = Object.keys(facts).find((workspace) => via in facts[workspace]);
    if (!viaWorkspace) continue;
    const peerWorkspace = peer in presentIn('.') ? '.' : viaWorkspace;
    const peerVersion = presentIn(peerWorkspace)[peer];
    const key = `${tool}>${peer}`;
    if (!peerVersion || seen.has(key) || (involves && !involves.includes(peer))) continue;
    const toolRange = ((await context.view(`${via}@${facts[viaWorkspace][via]}`, 'dependencies')) ?? {})[tool];
    const toolVersion = toolRange && newest(await context.ranges.matching(tool, toolRange));
    const peerRange = toolVersion && (await peersOf(tool, toolVersion))[peer];
    if (!peerRange || (await context.ranges.accepts(peer, peerRange, peerVersion))) continue;
    seen.add(key);
    found.push({
      workspace: peerWorkspace,
      name: tool,
      version: toolVersion,
      peer,
      peerRange,
      peerVersion,
      ceiling: toolVersion,
      nameFixed: true,
      peerFixed: false,
      via,
    });
  }
  return found;
}

// Scaffold packages the decisions move: the peer of a decided SCAFFOLD_TOOL_PEERS conflict (one
// with `via`) that the scaffold installed in the conflict's workspace, when the chosen option
// changes it. Each is { workspace, name, version } at the decided version. A decision on any
// other conflict never moves a scaffold package, even one with the same name.
export function scaffoldOverrides(state) {
  const overrides = [];
  for (const conflict of state.conflicts ?? []) {
    if (conflict.kind === 'choice' || !conflict.via) continue;
    if (!(conflict.peer in (chosenOption(state, conflict)?.changes ?? {}))) continue;
    const installed = state.scaffold?.[conflict.workspace]?.[conflict.peer];
    const version = state.decided?.[conflict.peer];
    if (!installed || !version || version === installed) continue;
    if (overrides.some((entry) => entry.workspace === conflict.workspace && entry.name === conflict.peer)) continue;
    overrides.push({ workspace: conflict.workspace, name: conflict.peer, version });
  }
  return overrides;
}

// Every scaffold peer a SCAFFOLD_TOOL_PEERS conflict could move, with the exact version its
// manifest should pin: the decided one when a decision moves it (`moved`), else the scaffold's.
function scaffoldPins(state) {
  const overrides = scaffoldOverrides(state);
  const pins = [];
  for (const conflict of state.conflicts ?? []) {
    const installed = conflict.via && state.scaffold?.[conflict.workspace]?.[conflict.peer];
    if (!installed || pins.some((entry) => entry.workspace === conflict.workspace && entry.name === conflict.peer)) continue;
    const override = overrides.find((entry) => entry.workspace === conflict.workspace && entry.name === conflict.peer);
    pins.push({ workspace: conflict.workspace, name: conflict.peer, version: override?.version ?? installed, moved: Boolean(override) });
  }
  return pins;
}

// `targets`: the kit packages per workspace (already without the scaffold's own packages).
// `known`: versions resolved by an earlier check, kept instead of resolving those packages again.
export async function checkProject({ facts, targets, view = npmView, groups = [], known = {} }) {
  const kitNames = kitNamesOf(targets);
  const context = checkContext(view, kitNames, groups);
  const latest = Object.fromEntries(
    await mapLimit(kitNames, VIEW_CONCURRENCY, async (name) => [name, known[name] ?? (await latestStableVersion(name, { view }))]),
  );
  // A group takes the lowest of its members' latest releases, so every member has it.
  const resolved = Object.fromEntries(
    kitNames.map((name) => [name, (context.groupOf.get(name) ?? [name]).map((member) => latest[member]).sort(compareVersions)[0]]),
  );
  const peers = {};
  const conflicts = await findConflicts(context, { facts, targets, versions: resolved, resolved, peers });
  return { resolved, peers, conflicts };
}

// `<package>><peer>` for a peer conflict, `choose:<package>` for a choice between decisions.
export const conflictKey = (conflict) => (conflict.kind === 'choice' ? `choose:${conflict.package}` : `${conflict.package}>${conflict.peer}`);

const chosenOption = (state, conflict) => conflict.options.find((option) => option.id === state.decisions[conflictKey(conflict)]);

// The versions each decided peer conflict sets, per package, in conflict order.
function proposals(state) {
  const byPackage = {};
  for (const conflict of state.conflicts) {
    if (conflict.kind === 'choice') continue;
    const option = chosenOption(state, conflict);
    for (const [name, version] of Object.entries(option?.changes ?? {})) {
      (byPackage[name] ??= []).push({ version, key: conflictKey(conflict) });
    }
  }
  return byPackage;
}

// `resolved` with the decided changes applied. A package two decisions set to different versions
// takes the version its choice conflict decided, and stays unchanged while that is open.
export function decideVersions(state) {
  const decided = { ...state.resolved };
  for (const [name, proposed] of Object.entries(proposals(state))) {
    const versions = unique(proposed.map((entry) => entry.version));
    if (versions.length === 1) {
      decided[name] = versions[0];
      continue;
    }
    const choice = state.conflicts.find((conflict) => conflict.kind === 'choice' && conflict.package === name);
    const picked = choice && chosenOption(state, choice)?.changes[name];
    if (picked && versions.includes(picked)) decided[name] = picked;
  }
  return decided;
}

// A choice conflict for each package that two decisions set to different versions; a choice whose
// versions changed is asked again.
function withChoices(state) {
  const conflicts = [...state.conflicts];
  const decisions = { ...state.decisions };
  for (const [name, proposed] of Object.entries(proposals(state))) {
    const versions = unique(proposed.map((entry) => entry.version));
    if (versions.length < 2) continue;
    const keysFor = (version) => proposed.filter((entry) => entry.version === version).map((entry) => entry.key);
    const choice = {
      kind: 'choice',
      package: name,
      versions: Object.fromEntries(versions.map((version) => [version, keysFor(version)])),
      options: versions.map((version) => ({
        id: `version-${version}`,
        label: `Use ${name} ${version}, as ${keysFor(version).join(' and ')} chose`,
        changes: { [name]: version },
      })),
    };
    const index = conflicts.findIndex((conflict) => conflictKey(conflict) === conflictKey(choice));
    if (index === -1) conflicts.push(choice);
    else if (JSON.stringify(conflicts[index].versions) !== JSON.stringify(choice.versions)) {
      conflicts[index] = choice;
      delete decisions[conflictKey(choice)];
    }
  }
  return { ...state, conflicts, decisions };
}

// Checks again the pairs that involve a package whose decided version changed since the last
// clean check. A new conflict joins undecided; one recorded for the same versions keeps its
// decision; one whose versions changed is replaced and asked again.
async function recheck(state, { view, groups }) {
  const changed = Object.keys(state.decided).filter((name) => state.decided[name] !== state.verified?.[name]);
  const context = checkContext(view, kitNamesOf(state.targets), groups);
  const peers = { ...state.peers };
  const found = await findConflicts(context, {
    facts: state.scaffold,
    targets: state.targets,
    versions: state.decided,
    resolved: state.resolved,
    peers,
    involves: changed,
  });
  const conflicts = [...state.conflicts];
  const decisions = { ...state.decisions };
  let asked = false;
  for (const conflict of found) {
    const index = conflicts.findIndex((recorded) => conflictKey(recorded) === conflictKey(conflict));
    const recorded = conflicts[index];
    if (index === -1) {
      conflicts.push(conflict);
      asked = true;
    } else if (recorded.version !== conflict.version || recorded.peerVersion !== conflict.peerVersion || recorded.workspace !== conflict.workspace) {
      conflicts[index] = conflict;
      delete decisions[conflictKey(conflict)];
      asked = true;
    }
  }
  const next = { ...state, peers, conflicts, decisions };
  next.decided = decideVersions(next);
  return { ...next, verified: asked ? state.verified : next.decided };
}

// Choices first, then re-checks, until a conflict waits for the user or a check finds nothing new.
async function settle(state, context) {
  let current = state;
  for (let round = 0; round < MAX_SETTLE_ROUNDS; round += 1) {
    current = withChoices(current);
    current = { ...current, decided: decideVersions(current) };
    if (undecidedConflicts(current).length > 0 || sameTable(current.decided, current.verified)) return current;
    current = await recheck(current, context);
  }
  throw new Error(`The version decisions did not settle after ${MAX_SETTLE_ROUNDS} checks; review ${VERSION_CHECK_PATH}`);
}

export function undecidedConflicts(state) {
  return state.conflicts.filter((conflict) => !chosenOption(state, conflict));
}

// A decided conflict keeps its answer: repeating it changes nothing, another one is refused.
export function recordDecisions(state, decisions) {
  for (const [key, optionId] of Object.entries(decisions)) {
    const recorded = state.decisions[key];
    if (recorded && recorded !== optionId) throw new Error(`${key} is already decided (${recorded}); a recorded decision is not changed`);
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

// The user asked to decide `key` again: its decision is removed, so the conflict is asked again.
// `installed`: the decided versions are already installed (config-project completed). The table
// they follow is kept as `installed` until alignInstalledProject brings the project in line. A
// table from before the kit recorded who wrote legacy-peer-deps=true (no `legacyPeerDeps`) with a
// force-latest decision: config-project wrote the line.
export function clearDecision(state, key, { installed = false } = {}) {
  if (!state.conflicts.some((conflict) => conflictKey(conflict) === key)) {
    const known = state.conflicts.map(conflictKey).join(', ') || 'none';
    throw new Error(`no version conflict "${key}" (conflicts: ${known})`);
  }
  if (!state.decisions[key]) throw new Error(`${key} is not decided; answer it with --version-decision`);
  const { [key]: _cleared, ...decisions } = state.decisions;
  const next = { ...state, decisions };
  if (installed) {
    next.installed = state.installed ?? state.decided;
    if (isForced(state) && state.legacyPeerDeps === undefined) next.legacyPeerDeps = true;
  }
  return { ...next, decided: decideVersions(next) };
}

const LEGACY_PEER_DEPS = 'legacy-peer-deps=true';

const isForced = (state) => state.conflicts.some((conflict) => chosenOption(state, conflict)?.id === 'force-latest');
const LEGACY_PEER_DEPS_LINE = /^\s*legacy-peer-deps\s*=/;

// A force-latest decision keeps a peer conflict on purpose, which plain `npm install` refuses
// (ERESOLVE). While one is decided, the project root .npmrc has legacy-peer-deps=true. The table
// records who wrote the line: `legacyPeerDeps` true when the kit added it, false when it was
// already there. Once no decision is force-latest, only the kit's line is removed (a file left with
// no line is deleted); other lines stay. Returns the new .npmrc content (null: delete the file,
// undefined: unchanged), the change ('added', 'removed' or null) and the table to record.
function planLegacyPeerDeps(current, state) {
  const forced = isForced(state);
  const lines = (current ?? '').split(/\r?\n/).filter((line, index, all) => line !== '' || index < all.length - 1);
  const at = lines.findIndex((line) => LEGACY_PEER_DEPS_LINE.test(line));
  const relaxed = at !== -1 && lines[at].replace(/\s/g, '') === LEGACY_PEER_DEPS;
  const { legacyPeerDeps: _owned, ...rest } = state;
  if (forced && !relaxed) {
    if (at === -1) lines.push(LEGACY_PEER_DEPS);
    else lines[at] = LEGACY_PEER_DEPS;
    return { content: `${lines.join('\n')}\n`, change: 'added', state: { ...state, legacyPeerDeps: true } };
  }
  if (forced) return { change: null, state: state.legacyPeerDeps === undefined ? { ...state, legacyPeerDeps: false } : state };
  if (state.legacyPeerDeps !== true) return { change: null, state };
  if (!relaxed) return { change: null, state: rest };
  lines.splice(at, 1);
  const content = lines.some((line) => line.trim() !== '') ? `${lines.join('\n')}\n` : null;
  return { content, change: 'removed', state: rest };
}

async function readNpmrc(rootDir) {
  return fs.readFile(path.join(rootDir, '.npmrc'), 'utf8').catch((error) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
}

// Applies planLegacyPeerDeps to the .npmrc file and the recorded table. Returns the change.
async function applyLegacyPeerDeps(rootDir, state) {
  const plan = planLegacyPeerDeps(await readNpmrc(rootDir), state);
  if (plan.content === null) await fs.rm(path.join(rootDir, '.npmrc'), { force: true });
  else if (plan.content !== undefined) await fs.writeFile(path.join(rootDir, '.npmrc'), plan.content);
  if (JSON.stringify(plan.state) !== JSON.stringify(state)) await writeVersionCheck(rootDir, plan.state);
  return { change: plan.change, state: plan.state };
}

// .npmrc follows the decisions (see planLegacyPeerDeps). Returns 'added', 'removed' or null.
export async function syncLegacyPeerDeps(rootDir, state) {
  return (await applyLegacyPeerDeps(rootDir, state)).change;
}

// `name  version  (latest X)` for every kit package the decided table keeps below its latest release.
export function versionTable(state) {
  const rows = Object.keys(state.decided)
    .filter((name) => state.resolved[name] !== undefined && state.decided[name] !== state.resolved[name])
    .sort()
    .map((name) => [name, state.decided[name], `(latest ${state.resolved[name]})`]);
  const widths = [0, 1].map((column) => Math.max(0, ...rows.map((row) => row[column].length)));
  return rows.map(([name, version, latest]) => `${name.padEnd(widths[0])}  ${version.padEnd(widths[1])}  ${latest}`);
}

// Lines that explain a conflict and its options to the user.
export function describeConflict(conflict) {
  const template = (name) => {
    if (conflict.via && name === conflict.package) return ` (brought by ${conflict.via}, installed by the template)`;
    if (conflict.via && name === conflict.peer) return ' (installed by the template; this decision can move it)';
    return conflict.scaffold?.includes(name) ? ' (installed by the template)' : '';
  };
  const head =
    conflict.kind === 'choice'
      ? `Version choice ${conflictKey(conflict)}: the decisions set ${conflict.package} to ${Object.keys(conflict.versions).join(' and ')}.`
      : `Version conflict ${conflictKey(conflict)} in ${conflict.workspace}: ${conflict.package} ${conflict.version}${template(conflict.package)} needs ${conflict.peer} "${conflict.peerRange}", and ${conflict.peer} is ${conflict.peerVersion}${template(conflict.peer)}.`;
  return [head, ...conflict.options.map((option) => `  ${option.id}: ${option.label}`)];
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

// A decided version below its latest release is saved exact: without the lockfile, `^<version>`
// could float up to the release the decision avoided. One at its latest keeps npm's `^`.
const belowLatest = (state, name) => state.resolved?.[name] !== undefined && state.decided[name] !== state.resolved[name];
const rangeOfDecided = (state, name) => (belowLatest(state, name) ? state.decided[name] : `^${state.decided[name]}`);
const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[\w.]+)?$/;

// npm install arguments for `name@version` specs: those in `exact` get --save-exact (npm's
// default saves `^<version>`), so one batch per save form, the `^` batch first.
function saveBatches(specs, exact) {
  const caret = specs.filter((spec) => !exact.includes(spec));
  const pinned = specs.filter((spec) => exact.includes(spec));
  return [...(caret.length > 0 ? [caret] : []), ...(pinned.length > 0 ? [['--save-exact', ...pinned]] : [])];
}

// The range the project records for a kit package's decided version (see rangeOfDecided).
export async function decidedRange(rootDir, name) {
  await decidedSpec(rootDir, name); // fails when there is no decided version
  return rangeOfDecided(await readVersionCheck(rootDir), name);
}

// Every kit install of decided versions: `npm install <flags> ...batch` for each batch returned.
export async function decidedInstallArgs(rootDir, names) {
  const specs = await decidedSpecs(rootDir, names);
  const state = await readVersionCheck(rootDir);
  return saveBatches(specs, specs.filter((_spec, index) => belowLatest(state, names[index])));
}

// A recorded table whose decisions changed after config-project (--redecide): its choices and
// re-checks run as in ensureVersionCheck, without resolving anything new. Returns the table, or
// null when none is recorded.
export async function settleVersionCheck({ rootDir, groups = [], view = npmView }) {
  const recorded = await readVersionCheck(rootDir);
  if (!recorded) return null;
  const state = await settle(recorded, { view, groups });
  if (JSON.stringify(state) !== JSON.stringify(recorded)) await writeVersionCheck(rootDir, state);
  return state;
}


// Brings an installed project in line with its decided table after a decision changed (the table
// installed is kept as `installed`). Each kit package is written at its decided range into the
// workspaces where the kit declared it (the check's `targets`), in every dependency group that has
// it; an entry the scaffold declared stays, in any workspace. .npmrc follows the decisions. When
// anything changed, the install is laid out again: package-lock.json and every node_modules
// folder are removed and one `npm install` runs at the root, so npm lays the tree out by the new
// peers. `relayout` stays recorded until that install succeeded, so an interrupted run resumes.
// `run(argv, cwd)` runs a command.
export async function alignInstalledProject({ rootDir, run }) {
  let state = await readVersionCheck(rootDir);
  const result = { npmrc: null, rewritten: [], relaidOut: false };
  if (!state) return result;
  const pending = undecidedConflicts(state);
  if (pending.length > 0) throw new Error(`version conflicts are undecided (${pending.map(conflictKey).join(', ')}); decide them first`);
  const workspaces = await projectWorkspaces(rootDir);

  if (state.installed) {
    const manifests = [];
    const rewritten = new Set();
    const pinned = scaffoldPins(state);
    for (const { workspace, pkg } of workspaces) {
      let changed = false;
      const write = (name, range, { onlyExact = false } = {}) => {
        for (const group of ['dependencies', 'devDependencies']) {
          const declared = pkg[group]?.[name];
          if (declared === undefined || declared === range || (onlyExact && !EXACT_VERSION.test(declared))) continue;
          pkg[group][name] = range;
          changed = true;
          rewritten.add(`${name}@${range}`);
        }
      };
      for (const name of state.targets?.[workspace] ?? []) {
        if (state.decided[name]) write(name, rangeOfDecided(state, name));
      }
      // A scaffold peer a decision moves is pinned to the decided version; once no decision moves
      // it, a pin the kit wrote goes back to the scaffold's version (the scaffold's range stays).
      for (const { name, version, moved } of pinned.filter((entry) => entry.workspace === workspace)) {
        write(name, version, { onlyExact: !moved });
      }
      if (changed) manifests.push({ workspace, pkg });
    }
    const npmrcPlan = planLegacyPeerDeps(await readNpmrc(rootDir), state);
    if (manifests.length > 0 || npmrcPlan.change) {
      state = { ...state, relayout: true };
      await writeVersionCheck(rootDir, state);
    }
    for (const { workspace, pkg } of manifests) {
      await fs.writeFile(path.join(rootDir, workspace, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`);
    }
    const npmrc = await applyLegacyPeerDeps(rootDir, state);
    const { installed: _done, ...rest } = npmrc.state;
    state = rest;
    await writeVersionCheck(rootDir, state);
    result.npmrc = npmrc.change;
    result.rewritten = [...rewritten];
  }

  if (state.relayout) {
    await fs.rm(path.join(rootDir, 'package-lock.json'), { force: true });
    for (const { workspace } of workspaces) await fs.rm(path.join(rootDir, workspace, 'node_modules'), { recursive: true, force: true });
    await run(['npm', 'install'], rootDir);
    const { relayout: _done, ...rest } = state;
    await writeVersionCheck(rootDir, rest);
    result.relaidOut = true;
  }
  return result;
}

async function readJsonIfExists(file) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error(`Cannot read ${file}: ${error.message}`);
  }
}

// The root package.json and every workspace's (`<dir>/*` patterns), root first, each with its
// workspace path relative to the root ('.' for the root).
async function projectWorkspaces(rootDir) {
  const root = await readJsonIfExists(path.join(rootDir, 'package.json'));
  if (!root) return [];
  const workspaces = [{ workspace: '.', pkg: root }];
  for (const pattern of root.workspaces ?? []) {
    if (!pattern.endsWith('/*')) continue;
    const parent = pattern.slice(0, -2);
    const entries = await fs.readdir(path.join(rootDir, parent), { withFileTypes: true }).catch(() => []);
    for (const entry of entries.filter((item) => item.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
      const pkg = await readJsonIfExists(path.join(rootDir, parent, entry.name, 'package.json'));
      if (pkg) workspaces.push({ workspace: `${parent}/${entry.name}`, pkg });
    }
  }
  return workspaces;
}

const projectManifests = async (rootDir) => (await projectWorkspaces(rootDir)).map(({ pkg }) => pkg);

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
  return (await declaredRange(rootDir, name)) ?? decidedRange(rootDir, name);
}

// The install arguments for packages added after the bootstrap (see projectRange): a declared
// exact version, or a decided one below its latest release, is saved exact.
export async function projectInstallArgs(rootDir, names) {
  const specs = [];
  const exact = [];
  for (const name of names) {
    const declared = await declaredRange(rootDir, name);
    const spec = declared ? `${name}@${declared}` : await decidedSpec(rootDir, name);
    const range = declared ?? (await decidedRange(rootDir, name));
    specs.push(spec);
    if (EXACT_VERSION.test(range)) exact.push(spec);
  }
  return saveBatches(specs, exact);
}

// The scaffold as installed: per workspace, every package its package.json declares (local
// workspace packages and file:/link:/workspace: ranges aside), at the version in node_modules
// (the workspace's, else the root's) when it matches the declared range, else the newest release
// npm matches for that range.
export async function readScaffoldFacts(rootDir, workspaces, { view = npmView } = {}) {
  const ranges = rangeEvaluator(view);
  const local = new Set((await projectManifests(rootDir)).map((pkg) => pkg.name).filter(Boolean));
  const installed = async (workspace, name, range) => {
    for (const dir of unique([path.join(rootDir, workspace), rootDir])) {
      const version = (await readJsonIfExists(path.join(dir, 'node_modules', name, 'package.json')))?.version;
      if (version && (await ranges.accepts(name, range, version))) return version;
    }
    const matched = await ranges.matching(name, range);
    const version = newest(matched) ?? matched.at(-1);
    if (!version) throw new Error(`Cannot resolve ${name}@${range}, declared in ${workspace}/package.json`);
    return version;
  };
  const facts = {};
  for (const workspace of workspaces) {
    const pkg = await readJsonIfExists(path.join(rootDir, workspace, 'package.json'));
    if (!pkg) continue;
    const declared = Object.entries({ ...pkg.dependencies, ...pkg.devDependencies }).filter(
      ([name, range]) => !local.has(name) && !/^[a-z+]+:/i.test(range),
    );
    facts[workspace] = Object.fromEntries(
      await mapLimit(declared, VIEW_CONCURRENCY, async ([name, range]) => [name, await installed(workspace, name, range)]),
    );
  }
  return facts;
}

// The recorded table is kept, so a resumed bootstrap installs what the user approved. The check
// runs only when there is no table, or the answers now need kit packages it does not cover. Then
// the recorded scaffold and resolved versions are reused, only the new packages are resolved, and
// a decision is kept only when its option still sets exactly the versions the user approved. Then
// choices and re-checks run until a conflict waits for the user or nothing is left to check.
export async function ensureVersionCheck({ rootDir, targets, readFacts, groups = [], view = npmView, now = () => new Date().toISOString() }) {
  const recorded = await readVersionCheck(rootDir);
  const facts = recorded?.scaffold ?? (await readFacts());
  const kitTargets = Object.fromEntries(
    Object.entries(targets).map(([workspace, names]) => [workspace, names.filter((name) => !(name in (facts[workspace] ?? {})))]),
  );
  const covered = (recordedTargets = {}) =>
    Object.entries(kitTargets).every(([workspace, names]) => names.every((name) => recordedTargets[workspace]?.includes(name)));

  let state = recorded;
  if (!recorded || !covered(recorded.targets)) {
    const { resolved, peers, conflicts } = await checkProject({ facts, targets: kitTargets, view, groups, known: recorded?.resolved ?? {} });
    const optionOf = (list, key, optionId) =>
      list.find((conflict) => conflictKey(conflict) === key)?.options.find((option) => option.id === optionId);
    const decisions = Object.fromEntries(
      Object.entries(recorded?.decisions ?? {}).filter(([key, optionId]) => {
        const approved = optionOf(recorded.conflicts, key, optionId);
        const now = optionOf(conflicts, key, optionId);
        return approved && now && JSON.stringify(approved.changes) === JSON.stringify(now.changes);
      }),
    );
    const kept = Object.fromEntries(['installed', 'legacyPeerDeps'].filter((key) => recorded?.[key] !== undefined).map((key) => [key, recorded[key]]));
    state = { checkedAt: now(), scaffold: facts, targets: kitTargets, resolved, peers, conflicts, decisions, verified: resolved, ...kept };
    state = { ...state, decided: decideVersions(state) };
  }
  state = await settle(state, { view, groups });
  if (JSON.stringify(state) !== JSON.stringify(recorded)) await writeVersionCheck(rootDir, state);
  return state;
}
