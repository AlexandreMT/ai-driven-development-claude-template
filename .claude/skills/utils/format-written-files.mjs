// Formats the files a skill script just wrote with the project's own Prettier, so generated code
// matches `.prettierrc` (and `.prettierignore`) instead of drifting until the next
// `npm run format` rewrites it. Only the listed files are touched, never the rest of the project.
// Before `config-project` installs Prettier there is nothing to run, and the files stay as written.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

// The extensions `npm run format` covers ("**/*.{ts,tsx,md}").
const FORMATTED_EXTENSIONS = new Set(['.ts', '.tsx', '.md']);

export function prettierBinary(rootDir, platform = process.platform) {
  return path.join(rootDir, 'node_modules', '.bin', platform === 'win32' ? 'prettier.cmd' : 'prettier');
}

/** Returns the files handed to Prettier (empty when Prettier is not installed or nothing qualifies). */
export function formatWrittenFiles(rootDir, files, { exists = existsSync, run = runPrettier, platform } = {}) {
  const binary = prettierBinary(rootDir, platform);
  const targets = [...new Set(files)].filter((file) => FORMATTED_EXTENSIONS.has(path.extname(file)));
  if (targets.length === 0 || !exists(binary)) return [];
  run(binary, ['--write', '--log-level', 'warn', ...targets], rootDir);
  return targets;
}

function runPrettier(binary, args, cwd) {
  execFileSync(binary, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
}
