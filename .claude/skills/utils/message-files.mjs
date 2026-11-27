import { promises as fs } from 'node:fs';
import path from 'node:path';

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Locale codes (file names without `.json`) found in `<frontendDir>/messages`, sorted. */
export async function listLocaleFiles(frontendDir) {
  let entries;
  try {
    entries = await fs.readdir(path.join(frontendDir, 'messages'));
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  return entries
    .filter((name) => name.endsWith('.json'))
    .map((name) => name.slice(0, -'.json'.length))
    .sort();
}

/**
 * Sets `dottedKey` (e.g. `navigation.items.tasks`) in a message file only when absent.
 * Keeps the other keys and their order; returns whether the file was changed.
 */
export async function setMessageIfMissing(filePath, dottedKey, value) {
  const data = JSON.parse(await fs.readFile(filePath, 'utf8'));
  const segments = dottedKey.split('.');
  const leaf = segments.pop();

  let node = data;
  for (const segment of segments) {
    if (!(segment in node)) node[segment] = {};
    node = node[segment];
    if (!isRecord(node)) return false;
  }
  if (leaf in node) return false;

  node[leaf] = value;
  await fs.writeFile(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  return true;
}
