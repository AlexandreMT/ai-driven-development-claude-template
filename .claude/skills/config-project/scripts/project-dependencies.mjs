// Packages config-project installs itself, and the ones its scaffolders (create-next-app, the
// Nest CLI) install that the kit relies on. /new-project's version check covers all of them.
export const ROOT_DEV_PACKAGES = ['turbo', 'ts-node', 'prettier'];
export const BACKEND_PACKAGES = ['dotenv'];
export const SCAFFOLDED_PACKAGES = {
  frontend: ['next', 'react', 'react-dom'],
  backend: ['@nestjs/common', '@nestjs/core', '@nestjs/platform-express', 'typescript', 'jest', 'ts-jest', '@types/jest'],
};

const exactOrCaret = (range, version) => range === version || range === `^${version}`;

// The scaffolders install their own picks. Every package of a workspace that the decided table
// sets below its latest stable release is installed again at the decided version, in the
// dependency group the scaffolder used. Returns the `npm install` argument lists to run.
export function alignmentInstalls(pkg, { resolved, decided }) {
  const installs = [];
  for (const [group, flags] of [
    ['dependencies', []],
    ['devDependencies', ['--save-dev']],
  ]) {
    const specs = Object.entries(pkg[group] ?? {})
      .filter(([name, range]) => decided[name] && decided[name] !== resolved[name] && !exactOrCaret(range, decided[name]))
      .map(([name]) => `${name}@${decided[name]}`);
    if (specs.length > 0) installs.push(['install', ...flags, ...specs]);
  }
  return installs;
}
