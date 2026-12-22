#!/usr/bin/env node
'use strict';

// Sends a test edition (EN and ES) to one verified address using the content of the
// local blog build, so it works before the blog is deployed.
// Usage: [BLOG_SITE=/path/to/_site] node scripts/send-test.js you@example.com [YYYY-MM]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { previousMonth } = require('../lambda/lib/content');

const [to, monthArg] = process.argv.slice(2);
if (!to) throw new Error('usage: send-test.js <verified-address> [YYYY-MM]');
const month = monthArg || previousMonth();
const site = process.env.BLOG_SITE || path.join(__dirname, '..', '..', 'blog-web-code', '_site');
const read = (file) => JSON.parse(fs.readFileSync(path.join(site, file), 'utf8'));
const payload = JSON.stringify({ mode: 'test', to, month, content: { en: read('newsletter/content.json'), es: read('es/newsletter/content.json') } });

const file = path.join(os.tmpdir(), `newsletter-test-${process.pid}.json`);
fs.writeFileSync(file, payload);
try {
  const out = execFileSync('aws', ['lambda', 'invoke', '--function-name', 'blog-newsletter-digest', '--profile', process.env.PROFILE || 'blog', '--region', 'eu-west-1',
    '--cli-binary-format', 'raw-in-base64-out', '--payload', `fileb://${file}`, '/dev/stdout'], { encoding: 'utf8' });
  console.log(out);
} finally {
  fs.rmSync(file, { force: true });
}
