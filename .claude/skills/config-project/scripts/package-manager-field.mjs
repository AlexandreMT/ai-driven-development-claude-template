// Turbo resolves the workspace from `packageManager` and accepts only an exact version (`npm@<major>.<minor>.<patch>`).
const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

export function packageManagerField(pkg, installedNpmVersion) {
  const current = typeof pkg.packageManager === 'string' ? pkg.packageManager : '';
  if (current.startsWith('npm@') && EXACT_VERSION.test(current.slice(4))) return current;
  const declared = pkg.devEngines?.packageManager;
  if (declared?.name === 'npm' && EXACT_VERSION.test(String(declared.version ?? ''))) return `npm@${declared.version}`;
  return `npm@${installedNpmVersion}`;
}
