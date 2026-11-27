import { existsSync, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Moves a finished folder into place. Across file systems (EXDEV) it copies into a staging
// folder next to the target first, so the target still appears in one rename.
async function moveIntoPlace(from, to, rename) {
  try {
    await rename(from, to);
  } catch (error) {
    if (error.code !== 'EXDEV') throw error;
    const staging = await fs.mkdtemp(path.join(path.dirname(to), `.${path.basename(to)}-incoming-`));
    try {
      const copy = path.join(staging, path.basename(to));
      await fs.cp(from, copy, { recursive: true, verbatimSymlinks: true });
      await rename(copy, to);
    } finally {
      await fs.rm(staging, { recursive: true, force: true });
    }
  }
}

// Runs `scaffold(tempParent, leaf)`, which must create `<tempParent>/<leaf>`, in a temp folder and
// moves the result to `targetDir` only when it finished. An interrupted scaffolder (timeout,
// Ctrl-C, network) leaves no partial app, so a re-run starts clean instead of refusing to overwrite.
export async function scaffoldIntoPlace({ targetDir, scaffold, tempRoot = os.tmpdir(), rename = fs.rename }) {
  const leaf = path.basename(targetDir);
  if (existsSync(targetDir) && (await fs.readdir(targetDir)).length > 0) {
    throw new Error(`${targetDir} already exists and is not empty; refusing to overwrite it`);
  }
  const tempParent = await fs.mkdtemp(path.join(tempRoot, `config-project-${leaf}-`));
  try {
    await scaffold(tempParent, leaf);
    const built = path.join(tempParent, leaf);
    if (!existsSync(built)) throw new Error(`the scaffolder did not create ${leaf}`);
    await fs.mkdir(path.dirname(targetDir), { recursive: true });
    if (existsSync(targetDir)) await fs.rmdir(targetDir);
    await moveIntoPlace(built, targetDir, rename);
  } finally {
    await fs.rm(tempParent, { recursive: true, force: true });
  }
}
