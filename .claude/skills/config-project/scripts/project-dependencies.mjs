import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  conflictKey,
  findScaffoldConflicts,
  mergeConflicts,
  readVersionCheck,
  undecidedConflicts,
  writeVersionCheck,
} from '../../utils/version-check.mjs';

// Packages config-project installs itself, and the ones its scaffolders (create-next-app, the
// Nest CLI) install that the kit relies on. /new-project's version check covers all of them.
export const ROOT_DEV_PACKAGES = ['turbo', 'ts-node', 'prettier'];
export const BACKEND_PACKAGES = ['dotenv'];
export const SCAFFOLDED_PACKAGES = {
  frontend: ['next', 'react', 'react-dom'],
  backend: ['@nestjs/common', '@nestjs/core', '@nestjs/platform-express', 'typescript', 'jest', 'ts-jest', '@types/jest'],
};

const exactOrCaret = (range, version) => range === version || range === `^${version}`;

// The `npm install` argument lists that bring a workspace to the decided table: a package in
// `align` (a scaffold conflict the user aligned) at its decided version, a package in `keep`
// (one the user kept at the template's range) never, and any other package the table keeps
// below its latest release, whose declared range accepts the decided version, in the group the
// scaffolder used.
export function alignmentInstalls(pkg, { resolved, decided }, { align = [], keep = [] } = {}) {
  const installs = [];
  for (const [group, flags] of [
    ['dependencies', []],
    ['devDependencies', ['--save-dev']],
  ]) {
    const specs = Object.entries(pkg[group] ?? {})
      .filter(([name, range]) => {
        if (!decided[name] || keep.includes(name) || exactOrCaret(range, decided[name])) return false;
        return align.includes(name) || decided[name] !== resolved[name];
      })
      .map(([name]) => `${name}@${decided[name]}`);
    if (specs.length > 0) installs.push(['install', ...flags, ...specs]);
  }
  return installs;
}

// Records the scaffold conflicts of the scaffolded workspaces in the version table. While one is
// undecided it returns them as `pending` and installs nothing; once all are decided it returns
// the alignment installs (`{ dir, args }`) that follow the decisions.
export async function planScaffoldAlignment({ rootDir, workspaceDirs, view }) {
  const table = await readVersionCheck(rootDir);
  if (!table) return { pending: [], installs: [], table: false };

  const workspaces = [];
  for (const dir of workspaceDirs) {
    try {
      workspaces.push({ dir, workspace: path.relative(rootDir, dir) || '.', pkg: JSON.parse(await fs.readFile(path.join(dir, 'package.json'), 'utf8')) });
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  const found = await findScaffoldConflicts(workspaces, table.decided, view ? { view } : {});
  const state = mergeConflicts(table, found);
  if (state !== table) await writeVersionCheck(rootDir, state);

  const pending = undecidedConflicts(state);
  if (pending.length > 0) return { pending, installs: [] };

  const installs = workspaces.flatMap(({ dir, workspace, pkg }) => {
    const decidedAs = (optionId) =>
      state.conflicts
        .filter((conflict) => conflict.kind === 'scaffold' && conflict.workspace === workspace && state.decisions[conflictKey(conflict)] === optionId)
        .map((conflict) => conflict.package);
    return alignmentInstalls(pkg, state, { align: decidedAs('align'), keep: decidedAs('keep-scaffold') }).map((args) => ({ dir, args }));
  });
  return { pending: [], installs };
}
