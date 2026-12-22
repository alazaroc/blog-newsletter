#!/usr/bin/env node
'use strict';

// Renders an edition offline from the content files of a local build, without
// touching AWS or sending anything. Needs: JEKYLL_ENV=production bundle exec jekyll build
// Usage: [BLOG_SITE=/path/to/_site] node scripts/preview.js [YYYY-MM] [outDir]
const fs = require('fs');
const path = require('path');
const { buildEdition, previousMonth, isMonth } = require('../lambda/lib/content');
const { renderDigest } = require('../lambda/lib/render');
const { checkRendered } = require('../lambda/lib/validate');

const site = process.env.BLOG_SITE || path.join(__dirname, '..', '..', 'blog-web-code', '_site');
const month = process.argv[2] || previousMonth();
const outDir = process.argv[3] || path.join(__dirname, '..', 'sample');
if (!isMonth(month)) throw new Error(`invalid month: ${month}`);

const content = {
  en: JSON.parse(fs.readFileSync(path.join(site, 'newsletter', 'content.json'), 'utf8')),
  es: JSON.parse(fs.readFileSync(path.join(site, 'es', 'newsletter', 'content.json'), 'utf8')),
};
const edition = buildEdition(content, month);
if (edition.empty) {
  console.log(`${month}: no content, the real run would send nothing`);
  process.exit(0);
}
fs.mkdirSync(outDir, { recursive: true });
for (const lang of ['en', 'es']) {
  const rendered = renderDigest(edition, lang, { unsubscribeUrl: `https://www.playingaws.com${lang === 'es' ? '/es' : ''}/newsletter/?unsubscribe=PREVIEW` });
  const problems = checkRendered(rendered, lang);
  fs.writeFileSync(path.join(outDir, `${month}.${lang}.html`), rendered.html);
  fs.writeFileSync(path.join(outDir, `${month}.${lang}.txt`), rendered.text);
  console.log(`${lang}: "${rendered.subject}" ${problems.length ? `PROBLEMS: ${problems.join('; ')}` : 'ok'}`);
}
edition.warnings.forEach((w) => console.log(`warning: ${w}`));
