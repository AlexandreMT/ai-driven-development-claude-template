import { randomBytes } from 'node:crypto';

export function buildEnvEntries({ auth, frontendPort, backendPort, frontendApiUrlEnvVar, backendPortEnvVar }) {
  const frontend = {
    [frontendApiUrlEnvVar]: `http://localhost:${backendPort}`,
    PORT: String(frontendPort),
  };
  const backendExample = {
    [backendPortEnvVar]: String(backendPort),
    DATABASE_URL: '"postgresql://docker:docker@localhost:5432/docker?schema=public"',
  };
  const backend = { ...backendExample };
  if (auth === 'jwt') {
    backendExample.JWT_SECRET = '"YOUR_SECRET_HERE"';
    backend.JWT_SECRET = `"${randomBytes(32).toString('hex')}"`;
  }
  return { frontend, backend, backendExample };
}

export const KEEP_EXISTING_ENV_KEYS = ['JWT_SECRET'];

function escapeRegExp(input) {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function upsertEnvContent(content, entries, { keepExisting = [] } = {}) {
  const outputLines = content.split(/\r?\n/);

  for (const [key, value] of Object.entries(entries)) {
    const keyMatcher = new RegExp(`^\\s*${escapeRegExp(key)}\\s*=`);
    const existingIndex = outputLines.findIndex((line) => keyMatcher.test(line));

    if (existingIndex < 0) {
      outputLines.push(`${key}=${value}`);
    } else if (!keepExisting.includes(key)) {
      outputLines[existingIndex] = `${key}=${value}`;
    }
  }

  return `${outputLines.join('\n').replace(/\n+$/g, '')}\n`;
}
