import { readFileSync, writeFileSync } from 'node:fs';

const measurements = JSON.parse(readFileSync(new URL('../docs/reference/component-measurements.json', import.meta.url)));
const home = measurements.widths['360'].home.parts;
const menu = measurements.widths['360'].menu.initial.parts;
const tokens = {
  'header-height': `${home.header.box[3]}px`,
  'header-padding': home.header.padding,
  'menu-button-size': `${home.menuButton.box[2]}px`,
  'menu-inset': `${menu.primaryList.box[0]}px`,
  'menu-row-line': menu.linkRow.line,
  'menu-divider': menu.linkRow.border[2].replace(/^1px solid /, ''),
  'link-color': menu.link.color,
  'text-color': home.header.color,
  'surface-color': home.header.background,
  'footer-link-size': home.footerCategoryLink.size,
  'footer-link-line': home.footerCategoryLink.line,
};
const css = `/* Generated from docs/reference/component-measurements.json by scripts/generate-shell-tokens.mjs. */\n:root {\n${Object.entries(tokens).map(([name, value]) => `  --${name}: ${value};`).join('\n')}\n}\n`;
writeFileSync(new URL('../app/shell-tokens.css', import.meta.url), css);
