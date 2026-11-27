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

const fakeLogger = () => {
  const lines = [];
  return { lines, risk: (line) => lines.push(`RISK ${line}`), ai: (line) => lines.push(`AI ${line}`), step: (line) => lines.push(`STEP ${line}`) };
};

test('the menu label key is written to every locale file, whether or not the menu entry is new', async () => {
  const { writeNavigationMessages } = await import('../scripts/navigation.mjs');
  const frontendDir = await fs.mkdtemp(path.join((await import('node:os')).tmpdir(), 'nav-messages-'));
  try {
    await fs.mkdir(path.join(frontendDir, 'messages'));
    await fs.writeFile(path.join(frontendDir, 'messages/en.json'), JSON.stringify({ navigation: { items: {} } }));
    await fs.writeFile(path.join(frontendDir, 'messages/pt-BR.json'), JSON.stringify({ navigation: { items: { tasks: 'Tarefas' } } }));
    const logger = fakeLogger();
    await writeNavigationMessages({ frontendDir, moduleName: 'tasks', logger });
    assert.equal(JSON.parse(await fs.readFile(path.join(frontendDir, 'messages/en.json'), 'utf8')).navigation.items.tasks, 'Tasks');
    assert.equal(JSON.parse(await fs.readFile(path.join(frontendDir, 'messages/pt-BR.json'), 'utf8')).navigation.items.tasks, 'Tarefas');
    assert.match(logger.lines.join('\n'), /AI review\/translate navigation\.items\.tasks in .*en\.json/);

    await fs.rm(path.join(frontendDir, 'messages'), { recursive: true });
    const empty = fakeLogger();
    await writeNavigationMessages({ frontendDir, moduleName: 'tasks', logger: empty });
    assert.match(empty.lines.join('\n'), /RISK No locale files .*navigation\.items\.tasks/);
  } finally {
    await fs.rm(frontendDir, { recursive: true, force: true });
  }
});

test('create-module writes the label keys apart from the menu registration and reads the stored namespace', async () => {
  const source = await fs.readFile(createModulePath, 'utf8');
  const menu = source.slice(source.indexOf('async function ensureFrontendNavigationMenuEntry'), source.indexOf('async function pathExists'));
  assert.doesNotMatch(menu, /setMessageIfMissing|listLocaleFiles/);
  assert.match(source, /await writeNavigationMessages\(/);
  assert.match(source, /requireProjectAnswer\(rootDir, 'namespace'\)/);
  assert.doesNotMatch(source, /resolveNamespace|--scope|@namespace/);
});
