const withValue = (list, value) => (Array.isArray(list) ? (list.includes(value) ? list : [...list, value]) : [value]);

// The kit's turbo tasks over what create-turbo wrote: `build` outputs include `dist/**`, `test` is
// never cached, and `dev` builds the workspace dependencies first (a fresh clone has no
// packages/shared/dist) while staying persistent and uncached.
export function patchTurboTasks(turbo) {
  const tasks = { ...(turbo.tasks ?? {}) };
  tasks.build = { ...(tasks.build ?? {}), outputs: withValue(tasks.build?.outputs, 'dist/**') };
  tasks.test = { ...(tasks.test ?? {}), cache: false };
  tasks.dev = { ...(tasks.dev ?? {}), cache: false, persistent: true, dependsOn: withValue(tasks.dev?.dependsOn, '^build') };
  return { ...turbo, tasks };
}
