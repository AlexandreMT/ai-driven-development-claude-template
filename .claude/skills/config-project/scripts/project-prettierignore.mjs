// Paths `npm run format` never rewrites: the style sources config-theme copies as-is into
// .docs/design-system/<name>. Files directly in .docs (style-source.md, other docs) stay formatted.
export const PROJECT_PRETTIERIGNORE_LINES = ['.docs/design-system/*/'];
