// A new module tests with the kernel's stack. Each package takes, in order: the range the kernel
// declares, the range another package.json of the project declares, the version /new-project's
// version check decided (`rangeOf`, from utils/version-check.mjs `projectRange`), else the
// standard failure. The kit never hard-codes a version.
export const MODULE_TEST_DEPENDENCIES = ['@types/jest', 'jest', 'ts-jest', 'typescript'];

export async function moduleTestDependencies(sharedDevDependencies, { rangeOf }) {
  const entries = [];
  for (const name of MODULE_TEST_DEPENDENCIES) {
    entries.push([name, sharedDevDependencies[name] ?? (await rangeOf(name))]);
  }
  return Object.fromEntries(entries);
}
