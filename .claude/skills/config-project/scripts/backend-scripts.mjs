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
