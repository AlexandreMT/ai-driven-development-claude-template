import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

// The kit never hard-codes a dependency version: it installs the latest stable release
// published at generation time, and npm records it (`^x.y.z`) in the project's package.json.

const execFileAsync = promisify(execFile);
const STABLE_VERSION = /^\d+\.\d+\.\d+$/;

// `npm view <spec> <field> --json`
export async function npmView(spec, field) {
  const { stdout } = await execFileAsync('npm', ['view', spec, field, '--json'], { maxBuffer: 32 * 1024 * 1024 });
  return stdout.trim() ? JSON.parse(stdout) : undefined;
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
  const stable = [found ?? []].flat().filter((version) => STABLE_VERSION.test(version));
  if (stable.length === 0) {
    throw new Error(`No stable version of ${name}${range ? ` matches "${range}"` : ''} on the npm registry`);
  }
  return stable.sort(compareVersions).at(-1);
}

// `name@version` for each package. With `peersOf`, that package is resolved first and every
// other package it declares as a peer is kept inside the peer range, with a note when the
// latest stable release had to be skipped.
export async function resolveInstallSpecs(names, { peersOf, view = npmView } = {}) {
  const versions = {};
  const notes = [];
  let peers = {};
  if (peersOf && names.includes(peersOf)) {
    versions[peersOf] = await latestStableVersion(peersOf, { view });
    peers = (await view(`${peersOf}@${versions[peersOf]}`, 'peerDependencies')) ?? {};
  }
  for (const name of names) {
    if (versions[name]) continue;
    const range = peers[name];
    versions[name] = await latestStableVersion(name, { range, view });
    if (range) {
      const latest = await latestStableVersion(name, { view });
      if (latest !== versions[name]) {
        notes.push(`${name} ${versions[name]}: latest stable ${latest} is outside the ${peersOf} ${versions[peersOf]} peer range "${range}"`);
      }
    }
  }
  return { specs: names.map((name) => `${name}@${versions[name]}`), notes };
}
