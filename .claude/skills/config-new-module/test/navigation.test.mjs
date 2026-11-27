import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { addNavigationEntry, renderDashboardComponent, resolveMenuIcon, toMenuLabel } from '../scripts/navigation.mjs';

const skillsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const createModulePath = path.join(skillsDir, 'config-new-module/scripts/create-module.mjs');
const layoutFixture = await fs.readFile(
  path.join(skillsDir, 'config-shared-frontend/assets/app/(private)/layout.template.tsx'),
  'utf8',
);

test('label comes from the module name only', () => {
  assert.equal(toMenuLabel('project-tasks'), 'Project Tasks');
  assert.equal(toMenuLabel('transactions'), 'Transactions');
});

test('icons use generic rules only', () => {
  assert.equal(resolveMenuIcon('team-members'), 'Users');
  assert.equal(resolveMenuIcon('book-clubs'), 'Boxes');
  assert.equal(resolveMenuIcon('access-roles'), 'ShieldCheck');
  assert.equal(resolveMenuIcon('user-preferences'), 'Users');
  assert.equal(resolveMenuIcon('settings'), 'Settings');
  assert.equal(resolveMenuIcon('reports'), 'FileText');
});

test('adds a labelKey entry once', () => {
  const first = addNavigationEntry(layoutFixture, 'tasks', 'Boxes');
  assert.equal(first.added, true);
  assert.match(first.source, /labelKey: 'navigation\.items\.tasks', href: '\/tasks', icon: Boxes/);
  assert.match(first.source, /import \{ Boxes, LayoutDashboard \} from 'lucide-react'/);
  assert.equal(addNavigationEntry(first.source, 'tasks', 'Boxes').added, false);
});

test('reports a risk when NAVIGATION_SECTIONS is missing', () => {
  assert.match(addNavigationEntry('export default 1;', 'tasks', 'Boxes').risk, /NAVIGATION_SECTIONS not found/);
});

test('script source dropped the old dictionaries and Portuguese text', async () => {
  const source = await fs.readFile(createModulePath, 'utf8');
  for (const removed of ['MODULE_MAIN_MENU_LABELS', 'MODULE_MENU_WORD_ACCENT_OVERRIDES', 'MODULE_MAIN_MENU_ICONS']) {
    assert.ok(!source.includes(removed), `${removed} must be gone`);
  }
  assert.doesNotMatch(source, /[ãõçáéíóúâêô]/i);
});

test('script fails fast when the shared empty dashboard component is missing', async () => {
  const source = await fs.readFile(createModulePath, 'utf8');
  assert.match(source, /Shared frontend not found; run \/new-project first/);
});

test('dashboard component reads its title from the message file', () => {
  const source = renderDashboardComponent('ProjectTasksDashboardComponent', 'project-tasks');
  assert.match(source, /import \{ useTranslations \} from 'next-intl';/);
  assert.match(source, /moduleName=\{t\('navigation\.items\.project-tasks'\)\}/);
  assert.doesNotMatch(source, /moduleName="/);
  assert.doesNotMatch(source, /Project Tasks/);
  assert.doesNotMatch(source, /async /);
});
