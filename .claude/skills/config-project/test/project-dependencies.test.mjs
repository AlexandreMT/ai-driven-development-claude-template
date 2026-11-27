import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alignmentInstalls } from '../scripts/project-dependencies.mjs';

const table = {
  resolved: { typescript: '7.0.2', jest: '30.5.2', next: '16.4.6', '@types/jest': '30.0.0' },
  decided: { typescript: '6.0.3', jest: '30.5.2', next: '16.4.6', '@types/jest': '29.5.14' },
};

test('scaffolded packages set below latest are installed again at the decided version', () => {
  const pkg = {
    dependencies: { next: '16.4.6', react: '19.2.0' },
    devDependencies: { typescript: '^5', jest: '^30.0.0', '@types/jest': '^30.0.0', eslint: '^9' },
  };
  assert.deepEqual(alignmentInstalls(pkg, table), [['install', '--save-dev', 'typescript@6.0.3', '@types/jest@29.5.14']]);
});

test('a package already at the decided version, or at its latest, is left alone', () => {
  const pkg = { dependencies: { typescript: '6.0.3' }, devDependencies: { '@types/jest': '^29.5.14', jest: '^29.7.0' } };
  assert.deepEqual(alignmentInstalls(pkg, table), []);
});

test('the dependency group the scaffolder used is kept', () => {
  assert.deepEqual(alignmentInstalls({ dependencies: { typescript: '^5' } }, table), [['install', 'typescript@6.0.3']]);
});
