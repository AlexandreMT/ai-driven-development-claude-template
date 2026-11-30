// Turbo resolves the workspace from `packageManager` and accepts only an exact version (`npm@<major>.<minor>.<patch>`).
const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

export function packageManagerField(pkg, installedNpmVersion) {
  const current = typeof pkg.packageManager === 'string' ? pkg.packageManager : '';
  if (current.startsWith('npm@') && EXACT_VERSION.test(current.slice(4))) return current;
  const declared = pkg.devEngines?.packageManager;
  if (declared?.name === 'npm' && EXACT_VERSION.test(String(declared.version ?? ''))) return `npm@${declared.version}`;
  return `npm@${installedNpmVersion}`;
}

// npm refuses to run any command when its version does not match devEngines.packageManager
// (EBADDEVENGINES). create-turbo writes the exact npm it ran with, so a newer Node.js (another
// bundled npm) or a teammate's npm broke the project. An exact npm version becomes `^<version>`:
// any npm of the same major from that release on. A range, a tag or another package manager stays.
export function devEnginesWithNpmRange(devEngines) {
  const declared = devEngines?.packageManager;
  if (declared?.name !== 'npm' || !EXACT_VERSION.test(String(declared.version ?? ''))) return devEngines;
  return { ...devEngines, packageManager: { ...declared, version: `^${declared.version}` } };
}
