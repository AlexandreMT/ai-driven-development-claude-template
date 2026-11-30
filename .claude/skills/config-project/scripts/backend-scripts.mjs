import { promises as fs } from 'node:fs';
import path from 'node:path';

// The NestJS 12 template runs Jest as `node <flags> ./node_modules/jest/bin/jest.js`, a path
// that only exists when Jest is installed inside the app. In the monorepo npm hoists Jest to
// the root node_modules, so the script fails. The flags (`--experimental-vm-modules`, which Jest
// needs to load the ESM-only NestJS 12 packages) move to NODE_OPTIONS, and `jest` is resolved
// from the PATH npm sets up, wherever it is installed. `-r` preloads are dropped: ts-jest
// compiles the TypeScript. Any other script is returned as it is.
const NODE_JEST_SCRIPT =
  /^node((?:\s+--[\w-]+(?:=\S+)?)+)(?:\s+-r\s+\S+)*\s+(?:\.\/)?node_modules\/(?:jest\/bin\/jest\.js|\.bin\/jest)(.*)$/;

export function workspaceJestScript(script) {
  const match = NODE_JEST_SCRIPT.exec(String(script ?? '').trim());
  if (!match) return script;
  const [, flags, rest] = match;
  return `NODE_OPTIONS='${flags.trim()}' jest${rest}`;
}

// `scripts` with every Jest script rewritten by workspaceJestScript.
export function withWorkspaceJestScripts(scripts) {
  return Object.fromEntries(Object.entries(scripts ?? {}).map(([name, value]) => [name, workspaceJestScript(value)]));
}

// Tests live in __tests__/unit and __tests__/e2e next to the code (.claude/rules/test-location.md).
// The NestJS template puts its unit sample beside the controller and its e2e sample in test/, so
// both move into src/__tests__/ with their relative imports fixed, and the two Jest configs look
// only in those folders. The e2e config file stays at test/jest-e2e.json, where the template's
// `test:e2e` script reads it.
export const BACKEND_UNIT_TEST_REGEX = '/__tests__/unit/.*\\.spec\\.ts$';
export const BACKEND_E2E_TEST_REGEX = '/__tests__/e2e/.*\\.e2e-spec\\.ts$';

export function withUnitTestLayout(jest) {
  if (!jest || typeof jest !== 'object') return jest;
  return { ...jest, rootDir: 'src', testRegex: BACKEND_UNIT_TEST_REGEX };
}

export function withE2eTestLayout(config) {
  return { ...config, rootDir: '../src', testRegex: BACKEND_E2E_TEST_REGEX };
}

const TEMPLATE_SPECS = [
  { from: 'src/app.controller.spec.ts', to: 'src/__tests__/unit/app.controller.spec.ts', imports: [[/from '\.\/(?!\.)/g, "from '../../"]] },
  { from: 'test/app.e2e-spec.ts', to: 'src/__tests__/e2e/app.e2e-spec.ts', imports: [[/from '(?:\.\/)?\.\.\/src\//g, "from '../../"]] },
];

/** Moves the template's sample specs into src/__tests__ and points both Jest configs there. Idempotent. */
export async function applyBackendTestLayout(backendDir) {
  const exists = (file) => fs.access(file).then(() => true, () => false);
  const changed = [];

  for (const spec of TEMPLATE_SPECS) {
    const from = path.join(backendDir, spec.from);
    const to = path.join(backendDir, spec.to);
    if (!(await exists(from)) || (await exists(to))) continue;
    const content = spec.imports.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), await fs.readFile(from, 'utf8'));
    await fs.mkdir(path.dirname(to), { recursive: true });
    await fs.writeFile(to, content);
    await fs.rm(from);
    changed.push(`${spec.from} -> ${spec.to}`);
  }

  const e2eConfigPath = path.join(backendDir, 'test', 'jest-e2e.json');
  if (await exists(e2eConfigPath)) {
    const current = JSON.parse(await fs.readFile(e2eConfigPath, 'utf8'));
    const next = withE2eTestLayout(current);
    if (JSON.stringify(next) !== JSON.stringify(current)) {
      await fs.writeFile(e2eConfigPath, `${JSON.stringify(next, null, 2)}\n`);
      changed.push('test/jest-e2e.json');
    }
  }
  return changed;
}
