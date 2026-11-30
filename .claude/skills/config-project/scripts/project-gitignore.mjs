// Local files a generated project never commits: MCP config (it can hold tokens), personal
// Claude settings, the answer files /new-project and config-theme write as tool input, and
// TypeScript's incremental build info (the NestJS 12 build writes it next to tsconfig.build.json).
export const PROJECT_GITIGNORE_LINES = [
  '.mcp.json',
  '.claude/settings.local.json',
  '.claude/skills/.env/new-project-answers.json',
  '.claude/skills/.env/theme-source.txt',
  '*.tsbuildinfo',
];

// `content` with every missing line appended; existing lines and their order stay.
export function withGitignoreLines(content, lines) {
  const present = new Set(content.split(/\r?\n/).map((line) => line.trim()));
  const missing = lines.filter((line) => !present.has(line));
  if (missing.length === 0) return content;
  const base = content === '' || content.endsWith('\n') ? content : `${content}\n`;
  return `${base}${missing.join('\n')}\n`;
}
