import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

// The kit never hard-codes a dependency version: /new-project's version check
// (version-check.mjs) resolves the latest stable releases at generation time through these
// helpers, and every install uses the table the user decided.

const execFileAsync = promisify(execFile);
const STABLE_VERSION = /^\d+\.\d+\.\d+$/;

// `npm view <spec> <field...> --json`. A range that matches no version answers undefined
// (npm exits with E404 "No match found"); any other failure, such as an unknown package, throws.
export async function npmView(spec, field, { exec = execFileAsync } = {}) {
  let stdout;
  try {
    ({ stdout } = await exec('npm', ['view', spec, ...[field].flat(), '--json'], { maxBuffer: 32 * 1024 * 1024 }));
  } catch (error) {
    if (isNoMatch(error.stdout)) return undefined;
    throw error;
  }
  return stdout.trim() ? JSON.parse(stdout) : undefined;
}

function isNoMatch(stdout) {
  try {
    const { error } = JSON.parse(stdout);
    return error?.code === 'E404' && /^No match found/.test(error.summary ?? '');
  } catch {
    return false;
  }
}

export function isStableVersion(version) {
  return STABLE_VERSION.test(version);
}

export function compareVersions(a, b) {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    if (left[i] !== right[i]) return left[i] - right[i];
  }
  return 0;
}

// Highest release without a prerelease tag (a dist-tag like `latest` may point at an rc),
// optionally limited to a semver range, which npm itself evaluates.
export async function latestStableVersion(name, { range, view = npmView } = {}) {
  const found = range ? await view(`${name}@${range}`, 'version') : await view(name, 'versions');
  const stable = [found ?? []].flat().filter(isStableVersion);
  if (stable.length === 0) {
    throw new Error(`No stable version of ${name}${range ? ` matches "${range}"` : ''} on the npm registry`);
  }
  return stable.sort(compareVersions).at(-1);
}
