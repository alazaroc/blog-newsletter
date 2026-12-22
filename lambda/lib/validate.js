'use strict';

const LINK_PATTERN = /href="(https?:\/\/[^"]+)"/g;
const BROKEN_MARKERS = ['{{', '}}', 'undefined', '[object'];
const MAX_SUBJECT_LENGTH = 120;
const LINK_TIMEOUT_MS = 8000;

function extractLinks(html) {
  return [...new Set([...html.matchAll(LINK_PATTERN)].map((m) => m[1].replace(/&amp;/g, '&')))];
}

/** Structural checks of one rendered email. Returns a list of problems (empty when valid). */
function checkRendered(rendered, label) {
  const problems = [];
  if (!rendered.subject || rendered.subject.length > MAX_SUBJECT_LENGTH) problems.push(`${label}: subject missing or too long`);
  if (!rendered.html || !rendered.text) problems.push(`${label}: HTML or plain-text part is empty`);
  for (const marker of BROKEN_MARKERS) {
    if (rendered.html.includes(marker) || rendered.text.includes(marker)) problems.push(`${label}: contains "${marker}"`);
  }
  for (const link of extractLinks(rendered.html)) {
    if (!link.startsWith('https://')) problems.push(`${label}: non-HTTPS link ${link}`);
  }
  return problems;
}

async function isReachable(url, fetchFn) {
  for (const method of ['HEAD', 'GET']) {
    try {
      const response = await fetchFn(url, { method, redirect: 'follow', signal: AbortSignal.timeout(LINK_TIMEOUT_MS) });
      if (response.ok) return true;
    } catch {
      // try the next method
    }
  }
  return false;
}

/** HTTP-checks every link. Returns the URLs that did not answer 2xx. */
async function findBrokenLinks(urls, fetchFn = fetch) {
  const results = await Promise.all(urls.map(async (url) => ((await isReachable(url, fetchFn)) ? null : url)));
  return results.filter(Boolean);
}

module.exports = { extractLinks, checkRendered, findBrokenLinks };
