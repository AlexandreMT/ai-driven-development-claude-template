// A new module tests with the kernel's stack, at the versions npm recorded for the kernel
// when the project was generated (the ones /new-project's version check decided), so the kit
// never hard-codes them and a project cloned without the local version table still works.
export const MODULE_TEST_DEPENDENCIES = ['@types/jest', 'jest', 'ts-jest', 'typescript'];

export function moduleTestDependencies(sharedDevDependencies) {
  const missing = MODULE_TEST_DEPENDENCIES.filter((name) => !sharedDevDependencies[name]);
  if (missing.length > 0) {
    throw new Error(`Shared kernel package.json does not declare ${missing.join(', ')}; run /new-project first`);
  }
  return Object.fromEntries(MODULE_TEST_DEPENDENCIES.map((name) => [name, sharedDevDependencies[name]]));
}
